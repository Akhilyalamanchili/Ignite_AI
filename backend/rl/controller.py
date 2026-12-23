"""Connect the graph policy to the same safety controller used in evaluation."""
from math import exp
from backend.sim.controllers.capacity import CapacityController
from .observations import ObservationBuilder
from .networks import tensor_observation
import numpy as np
import torch

class MAPPOController(CapacityController):
    def __init__(self,geometry,model,device="cpu",training=False,explore=True):
        super().__init__(geometry,mode="mappo",head_of_line=model.head_of_line)
        self.model=model
        self.device=device
        self.training=training
        self.explore=explore
        self.builder=ObservationBuilder(self)
        self.enabled=True
        self.available=True
        self.policy_event=None
        self.cfg=None
        self.external_approaches=len({
            lane["edgeId"] for lane in geometry["lanes"]
            if lane["junction"] in geometry["junctions"]
            and lane["edgeId"] not in geometry["corridors"]
        })
        self.arrival_rate=0.
        self.last_requested=0
        self.last_observation_tick=0
        self.queue_clear_available=True

    def prepare_policy(self,tick,state,cfg):
        self.policy_event=None
        self.cfg=cfg
        requested=state["stats"]["totalRequested"]
        elapsed=tick-self.last_observation_tick
        if elapsed>0:
            observed=(requested-self.last_requested)/elapsed
            alpha=1-exp(-elapsed/30)
            self.arrival_rate+=(observed-self.arrival_rate)*alpha
        self.last_requested=requested
        self.last_observation_tick=tick
        # A discharge override is useful while the network has spare storage.
        # In sustained overload, retain the original learned capacity-aware
        # policy instead of aggressively shifting queues to neighboring roads.
        mean_rate=requested/max(1,tick)
        self.queue_clear_available=(tick>=30
                                    and state["stats"]["networkOccupancy"]<12
                                    and max(self.arrival_rate,mean_rate)*60<=5*self.external_approaches)

    def options(self,tls,tick,cfg):
        options,reason=super().options(tls,tick,cfg)
        if not options or reason=="EMERGENCY":
            return options,reason
        if not self.queue_clear_available:
            if self.model.learned_transitions and reason=="ANTI_STARVATION":
                scores=self.scores[tls]
                oldest=scores[options[0]]["oldestService"]
                eligible=self.legal_options(tls,tick,cfg)
                # Every phase in this mask serves at least one of the oldest
                # overdue feasible movements. The policy can choose additional
                # compatible movements while retaining overdue service.
                choices=[i for i in eligible if scores[i]["oldestService"]==oldest]
                return choices or options,reason
            return options,reason

        scores=self.scores[tls]
        starvation_limit=cfg["antiStarvationWait"]
        if reason=="ANTI_STARVATION":
            # Serve overdue traffic through the productive compatible phase.
            # When service debt reaches twice the configured threshold,
            # prioritize the oldest feasible movement.
            eligible=self.legal_options(tls,tick,cfg)
            overdue=[i for i in eligible if scores[i]["oldestService"] is not None
                     and tick-scores[i]["oldestService"]>=starvation_limit]
            urgent=[i for i in overdue if tick-scores[i]["oldestService"]>=2*starvation_limit]
            if urgent:
                oldest=min(scores[i]["oldestService"] for i in urgent)
                options=[max((i for i in urgent if scores[i]["oldestService"]==oldest),
                             key=lambda i:scores[i]["D"])]
            elif overdue:
                options=[max(overdue,key=lambda i:scores[i]["D"]+.02*(tick-scores[i]["oldestService"]))]
            return options,reason

        # Large serviceable queues need a sustained, productive green.
        # Pressure incorporates the receiving-lane mask and downstream queue.
        if reason is None and max(scores[i]["queue"] for i in options)>=12:
            best=max(options,key=lambda i:scores[i]["D"])
            f=self.fsm[tls]
            current=f["current"]
            if (f["stage"]=="GREEN" and current in options
                    and f["active"]==scores[current]["effective"]
                    and scores[current]["queue"]>=4
                    and scores[current]["D"]>=.65*scores[best]["D"]):
                best=current
            return [best],"QUEUE_CLEAR"
        return options,reason

    def select(self,tls,options,forced,state,tick):
        learned_transition=(self.model.learned_transitions and not self.queue_clear_available
                            and forced in ("ANTI_STARVATION","MAX_GREEN","SPILLBACK_HOLD","PED_SERVE"))
        if (forced and not learned_transition) or len(options)<=1 or not self.enabled:
            return super().select(tls,options,forced,state,tick)
        if self.policy_event is None:
            try:
                obs=self.builder.build(state,self.cfg,tick)
                with torch.no_grad():
                    logits,value=self.model(tensor_observation(obs,self.device))
                if not torch.isfinite(logits).all() or not torch.isfinite(value):
                    raise ValueError("Non-finite policy output")
            except Exception:
                if self.training:
                    raise
                self.enabled=False
                return super().select(tls,options,forced,state,tick)
            n,p=logits.shape
            self.policy_event=dict(obs=obs,logits=logits,value=float(value),actions=np.full(n,-1,np.int64),
                                   masks=np.zeros((n,p),bool),logprobs=np.zeros(n,np.float32),
                                   expert=np.full(n,-1,np.int64))
        event=self.policy_event
        i=self.builder.index[tls]
        mask=event["masks"][i]
        mask[options]=True
        distribution=torch.distributions.Categorical(logits=event["logits"][i].masked_fill(~torch.as_tensor(mask,device=self.device),-1e9))
        expert=super().select(tls,options,forced,state,tick)
        action=(distribution.sample() if self.explore else torch.as_tensor(expert,device=self.device)) if self.training else distribution.probs.argmax()
        chosen=int(action)
        event["actions"][i]=chosen
        event["logprobs"][i]=float(distribution.log_prob(action))
        event["expert"][i]=expert
        return chosen

    def decide(self,tick,state,config):
        result=super().decide(tick,state,config)
        if not self.enabled:
            for detail in self.decision_details.values():
                detail["reason"]="PRESSURE_FALLBACK"
        elif self.policy_event is not None:
            for tls,i in self.builder.index.items():
                choice=int(self.policy_event["actions"][i])
                if choice>=0:
                    self.decision_details[tls]["selectedPhase"]=choice+1
                    self.decision_details[tls]["reason"]="MAPPO"
        return result
