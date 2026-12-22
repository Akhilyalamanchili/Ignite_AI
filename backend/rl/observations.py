"""Fixed feature schema with variable numbers of junctions and phases."""
import numpy as np
from backend.sim.config import PCU, EMERGENCY

FEATURES=25
SCHEMA_VERSION=2

class ObservationBuilder:
    def __init__(self,controller):
        self.controller=controller
        self.nodes=tuple(controller.plans)
        self.index={name:i for i,name in enumerate(self.nodes)}
        self.phases=max(map(len,controller.plans.values()))
        self.movements=max(len(m) for phases in controller.movements.values() for m in phases)
        self.previous={}
        self.last_tick=-1
        self.growth={}
        self.adjacency=np.eye(len(self.nodes),dtype=bool)
        for edge in controller.geometry["corridors"]:
            a,b=edge.split("-")
            self.adjacency[self.index[a],self.index[b]]=True
            self.adjacency[self.index[b],self.index[a]]=True
        self.history=[]

    def build(self,state,cfg,tick):
        c=self.controller
        n,p,m=len(self.nodes),self.phases,self.movements
        moves=np.zeros((n,p,m,FEATURES),np.float32)
        move_mask=np.zeros((n,p,m),bool)
        phases=np.zeros((n,p,8),np.float32)
        phase_mask=np.zeros((n,p),bool)
        nodes=np.zeros((n,10),np.float32)
        edges=np.zeros((n,n,8),np.float32)
        now={lane:d["occupancy"]/100 for lane,d in state["lanes"].items()}
        if tick!=self.last_tick:
            dt=max(1,tick-self.last_tick)
            self.growth={lane:(occ-self.previous.get(lane,occ))/dt for lane,occ in now.items()}
            self.previous=now
            self.last_tick=tick
        for i,tls in enumerate(self.nodes):
            f=c.fsm[tls]
            age=tick-f["start"]
            for j,links in enumerate(c.movements[tls]):
                phase_mask[i,j]=True
                score=c.scores[tls][j]
                phases[i,j]=[j==f["current"],min(2,age/cfg["maxGreen"]),score["safe"],score["demand"],np.tanh(score["D"]/20),min(2,score["wait"]/120),score["spillback"],min(2,(tick-f["last"][j])/120)]
                for k,link in enumerate(links):
                    move_mask[i,j,k]=True
                    a,b=link["fromLane"],link["toLane"]
                    x,y=state["lanes"][a],state["lanes"][b]
                    d=c.movement_data(link,state)
                    vs=d["vehicles"]
                    counts=[sum(v["type"]==name for v in vs)/max(1,len(vs)) for name in PCU]
                    occupancy=x["occupancy"]/100
                    vector=[len(vs)/20,d["queue"]/20,(x["densityPcuPerKmPerOpenLane"] or 0)/150,occupancy,
                            sum(v["waitTime"] for v in vs)/max(1,len(vs))/120,d["wait"]/120,
                            x["arrivalRate"],x["departureRate"],x["avgSpeed"]/14,
                            sum(v["speed"]>.5 for v in vs)/20,y["occupancy"]/100,
                            y["freeStorage"]/max(1,c.lanes[b]["length"]*c.lanes[b]["width"]),
                            d["spill"],self.growth[b]*10,
                            float(d["emergency"]>0),max((v["waitTime"] for v in vs if v["type"] in EMERGENCY),default=0)/120]
                    moves[i,j,k]=np.clip(vector+counts,-5,5)
            approaches=[d for edge,d in state["approaches"].items() if edge.endswith("-"+tls)]
            nodes[i]=[min(2,age/cfg["maxGreen"]),f["stage"]=="GREEN",f["stage"]=="AMBER",f["stage"]=="ALL_RED",
                      f["stage"].startswith("PED"),max(0,state["pedDemand"].get(tls,0))/60,
                      sum(d["pcuQueue"] for d in approaches)/100,max((d["maxWait"] for d in approaches),default=0)/120,
                      sum(d["occupancy"] for d in approaches)/max(1,len(approaches))/100,len(c.plans[tls])/30]
        for road in c.geometry["corridors"]:
            a,b=road.split("-")
            x=state["approaches"][road]
            i,j=self.index[b],self.index[a]
            edges[i,j]=[x["occupancy"]/100,x["pcuQueue"]/30,x["avgSpeed"]/14,x["arrivalRate"],x["departureRate"],state["corridors"][road],x["freeStorage"]/max(1,sum(l["length"]*l["width"] for l in c.lanes.values() if l["edgeId"]==road)),x["isBlocked"]]
            # Both directions communicate, with directed road measurements.
        obs=dict(moves=moves,move_mask=move_mask,phases=phases,phase_mask=phase_mask,nodes=np.clip(nodes,-5,5),edges=edges,adjacency=self.adjacency)
        # A short sequence of node summaries captures demand changes without
        # storing complete past movement graphs in every rollout.
        if not self.history or self.history[-1][0]!=tick:
            self.history.append((tick,obs["nodes"].copy()))
            self.history=self.history[-4:]
        history=[x for _,x in self.history]
        obs["history"]=np.stack([history[0]]*(4-len(history))+history,axis=1)
        return obs
