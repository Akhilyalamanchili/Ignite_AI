"""Event-based MAPPO rollouts and PPO optimization with elapsed-time GAE."""
from dataclasses import dataclass
import numpy as np
import torch
from torch import nn
from .controller import MAPPOController
from .environment import TrafficEnv
from .networks import GraphMAPPO,tensor_observation
from .rewards import WEIGHTS

@dataclass
class Rollout:
    events: list
    stats: dict
    reward: float
    topology: str
    level: str
    scenario: dict

def collect(weights,topology,level,heterogeneous,seed,duration,imitate=False,prior=0.,graph_enabled=True,reward_weights=WEIGHTS,head_of_line=False,density_tail_weight=0.,learned_transitions=False):
    torch.set_num_threads(1)
    torch.manual_seed(seed)
    model=GraphMAPPO(prior=prior,graph_enabled=graph_enabled,head_of_line=head_of_line,learned_transitions=learned_transitions)
    model.load_state_dict(weights)
    model.eval()
    def factory(geometry):
        return MAPPOController(geometry,model,training=True,explore=not imitate)
    env=TrafficEnv(factory,topology,level,duration,heterogeneous,randomize=True,reward_weights=reward_weights,density_tail_weight=density_tail_weight)
    events=[]
    total=0.
    try:
        env.reset(seed=seed)
        for _ in range(duration):
            state,reward,_=env.tick()
            total+=reward
            if events:
                event=events[-1]
                elapsed=state["tick"]-event["tick"]-1
                event["reward"]+=.99**(max(0,elapsed)/5)*reward/5
            event=env.world.controller.policy_event
            if event is not None:
                event.pop("logits")
                event.update(tick=state["tick"],reward=0.)
                events.append(event)
        stats=dict(env.world.state["stats"])
        if events:
            finish_advantages(events,duration)
        return Rollout(events,stats,total/duration,topology,level,env.scenario.describe())
    finally:
        env.close()

def finish_advantages(events,duration):
    advantage=0.
    next_value=0.
    next_tick=duration
    for event in reversed(events):
        elapsed=max(1,next_tick-event["tick"])
        gamma=.99**(elapsed/5)
        lam=.95**(elapsed/5)
        delta=event["reward"]+gamma*next_value-event["value"]
        advantage=delta+gamma*lam*advantage
        event["advantage"]=advantage
        event["return"]=advantage+event["value"]
        next_value=event["value"]
        next_tick=event["tick"]

def optimize(model,optimizer,rollouts,device,epochs=5,batch_size=32,imitation=False,expert_weight=.03):
    events=[e for rollout in rollouts for e in rollout.events]
    if not events:
        return {}
    advantages=np.array([e["advantage"] for e in events])
    mean,std=advantages.mean(),max(1e-6,advantages.std())
    groups={}
    for event in events:
        event["normalized_advantage"]=(event["advantage"]-mean)/std
        shape=event["obs"]["moves"].shape
        groups.setdefault(shape,[]).append(event)
    totals=[]
    for _ in range(epochs):
        for group in groups.values():
            for indexes in np.array_split(np.random.permutation(len(group)),max(1,int(np.ceil(len(group)/batch_size)))):
                batch=[group[i] for i in indexes]
                obs=tensor_observation({k:np.stack([e["obs"][k] for e in batch]) for k in batch[0]["obs"]},device)
                logits,values=model(obs)
                masks=torch.as_tensor(np.stack([e["masks"] for e in batch]),device=device)
                actions=torch.as_tensor(np.stack([e["actions"] for e in batch]),device=device)
                experts=torch.as_tensor(np.stack([e["expert"] for e in batch]),device=device)
                old=torch.as_tensor(np.stack([e["logprobs"] for e in batch]),device=device)
                active=actions>=0
                dist=torch.distributions.Categorical(logits=logits.masked_fill(~masks,-1e9))
                logprobs=dist.log_prob(actions.clamp_min(0))
                ratio=(logprobs[active]-old[active]).exp()
                adv=torch.as_tensor([e["normalized_advantage"] for e in batch],dtype=torch.float32,device=device)
                adv=adv[:,None].expand_as(actions)[active]
                objective=torch.minimum(ratio*adv,ratio.clamp(.8,1.2)*adv).mean()
                entropy=dist.entropy()[active].mean()
                expert_loss=-dist.log_prob(experts.clamp_min(0))[active].mean()
                targets=torch.as_tensor([e["return"] for e in batch],dtype=torch.float32,device=device)
                # Robust value regression limits gradients from long overload episodes.
                critic=nn.functional.smooth_l1_loss(values,targets)
                loss=expert_loss+.5*critic if imitation else -objective+.5*critic-.01*entropy+expert_weight*expert_loss
                optimizer.zero_grad(set_to_none=True)
                loss.backward()
                nn.utils.clip_grad_norm_(model.parameters(),.5)
                optimizer.step()
                totals.append([float(loss.detach()),float(entropy.detach()),float(critic.detach())])
    avg=np.mean(totals,axis=0)
    return dict(loss=float(avg[0]),entropy=float(avg[1]),critic=float(avg[2]),events=len(events))
