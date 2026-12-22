"""Reproducible exogenous arrivals; independent of the signal controller."""
import numpy as np
from backend.sim.spawner import SpawnEvent
from backend.sim.config import PCU

LEVELS={"low":2., "medium":5., "high":10., "extreme":20., "overload":35., "surge":6., "incident":15.}

class Scenario:
    def __init__(self,world,seed,level="medium",heterogeneous=True,randomize=False):
        self.world=world
        self.rng=np.random.default_rng(seed)
        self.level=level
        self.serial=0
        self.origins=sorted(set(world.spawn.routes)-set(world.geometry["corridors"]))
        self.routes={edge:sorted(set(world.spawn.routes[edge])) for edge in self.origins}
        self.rates={edge:LEVELS[level]*(self.rng.uniform(.5,1.5) if randomize or level in ("extreme","overload","surge") else 1.) for edge in self.origins}
        self.classes=list(PCU)
        self.weights=np.array([.30,.15,.30,.07,.08,.08,.01,.005,.005] if heterogeneous else [0,0,1,0,0,0,0,0,0],dtype=float)
        if randomize and heterogeneous:
            self.weights*=self.rng.uniform(.6,1.4,len(self.weights))
        self.weights/=self.weights.sum()
        self.walks=sorted(world.spawn.walks)

    def batch(self,tick,duration):
        events=[]
        factor=3.0 if self.level=="surge" and duration*.3<=tick<duration*.6 else 1.
        for edge in self.origins:
            for _ in range(self.rng.poisson(self.rates[edge]*factor/60)):
                self.serial+=1
                route=str(self.rng.choice(self.routes[edge]))
                cls=str(self.rng.choice(self.classes,p=self.weights))
                events.append(SpawnEvent(f"v{self.serial}",cls,route,"best",tick))
        walk=str(self.rng.choice(self.walks)) if self.walks and self.rng.random()<.08 else None
        return events,walk
