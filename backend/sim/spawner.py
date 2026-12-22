import random
from collections import defaultdict
import traci
from .config import MIX, PRESETS

class Spawner:
    def __init__(self, conn, geometry, seed):
        self.conn, self.rng = conn, random.Random(seed)
        self.mix, self.serial, self.ped_serial = MIX.copy(), 0, 0
        self.routes = defaultdict(list)
        self.walks = {}
        self.demand = {}
        for lane in geometry["lanes"]:
            edge = lane["edgeId"]
            if lane["index"] != 1 or lane["junction"] not in geometry["junctions"]:
                continue
            # Connector demand enters at the remote boundary, then travels through its upstream junction.
            start = {"J1-J2":"W-J1","J2-J3":"W-J1","J3-J2":"E-J3","J2-J1":"E-J3"}.get(edge,edge)
            for end in sorted({l["edgeId"] for l in geometry["lanes"] if l["junction"] not in geometry["junctions"]}):
                if start.split("-")[0] == end.split("-")[-1]:
                    continue
                path = conn.simulation.findRoute(start,end,vType="car").edges
                if edge not in path:
                    continue
                route = f"{start}_{end}"
                if route not in conn.route.getIDList():
                    conn.route.add(route,path)
                self.routes[edge].extend([route]*(4 if len(path)>=4 else 1))
            self.demand[edge] = self.rng.random()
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

    def step(self):
        for edge,rate in self.volumes.items():
            self.demand[edge]+=rate/60
            while self.demand[edge]>=1:
                self.demand[edge]-=1
                self.serial+=1
                vehicle_type=self.rng.choices(list(self.mix),weights=self.mix.values())[0]
                route=self.rng.choice(self.routes[edge])
                try:
                    self.conn.vehicle.add(f"v{self.serial}",route,vehicle_type,departLane="best",departSpeed="max")
                except traci.TraCIException:
                    continue
        if self.rng.random()<.12:
            self.walk(self.rng.choice(list(self.walks)))
