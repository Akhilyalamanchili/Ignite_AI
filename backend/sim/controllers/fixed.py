import math
from .base import SignalController

class FixedController(SignalController):
    def __init__(self,geometry):
        self.geometry=geometry
        self.sequence={}
        self.status={}
        self.position={}
        for id,j in geometry["junctions"].items():
            plan=[]
            for phase in j["phases"]:
                motor="".join("r" if i in j["crossings"] else ch for i,ch in enumerate(phase))
                if "y" in motor or not any(c in "gG" for c in motor) or motor in [p[1] for p in plan]:
                    continue
                green_key="minGreen" if sum(c in "Gg" for c in motor)<4 else "green"
                plan.extend([("Green",motor,green_key),("Amber","".join("y" if c in "Gg" else "r" for c in motor),"amber"),("All red","r"*len(motor),"allRed")])
            clearance=math.ceil(max(c["length"] for c in geometry["crossings"] if c["id"].startswith(":"+id+"_"))/1.2)
            walk="".join("G" if i in j["crossings"] else "r" for i in range(len(motor)))
            plan.extend([("Walk",walk,clearance+7),("Walk clearance","r"*len(walk),clearance)])
            self.sequence[id]=plan
            self.position[id]=(0,0)

    def decide(self,tick,state,config):
        result={}
        for id,plan in self.sequence.items():
            index,start=self.position[id]
            def duration(key):
                return config[key] if isinstance(key,str) else key
            if tick-start>=duration(plan[index][2]):
                index,start=(index+1)%len(plan),tick
                self.position[id]=(index,start)
            name,signal,key=plan[index]
            self.status[id]=dict(stateStr=signal,phase=name,elapsed=tick-start,remaining=duration(key)-(tick-start),pedWalkActive=name=="Walk")
            result[id]=signal
        return result
