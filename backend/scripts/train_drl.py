"""Offline starter. Install torch separately; run python -m backend.scripts.train_drl --episodes 30.
Trains a shared candidate-phase Q network on J2; other junctions remain adaptive.
One action spans a decision interval. Clearance and mandatory actions stay in the controller.
"""
import argparse
import random
from collections import deque
from pathlib import Path
from backend.sim.dual_engine import DualRunner
from backend.sim.controllers.drl_controller import features, FEATURES

class TrainingEnv:
    def reset(self,seed):
        self.runner=DualRunner(seed)
        self.world=self.runner.dynamic
        self.ctrl=self.world.controller
        self.world.spawn.set_preset("Evening Rush")
        self.runner.fixed.spawn.set_preset("Evening Rush")
        while not self.eligible(): self.runner.step()
        return self.observation()

    def eligible(self):
        f=self.ctrl.fsm["J2"]
        elapsed=self.world.tick-f["start"]
        if f["stage"]!="GREEN" or elapsed<self.world.config["minGreen"]: return False
        choice=self.ctrl.choose("J2",self.world.state,self.world.config,elapsed,self.world.state["pedDemand"].get("J2",-1))
        return not choice or choice[2] in ("SWITCH","SPILLBACK_HOLD")

    def observation(self):
        f=self.ctrl.fsm["J2"]
        return [features(self.world.state,links,f["current"],i,self.world.tick-f["start"],self.world.config,"J2")
                for i,links in enumerate(self.ctrl.movements["J2"])]

    def step(self,action):
        original=self.ctrl.choose
        def policy(tls,state,cfg,elapsed,ped):
            decision=original(tls,state,cfg,elapsed,ped)
            if tls!="J2" or elapsed<cfg["minGreen"] or decision and decision[2] not in ("SWITCH","SPILLBACK_HOLD"): return decision
            return (action,False,"SWITCH") if action!=self.ctrl.fsm[tls]["current"] else None
        self.ctrl.choose=policy
        before=self.total_wait()
        try: self.runner.step()
        finally: self.ctrl.choose=original
        while self.world.tick<600 and not self.eligible(): self.runner.step()
        stats=self.world.state["stats"]
        reward=-(self.total_wait()-before+.1*stats["activeQueueVeh"]+.2*stats["avgPedWaitSec"])
        return self.observation(),reward,self.world.tick>=600

    def total_wait(self):
        e=self.world.extractor
        return e.exited_wait+sum(w for w,_ in e.active.values())+self.world.state["stats"]["pendingEntryWait"]

def main():
    import torch
    from torch import nn
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--episodes",type=int,default=10)
    parser.add_argument("--output",type=Path,default=Path("models/dqn_flowsense.pt"))
    args=parser.parse_args()
    if args.episodes<1: parser.error("episodes must be positive")
    rng=random.Random(42)
    torch.manual_seed(42)
    model=nn.Sequential(nn.Linear(FEATURES,48),nn.ReLU(),nn.Linear(48,1))
    target=nn.Sequential(nn.Linear(FEATURES,48),nn.ReLU(),nn.Linear(48,1))
    target.load_state_dict(model.state_dict())
    optimizer=torch.optim.Adam(model.parameters(),lr=.001)
    memory=deque(maxlen=4096)
    env=TrainingEnv()
    for episode in range(args.episodes):
        try:
            state=env.reset(42+episode)
            done=False
            while not done:
                with torch.no_grad(): best=int(model(torch.tensor(state)).argmax())
                action=rng.randrange(len(state)) if rng.random()<.2 else best
                nxt,reward,done=env.step(action)
                memory.append((state[action],reward,nxt,done))
                state=nxt
                if len(memory)>=32:
                    x,r,y,terminal=zip(*rng.sample(list(memory),32))
                    with torch.no_grad():
                        label=torch.tensor(r)+.97*target(torch.tensor(y)).squeeze(-1).max(1).values*(1-torch.tensor(terminal).float())
                    loss=nn.functional.smooth_l1_loss(model(torch.tensor(x)).flatten(),label)
                    optimizer.zero_grad()
                    loss.backward()
                    optimizer.step()
        finally:
            if hasattr(env,"runner"): env.runner.close()
        target.load_state_dict(model.state_dict())
    args.output.parent.mkdir(parents=True,exist_ok=True)
    torch.jit.script(model.eval()).save(str(args.output))

if __name__=="__main__": main()

