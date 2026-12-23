"""Reproducible exogenous arrivals; independent of the signal controller."""
import numpy as np
from backend.sim.spawner import SpawnEvent
from backend.sim.config import PCU

LEVELS={
    "low":2., "medium":5., "high":10., "extreme":20., "overload":35.,
    "surge":6., "incident":15.,
    "approach_peak":4., "junction_peak":4., "destination_peak":5.,
    "commute_peak":4., "moving_peak":4., "freight_peak":5., "event_release":4.,
    "local_overload":4.,
}
AREA_LEVELS=("approach_peak","junction_peak","destination_peak","commute_peak",
             "moving_peak","freight_peak","event_release")

class Scenario:
    def __init__(self,world,seed,level="medium",heterogeneous=True,randomize=False):
        self.world=world
        self.rng=np.random.default_rng(seed)
        self.level=level
        self.seed=seed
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
        self.focus_roads=set()
        self.focus_origins=()
        self.target_junction=None
        self.target_destination=None
        self.route_focus={}
        self.peak_rate=0.
        if level in AREA_LEVELS or level=="local_overload":
            self.configure_area(heterogeneous)

    def configure_area(self,heterogeneous):
        """Select a spatial demand pattern before any signal decisions occur."""
        nodes=sorted(self.world.geometry["junctions"])
        routes={route:tuple(self.world.conn.route.getEdges(route))
                for choices in self.routes.values() for route in choices}
        self.focus_origins=(self.origins[self.seed%len(self.origins)],)
        self.peak_rate=float(self.rng.uniform(24,44))
        if self.level=="local_overload":
            self.peak_rate=float(self.rng.uniform(70,110))
        elif self.level=="junction_peak":
            self.target_junction=nodes[self.seed%len(nodes)]
            self.focus_origins=tuple(edge for edge in self.origins
                                     if edge.endswith("-"+self.target_junction))
            # Interior intersections receive arrivals through routes crossing
            # the target, even when they have no boundary approach.
            for origin,choices in self.routes.items():
                passing=[route for route in choices if any(edge.endswith("-"+self.target_junction) for edge in routes[route][:-1])]
                if passing:
                    self.route_focus[origin]=passing
            if not self.focus_origins:
                self.focus_origins=tuple(sorted(self.route_focus,key=lambda e:-len(self.route_focus[e]))[:max(1,min(4,len(self.route_focus)))])
            self.peak_rate=float(self.rng.uniform(14,24))
            self.focus_roads.update(edge for edge in {l["edgeId"] for l in self.world.geometry["lanes"]}
                                    if edge.endswith("-"+self.target_junction))
        elif self.level=="destination_peak":
            destinations=sorted({path[-1] for path in routes.values()})
            self.target_destination=destinations[self.seed%len(destinations)]
            self.target_junction=self.target_destination.split("-")[0]
            for origin,choices in self.routes.items():
                passing=[route for route in choices if routes[route][-1]==self.target_destination]
                if passing:
                    self.route_focus[origin]=passing
                    self.rates[origin]*=float(self.rng.uniform(1.3,2.3))
            self.focus_origins=tuple(self.route_focus)
            self.focus_roads.update(edge for edge in {l["edgeId"] for l in self.world.geometry["lanes"]}
                                    if edge.endswith("-"+self.target_junction))
        elif self.level=="commute_peak":
            # Bias arrivals from a rotated boundary direction onto long
            # cross-network routes.
            sides=sorted({edge.split("-")[0][0] for edge in self.origins})
            side=sides[self.seed%len(sides)]
            self.focus_origins=tuple(edge for edge in self.origins if edge.startswith(side))
            self.peak_rate=float(self.rng.uniform(12,22))
            for origin in self.focus_origins:
                choices=self.routes[origin]
                longest=max(len(routes[route]) for route in choices)
                self.route_focus[origin]=[route for route in choices if len(routes[route])>=longest-1]
        elif self.level=="moving_peak":
            order=self.rng.permutation(self.origins).tolist()
            self.focus_origins=tuple(order[:min(3,len(order))])
        elif self.level=="freight_peak":
            self.peak_rate=float(self.rng.uniform(16,28))
            if heterogeneous:
                self.weights=np.array([.12,.08,.20,.10,.19,.28,.02,.005,.005])
                self.weights/=self.weights.sum()
        elif self.level=="event_release":
            self.peak_rate=float(self.rng.uniform(36,58))
            self.target_junction=self.focus_origins[0].split("-")[-1]
            neighbors=tuple(edge for edge in self.origins if edge.endswith("-"+self.target_junction))
            self.focus_origins=neighbors or self.focus_origins
        self.focus_roads.update(self.focus_origins)

    def demand_rate(self,edge,tick,duration):
        base=self.rates[edge]
        if self.level=="surge":
            return base*(3.0 if duration*.3<=tick<duration*.6 else 1.)
        if self.level=="moving_peak":
            index=min(len(self.focus_origins)-1, int((min(tick,duration)-1)*len(self.focus_origins)/duration))
            return self.peak_rate if edge==self.focus_origins[index] else base
        if self.level=="event_release":
            if edge in self.focus_origins and duration*.15<=tick<duration*.55:
                return self.peak_rate
            return base*.6 if tick>=duration*.55 else base
        if (self.level in AREA_LEVELS or self.level=="local_overload") and self.level!="destination_peak" and edge in self.focus_origins:
            return self.peak_rate
        return base

    def describe(self):
        return dict(level=self.level,seed=self.seed,focus_origins=list(self.focus_origins),
                    focus_roads=sorted(self.focus_roads),target_junction=self.target_junction,
                    target_destination=self.target_destination,peak_rate=self.peak_rate,
                    base_rates=self.rates,vehicle_mix=dict(zip(self.classes,self.weights.tolist())))

    def batch(self,tick,duration):
        events=[]
        for edge in self.origins:
            for _ in range(self.rng.poisson(self.demand_rate(edge,tick,duration)/60)):
                self.serial+=1
                choices=self.routes[edge]
                focused=self.route_focus.get(edge)
                if focused and self.rng.random()<.85:
                    choices=focused
                route=str(self.rng.choice(choices))
                cls=str(self.rng.choice(self.classes,p=self.weights))
                events.append(SpawnEvent(f"v{self.serial}",cls,route,"best",tick))
        walk=str(self.rng.choice(self.walks)) if self.walks and self.rng.random()<.08 else None
        return events,walk
