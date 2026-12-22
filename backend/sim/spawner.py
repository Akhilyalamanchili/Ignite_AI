from dataclasses import dataclass
import random
from collections import defaultdict
import traci
from .config import MIX, PRESETS

@dataclass(frozen=True)
class SpawnEvent:
    veh_id: str
    vType: str
    route_id: str
    departLane: str
    spawn_tick: int


class Spawner:
    def __init__(self, conn, geometry, seed):
        self.conn, self.rng = conn, random.Random(seed)
        self.mix, self.serial, self.ped_serial = MIX.copy(), 0, 0
        self.routes = defaultdict(list)
        self.route_lanes = {}
        movement_lanes = defaultdict(set)
        for junction in geometry["junctions"].values():
            for link in junction["links"].values():
                source = link["fromLane"]
                target = link["toLane"]
                movement_lanes[source.rsplit("_",1)[0],target.rsplit("_",1)[0]].add((source,target))
        self.walks = {}
        self.demand = {}
        incoming={l["edgeId"] for l in geometry["lanes"] if l["junction"] in geometry["junctions"]}
        outgoing={l["edgeId"] for l in geometry["lanes"] if l["junction"] not in geometry["junctions"]}
        boundary=sorted(incoming-set(geometry["corridors"]))
        legacy=set(geometry["junctions"])=={"J1","J2","J3"} and "NE-J2" in incoming
        paths={}
        for start in boundary:
            for end in sorted(outgoing):
                if start.split("-")[0]==end.split("-")[-1]:
                    continue
                path=conn.simulation.findRoute(start,end,vType="car").edges
                if not path:
                    continue
                route=f"{start}_{end}"
                conn.route.add(route,path)
                paths[route]=path
                self.route_lanes[route]=[movement_lanes[pair] for pair in zip(path,path[1:])]
        for edge in dict.fromkeys(l["edgeId"] for l in geometry["lanes"] if l["edgeId"] in incoming):
            start={"J1-J2":"W-J1","J2-J3":"W-J1","J3-J2":"E-J3","J2-J1":"E-J3"}.get(edge,edge)
            for route,path in paths.items():
                if edge in path and (not legacy or path[0]==start):
                    self.routes[edge].extend([route]*(4 if len(path)>=4 else 1))
            self.demand[edge]=self.rng.random()
        for c in geometry["crossings"]:
            a,b=c["edges"]
            j=c["id"].split("_")[0][1:]
            if not a.endswith("-"+j):
                a,b=b,a
            self.walks[c["id"]]=(a,b,conn.lane.getLength(a+"_0"))
        self.set_preset("Normal")

    def set_preset(self,preset):
        if preset not in PRESETS:
            raise ValueError("Unknown traffic preset")
        self.preset=preset
        self.volumes={}
        for edge in self.routes:
            rate=PRESETS[preset]
            if edge.startswith("J"):
                rate=max(1,rate//3)
            if preset=="Surge Hub" and edge.endswith("J2"):
                rate*=3
            self.volumes[edge]=rate

    def walk(self,crossing):
        a,b,length=self.walks[crossing]
        self.ped_serial+=1
        person=f"p{self.ped_serial}"
        self.conn.person.add(person,a,max(0,length-2),typeID="pedestrian")
        self.conn.person.appendWalkingStage(person,[a,b],arrivalPos=3,speed=1.2)

    def batch(self,tick,scheduled=None):
        events=[]
        if scheduled is None:
            for edge,rate in self.volumes.items():
                self.demand[edge]+=rate/60
                while self.demand[edge]>=1:
                    self.demand[edge]-=1
                    vehicle_type=self.rng.choices(list(self.mix),weights=self.mix.values())[0]
                    events.append((vehicle_type,self.rng.choice(self.routes[edge])))
        else:
            events.extend(scheduled)
        vehicles=[]
        for vehicle_type,route in events:
            self.serial+=1
            vehicles.append(SpawnEvent(f"v{self.serial}",vehicle_type,route,"best",tick))
        walk=self.rng.choice(list(self.walks)) if self.rng.random()<.12 else None
        return vehicles,walk

    def step(self,blocks):
        events,walk=self.batch(0)
        for event in events:
            if blocks and any(not any(a not in blocks and b not in blocks for a,b in links) for links in self.route_lanes[event.route_id]):
                continue
            self.conn.vehicle.add(event.veh_id,event.route_id,event.vType,departLane=event.departLane,departSpeed="max")
        if walk:
            self.walk(walk)
