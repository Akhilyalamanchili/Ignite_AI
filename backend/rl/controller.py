"""Connect the graph policy to the same safety controller used in evaluation."""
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

    def prepare_policy(self,tick,state,cfg):
        self.policy_event=None
        self.cfg=cfg

    def select(self,tls,options,forced,state,tick):
        if forced or len(options)<=1 or not self.enabled:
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
