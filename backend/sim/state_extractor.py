from collections import defaultdict, deque
import math
from math import hypot
from typing import TypedDict
import traci.constants as C
from .config import PCU, VEHICLES, EMERGENCY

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

VARIABLES=(C.VAR_TYPE,C.VAR_POSITION,C.VAR_ANGLE,C.VAR_SPEED,C.VAR_ROAD_ID,C.VAR_LANE_ID,C.VAR_LANEPOSITION,C.VAR_WAITING_TIME,C.VAR_ROUTE_ID,C.VAR_ACCELERATION,C.VAR_ROUTE_INDEX)

class Extractor:
    def __init__(self,geometry):
        self.geo=geometry
        self.active={}
        self.completed_waits=[]
        self.exit_window=deque()
        self.peaks=defaultdict(int)
        self.ped_waits={}
        self.lengths={l["id"]:l["length"] for l in geometry["lanes"]}
        self.departed=self.arrived=self.exited_wait=self.exited_pcu=self.max_queue=0
        self.routes={}
        self.previous_lanes={}
        self.arrival_rate=defaultdict(float)
        self.departure_rate=defaultdict(float)
        self.abnormal=0
        self.collisions=0
        self.emergency_waits=[]
        self.active_types={}
        self.travel_times=[]
        self.births={}
        self.abnormal_travel=0

    def read(self,conn,blocks,tick,pending=None):
        pending={} if pending is None else pending
        vehicles,peds=[],[]
        by_lane=defaultdict(list)
        new=set(conn.simulation.getDepartedIDList())
        for id in new:
            if not id.startswith("block_"):
                conn.vehicle.subscribe(id,VARIABLES)
                self.departed+=1
                self.births[id]=tick-(pending.get(id,0))
        for id in conn.simulation.getArrivedIDList():
            if id in self.active:
                wait,pcu=self.active.pop(id)
                self.completed_waits.append(wait)
                self.exit_window.append((tick,pcu))
                self.exited_wait+=wait
                self.exited_pcu+=pcu
                self.arrived+=1
                self.travel_times.append(tick-self.births.pop(id,tick))
                if self.active_types.pop(id,None) in EMERGENCY:
                    self.emergency_waits.append(wait)
        for id,data in conn.vehicle.getAllSubscriptionResults().items():
            cls=data[C.VAR_TYPE]
            if cls not in PCU:
                continue
            x,y=data[C.VAR_POSITION]
            speed=data[C.VAR_SPEED]
            wait=self.active.get(id,(pending.pop(id,0),0))[0]+int(speed<.5)
            self.active[id]=(wait,PCU[cls])
            route_id=data[C.VAR_ROUTE_ID]
            if route_id not in self.routes:
                self.routes[route_id]=conn.route.getEdges(route_id)
            route=self.routes[route_id]
            route_index=data[C.VAR_ROUTE_INDEX]
            self.active_types[id]=cls
            v=dict(id=id,type=cls,priority=int(cls in EMERGENCY),length=VEHICLES[cls][2],acceleration=data[C.VAR_ACCELERATION],destination=route[-1],route=route,routeIndex=route_index,nextEdge=route[route_index+1] if 0<=route_index<len(route)-1 else None,pcu=PCU[cls],x=x,y=y,angle=data[C.VAR_ANGLE],speed=speed,edgeId=data[C.VAR_ROAD_ID],laneId=data[C.VAR_LANE_ID],lanePos=data[C.VAR_LANEPOSITION],waitTime=wait,isBraking=data[C.VAR_ACCELERATION]<-.4,isNew=id in new,routeId=data[C.VAR_ROUTE_ID])
            vehicles.append(v)
            by_lane[v["laneId"]].append(v)
        visible={v["id"] for v in vehicles}
        for id in set(self.active)-visible:
            wait,_=self.active.pop(id)
            self.exited_wait+=wait
            self.completed_waits.append(wait)
            self.abnormal_travel+=tick-self.births.pop(id,tick)
            if self.active_types.pop(id,None) in EMERGENCY:
                self.emergency_waits.append(wait)
            self.abnormal+=1
        self.collisions+=conn.simulation.getCollidingVehiclesNumber()
        current_lanes={v["id"]:v["laneId"] for v in vehicles}
        arrivals=defaultdict(int)
        departures=defaultdict(int)
        for id,lane in current_lanes.items():
            if self.previous_lanes.get(id)!=lane:
                arrivals[lane]+=1
        for id,lane in self.previous_lanes.items():
            if current_lanes.get(id)!=lane:
                departures[lane]+=1
        self.previous_lanes=current_lanes
        for id in self.lengths:
            self.arrival_rate[id]=.9*self.arrival_rate[id]+.1*arrivals[id]
            self.departure_rate[id]=.9*self.departure_rate[id]+.1*departures[id]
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
            occ=sum(VEHICLES[v["type"]][2]*VEHICLES[v["type"]][3] for v in vs)/sum(l["length"]*l["width"] for l in ls)
            counts={name:0 for name in PCU}
            for v in vs: counts[v["type"]]+=1
            storage=sum(l["length"]*l["width"] for l in opened)
            used=sum((VEHICLES[v["type"]][2]+VEHICLES[v["type"]][5])*(VEHICLES[v["type"]][3]+.35) for v in vs)
            free=max(0,storage-used)
            return dict(classCounts=counts,arrivalRate=sum(self.arrival_rate[l["id"]] for l in ls),departureRate=sum(self.departure_rate[l["id"]] for l in ls),avgSpeed=sum(v["speed"] for v in vs)/max(1,len(vs)),freeStorage=free,rawQueue=len(queue),pcuQueue=sum(v["pcu"] for v in queue),activeCount=len(vs),activePcu=pcu,densityPcuPerKmPerOpenLane=round(pcu/km,2) if km else None,occupancy=min(100,round(occ*100,1)),maxWait=max((v["waitTime"] for v in vs),default=0),avgWait=round(sum(v["waitTime"] for v in vs)/max(1,len(vs)),2),isBlocked=not opened,effectiveOpenLanes=len(opened))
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
        while self.exit_window and self.exit_window[0][0]<=tick-60:
            self.exit_window.popleft()
        waits=sorted(self.completed_waits+[w for w,_ in self.active.values()]+list(pending.values()))
        platoons=defaultdict(int)
        for v in vehicles:
            if v["edgeId"] in corridors and v["speed"]>.5 and self.lengths.get(v["laneId"],1e6)-v["lanePos"]<=80:
                platoons[v["laneId"]]+=1
        ped_demand={}
        for ped in peds:
            wait=ped["waitingTime"]
            self.ped_waits[ped["id"]]=self.ped_waits.get(ped["id"],0)+int(wait>0)
            edge=ped["edgeId"]
            tls=edge.split("_")[0].lstrip(":") if edge.startswith(":") else edge.split("-")[-1]
            if wait>0 and tls in self.geo["junctions"]:
                ped_demand[tls]=max(ped_demand.get(tls,0),wait)
        for edge,m in approaches.items():
            self.peaks[edge]=max(self.peaks[edge],m["rawQueue"])
            m["maxQueue"]=self.peaks[edge]
        for edge in corridors:
            if approaches[edge]["isBlocked"]: corridors[edge]=1.
        stats.update(avgWaitAll=round(sum(waits)/max(1,len(waits)),2),
                     p95WaitSec=waits[max(0,math.ceil(.95*len(waits))-1)] if waits else 0,
                     maxWaitSec=max(waits,default=0),pendingEntry=len(pending),pendingEntryWait=sum(pending.values()),
                     rollingVehPerMin=len(self.exit_window),rollingPcuPerMin=sum(p for _,p in self.exit_window),
                     activeQueueVeh=sum(m["rawQueue"] for m in approaches.values()),
                     activeQueuePcu=sum(m["pcuQueue"] for m in approaches.values()),
                     avgPedWaitSec=round(sum(self.ped_waits.values())/max(1,len(self.ped_waits)),2),
                     maxPedWaitSec=max(self.ped_waits.values(),default=0))
        stats.update(totalRequested=self.departed+len(pending),totalWaitSec=sum(waits),abnormalRemovals=self.abnormal,
                     collisionVehicleEvents=self.collisions,networkOccupancy=sum(lanes[l["id"]]["occupancy"]*l["length"] for l in self.geo["lanes"])/sum(self.lengths.values()),
                     avgTravelTimeSec=sum(self.travel_times)/max(1,len(self.travel_times)),
                     totalTravelTimeSec=sum(self.travel_times)+self.abnormal_travel+sum(tick-start for start in self.births.values())+sum(pending.values()),
                     emergencyWaitTotal=sum(self.emergency_waits)+sum(w for id,(w,_) in self.active.items() if self.active_types[id] in EMERGENCY),
                     emergencyCount=len(self.emergency_waits)+sum(t in EMERGENCY for t in self.active_types.values()))
        stats["avgEmergencyWaitSec"]=stats["emergencyWaitTotal"]/max(1,stats["emergencyCount"])
        stats["avgWaitSec"]=stats["avgWaitAll"]
        return dict(platoons=dict(platoons),pedDemand=ped_demand,tick=tick,vehicles=vehicles,pedestrians=peds,lanes=lanes,approaches=approaches,corridors=corridors,stats=stats)
