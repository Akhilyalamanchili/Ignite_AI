"""Integrated vehicle delay, network occupancy, fairness and spillback costs."""
import numpy as np

WEIGHTS=(.45,.35,.12,.08)

class TrafficReward:
    def __init__(self,geometry,weights=WEIGHTS):
        self.lengths={l["id"]:l["length"] for l in geometry["lanes"]}
        self.reference=max(1,sum(self.lengths.values())/10)
        self.last_wait=0
        self.weights=weights

    def calculate(self,state,pending):
        total=state["stats"]["totalWaitSec"]
        waiting=max(0,total-self.last_wait)/self.reference
        self.last_wait=total
        density=sum(length*(state["lanes"][lane]["occupancy"]/100)**2 for lane,length in self.lengths.items())/sum(self.lengths.values())
        waits=[v["waitTime"] for v in state["vehicles"]]+[state["tick"]-v.spawn_tick+1 for v in pending.values()]
        fairness=sum(max(0,w/120-1)**2 for w in waits)/self.reference
        spill=np.mean([max(0,(value-.8)/.2)**2 for value in state["corridors"].values()]) if state["corridors"] else 0.
        costs=np.asarray([waiting,density,fairness,spill],dtype=np.float32)
        return -float(costs@np.asarray(self.weights)),costs
