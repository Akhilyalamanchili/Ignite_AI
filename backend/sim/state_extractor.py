from collections import defaultdict
from math import hypot
from typing import TypedDict
import traci.constants as C
from .config import PCU

class TickSnapshot(TypedDict):
    tick: int
    vehicles: list
    pedestrians: list
    lanes: dict
    approaches: dict
    signals: dict
    corridors: dict
    stats: dict
    blocks: dict
    control: dict

VARIABLES=(C.VAR_TYPE,C.VAR_POSITION,C.VAR_ANGLE,C.VAR_SPEED,C.VAR_ROAD_ID,C.VAR_LANE_ID,C.VAR_LANEPOSITION,C.VAR_WAITING_TIME,C.VAR_ROUTE_ID,C.VAR_ACCELERATION)

class Extractor:
    def __init__(self,geometry):
        self.geo=geometry
        self.active={}
        self.departed=self.arrived=self.exited_wait=self.exited_pcu=self.max_queue=0

    def read(self,conn,blocks,tick):
        vehicles,peds=[],[]
        by_lane=defaultdict(list)
        new=set(conn.simulation.getDepartedIDList())
        for id in new:
            if not id.startswith("block_"):
                conn.vehicle.subscribe(id,VARIABLES)
                self.departed+=1
        for id in conn.simulation.getArrivedIDList():
            if id in self.active:
                wait,pcu=self.active.pop(id)
                self.exited_wait+=wait
                self.exited_pcu+=pcu
                self.arrived+=1
        for id,data in conn.vehicle.getAllSubscriptionResults().items():
            cls=data[C.VAR_TYPE]
            if cls not in PCU:
                continue
            x,y=data[C.VAR_POSITION]
            speed=data[C.VAR_SPEED]
            wait=self.active.get(id,(0,0))[0]+int(speed<.1)
            self.active[id]=(wait,PCU[cls])
            v=dict(id=id,type=cls,pcu=PCU[cls],x=x,y=y,angle=data[C.VAR_ANGLE],speed=speed,edgeId=data[C.VAR_ROAD_ID],laneId=data[C.VAR_LANE_ID],lanePos=data[C.VAR_LANEPOSITION],waitTime=wait,isBraking=data[C.VAR_ACCELERATION]<-.4,isNew=id in new,routeId=data[C.VAR_ROUTE_ID])
            vehicles.append(v)
            by_lane[v["laneId"]].append(v)
        for id in conn.person.getIDList():
            x,y=conn.person.getPosition(id)
            peds.append(dict(id=id,x=x,y=y,angle=conn.person.getAngle(id),speed=conn.person.getSpeed(id),edgeId=conn.person.getRoadID(id),waitingTime=conn.person.getWaitingTime(id)))
        lanes,approaches={},{}
        groups=defaultdict(list)
        for l in self.geo["lanes"]:
            groups[l["edgeId"]].append(l)
        def metrics(ls):
            vs=[v for l in ls for v in by_lane[l["id"]]]
            queue=[v for v in vs if v["speed"]<.5]
            opened=[l for l in ls if l["id"] not in blocks]
            km=sum(l["length"] for l in opened)/1000
            pcu=sum(v["pcu"] for v in vs)
            # Occupied vehicle length per lane metre; capped for side-by-side sublane traffic.
            lengths=dict(motorcycle=2.1,auto=2.6,car=4.2,van=5,bus=10.5,truck=8.5)
            occ=sum(lengths[v["type"]] for v in vs)/sum(l["length"] for l in ls)
            return dict(rawQueue=len(queue),pcuQueue=sum(v["pcu"] for v in queue),activeCount=len(vs),activePcu=pcu,densityPcuPerKmPerOpenLane=round(pcu/km,2) if km else None,occupancy=min(100,round(occ*100,1)),maxWait=max((v["waitTime"] for v in vs),default=0),avgWait=round(sum(v["waitTime"] for v in vs)/max(1,len(vs)),2),isBlocked=not opened,effectiveOpenLanes=len(opened))
        for edge,ls in groups.items():
            for l in ls:
                lanes[l["id"]]=metrics([l])
            if ls[0]["junction"] in self.geo["junctions"]:
                approaches[edge]=metrics(ls)
        corridors={}
        for edge in self.geo["corridors"]:
            ratios=[(l["length"]-v["lanePos"])/l["length"] for l in groups[edge] for v in by_lane[l["id"]] if v["speed"]<.5]
            corridors[edge]=round(min(1,max(ratios,default=0)),3)
        self.max_queue=max(self.max_queue,max(m["rawQueue"] for m in approaches.values()))
        stats=dict(totalSpawned=self.departed,totalArrived=self.arrived,throughputVehPerMin=round(60*self.arrived/max(1,tick),2),throughputPcuPerMin=round(60*self.exited_pcu/max(1,tick),2),avgWaitAll=round((self.exited_wait+sum(w for w,_ in self.active.values()))/max(1,self.departed),2),maxQueueOverall=self.max_queue)
        return dict(tick=tick,vehicles=vehicles,pedestrians=peds,lanes=lanes,approaches=approaches,corridors=corridors,stats=stats)
