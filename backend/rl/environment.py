"""Headless, event-driven multi-agent environment on the production SUMO engine."""
from backend.sim.engine import World
from backend.sim.controllers.adaptive import DEFAULTS
from .scenarios import Scenario
from .rewards import TrafficReward,WEIGHTS
from .topology import network_for
import json
import gymnasium as gym
import numpy as np
import os

class TrafficEnv(gym.Env):
    """Gymnasium-compatible joint phase decisions and centralized rewards.

    The trainer uses run_episode for asynchronous safety-constrained decisions.
    The public step advances a fixed window with requested per-agent phase IDs.
    """
    metadata={"render_modes":[]}

    def __init__(self,controller,topology="corridor",level="medium",duration=600,heterogeneous=True,randomize=False,reward_weights=WEIGHTS,density_tail_weight=0.):
        self.factory=controller
        self.net_dir=network_for(topology)
        self.level=level
        self.duration=duration
        self.heterogeneous=heterogeneous
        self.randomize=randomize
        self.reward_weights=reward_weights
        self.density_tail_weight=density_tail_weight
        self.world=None
        geometry=json.loads((self.net_dir/"network_geometry.json").read_text())
        controller_spec=self.factory(geometry)
        self.ids=tuple(controller_spec.plans)
        self.action_space=gym.spaces.MultiDiscrete([len(controller_spec.plans[j]) for j in self.ids])
        self.observation_space=gym.spaces.Box(-np.inf,np.inf,shape=(4*len(geometry["lanes"]),),dtype=np.float32)

    def reset(self,*,seed=None,options=None):
        super().reset(seed=seed)
        self.close()
        seed=int(seed if seed is not None else self.np_random.integers(2**30))
        self.world=World(label=f"rl-{os.getpid()}",seed=seed,controller=self.factory,net_dir=self.net_dir)
        self.world.config.update(DEFAULTS)
        self.scenario=Scenario(self.world,seed,self.level,self.heterogeneous,self.randomize)
        self.reward=TrafficReward(self.world.geometry,self.reward_weights,self.density_tail_weight)
        self.incident_lanes=[]
        if self.level=="incident":
            # Identical pre-episode closure positions in all comparative
            # worlds; reopen half-way through to measure recovery.
            corridors=sorted(self.world.geometry["corridors"])
            road=corridors[0] if corridors else self.scenario.origins[0]
            self.incident_lanes=[l["id"] for l in self.world.geometry["lanes"] if l["edgeId"]==road]
            for lane in self.incident_lanes:
                self.world.block(lane)
        # Flat observation for generic Gymnasium agents; graph-based training
        # consumes the structured controller observations directly.
        observation=self.observation()
        return observation,{}

    def observation(self):
        state=self.world.state
        return np.array([value for lane in sorted(state["lanes"]) for value in (
            state["lanes"][lane]["occupancy"]/100,state["lanes"][lane]["pcuQueue"]/25,
            state["lanes"][lane]["avgWait"]/120,state["lanes"][lane]["maxWait"]/120)],np.float32)

    def tick(self):
        if self.incident_lanes and self.world.tick==self.duration//2:
            for lane in self.incident_lanes:
                self.world.block(lane)
            self.incident_lanes=[]
        state=self.world.advance(*self.scenario.batch(self.world.tick+1,self.duration))
        reward,cost=self.reward.calculate(state,self.world.pending)
        return state,reward,cost

    def step(self,action):
        if self.world is None or self.world.tick>=self.duration:
            raise RuntimeError("Reset the environment before stepping")
        if not self.action_space.contains(action):
            raise ValueError("Invalid phase action")
        ctrl=self.world.controller
        select=ctrl.select
        requested=dict(zip(self.ids,action))
        def choose(tls,options,forced,state,tick):
            target=int(requested[tls])
            return target if not forced and target in options else select(tls,options,forced,state,tick)
        ctrl.select=choose
        total=0.
        try:
            for _ in range(min(5,self.duration-self.world.tick)):
                _,reward,_=self.tick()
                total+=reward
        finally:
            ctrl.select=select
        return self.observation(),total,False,self.world.tick>=self.duration,{"stats":self.world.state["stats"]}

    def close(self):
        if self.world is not None:
            self.world.close()
            self.world=None
