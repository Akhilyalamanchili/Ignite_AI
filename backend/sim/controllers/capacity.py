"""Protected-phase controller with receiving-space checks and safe recovery."""
from collections import defaultdict
from .adaptive import InterlockedController, DEFAULTS
from ..config import VEHICLES, EMERGENCY

class CapacityController(InterlockedController):
    adaptive = True
    interval = 5

    def __init__(self, geometry, mode="pressure", head_of_line=False):
        super().__init__(geometry)
        self.mode = mode
        self.head_of_line = head_of_line
        self.lanes = {lane["id"]: lane for lane in geometry["lanes"]}
        for tls, phases in self.plans.items():
            junction=geometry["junctions"][tls]
            motor=[i for i in range(len(phases[0])) if any(p[i] in "Gg" for p in phases)]
            foes={int(i):set(js) for i,js in junction.get("foes",{}).items()}
            if not foes:
                raise ValueError("Rebuild SUMO network to export movement conflicts")
            def compatible(i,j):
                return j not in foes[i] and i not in foes[j]
            # Every maximal independent set of SUMO's conflict graph is a
            # candidate protected phase. A phase can be reduced at entry
            # when one or more receiving lanes are unavailable.
            neighbors={i:{j for j in motor if i!=j and compatible(i,j)} for i in motor}
            groups=[]
            def maximal(group,possible,excluded):
                if not possible and not excluded:
                    groups.append(group)
                    return
                pivot=max(possible|excluded,key=lambda i:len(possible&neighbors[i]))
                for i in sorted(possible-neighbors[pivot]):
                    maximal(group|{i},possible&neighbors[i],excluded&neighbors[i])
                    possible.remove(i)
                    excluded.add(i)
            maximal(set(),set(motor),set())
            protected=["".join("G" if i in group else "r" for i in range(len(phases[0]))) for group in groups]
            self.plans[tls] = protected
            self.movements[tls] = [[geometry["junctions"][tls]["links"][str(i)] for i,c in enumerate(p) if c=="G"] for p in protected]
            self.fsm[tls].update(stage="ALL_RED",current=0,target=-1,last=[-1]*len(protected),movement_last=[-1]*len(protected[0]),active="r"*len(protected[0]))
        self.available = False
        self.decision_details = {}
        self.by_lane = {}
        self.last_actions = {}
        self.last_masks = {}
        self.last_forced = {}

    def refresh(self,state):
        grouped=defaultdict(list)
        for vehicle in state["vehicles"]:
            grouped[vehicle["laneId"]].append(vehicle)
        self.by_lane=grouped
        self.movement_cache={}

    def movement_data(self,link,state):
        source,target=link["fromLane"],link["toLane"]
        edge=target.rsplit("_",1)[0]
        vehicles=[v for v in self.by_lane[source] if v.get("nextEdge")==edge]
        key=(source,target)
        if key in self.movement_cache:
            return self.movement_cache[key]
        a,b=state["lanes"][source],state["lanes"][target]
        length=self.lanes[target]["length"]
        # Receiving entry gap as well as total remaining storage. Preserve
        # space for vehicles that have committed to crossing during clearance.
        required=max(((VEHICLES[v["type"]][2]+VEHICLES[v["type"]][5]) for v in vehicles),default=6.)
        entry=min((v["lanePos"]-v["length"] for v in self.by_lane[target]),default=length)
        free=b["freeStorage"]
        blocked=b["isBlocked"] or a["isBlocked"] or entry<required or free<required*2.5 or b["occupancy"]>=85
        queue=sum(v["pcu"] for v in vehicles if v["speed"]<.5)
        wait=max((v["waitTime"] for v in vehicles),default=0)
        downstream_edge=target.rsplit("_",1)[0]
        spill=max(b["occupancy"]/100,state["corridors"].get(downstream_edge,0))
        pressure=(queue+0.3*len(vehicles))*max(0,1-spill)-b["pcuQueue"]*.35
        if self.head_of_line and vehicles and (a["rawQueue"]>=6 or state["stats"]["networkOccupancy"]>=12):
            # Account for turning vehicles near the stop line blocking a
            # shared lane. A long queue behind a different turning movement
            # cannot discharge immediately.
            head=sorted(self.by_lane[source],key=lambda v:v["lanePos"],reverse=True)[:3]
            if head:
                compatible=sum(v["nextEdge"]==edge for v in head)
                lead=int(head[0]["nextEdge"]==edge)
                pressure=pressure*(.2+.4*compatible/len(head)+.4*lead)+2.*lead
        emergency=max((1+v["waitTime"]*.01 for v in vehicles if v["type"] in EMERGENCY and self.lanes[source]["length"]-v["lanePos"]<65),default=0)
        result=dict(vehicles=vehicles,blocked=blocked,queue=queue,wait=wait,spill=spill,pressure=pressure,emergency=emergency,entry=entry)
        self.movement_cache[key]=result
        return result

    def score(self,tls,state,cfg):
        result=[]
        for phase,links in zip(self.plans[tls],self.movements[tls]):
            data=[self.movement_data(link,state) for link in links]
            valid=[not d["blocked"] for d in data]
            iterator=iter(valid)
            effective="".join("G" if c=="G" and next(iterator) else "r" for c in phase)
            demand=[d for d in data if d["vehicles"] and not d["blocked"]]
            indices=[i for i,c in enumerate(phase) if c=="G"]
            service=self.fsm[tls]["movement_last"]
            overdue_movements=[(service[i],d["wait"]) for i,d in zip(indices,data) if d["vehicles"] and not d["blocked"]]
            oldest=min((last for last,wait in overdue_movements if wait>=cfg["antiStarvationWait"]),default=None)
            safe=any(valid)
            queue=sum(d["queue"] for d in demand)
            wait=max((d["wait"] for d in demand),default=0)
            spill=max((d["spill"] for d in demand),default=0)
            pressure=sum(d["pressure"] for d in demand)
            density=sum(state["lanes"][lane]["occupancy"]/100 for lane in {l["fromLane"] for l,d in zip(links,data) if not d["blocked"]})
            value={"queue":queue,"density":density}.get(self.mode,pressure+wait*.015)
            result.append(dict(D=value,terms=[min(1,queue/25),min(1,density),min(1,wait/120),0,spill],wait=wait,queue=queue,approaches=sorted({l["fromLane"].rsplit("_",1)[0] for l in links}),outgoing=sorted({l["toLane"].rsplit("_",1)[0] for l in links}),spillback=spill,safe=safe,effective=effective,demand=bool(demand),oldestService=oldest,emergency=max((d["emergency"] for d in demand),default=0)))
        return result

    def legal_options(self,tls,tick,cfg):
        f=self.fsm[tls]
        scores=self.scores[tls]
        safe=[i for i,s in enumerate(scores) if s["safe"] and s["demand"]]
        if not safe:
            safe=[i for i,s in enumerate(scores) if s["safe"]]
        # Prefer compatible multi-movement service over a contained singleton.
        groups=[{j for j,c in enumerate(s["effective"]) if c=="G"} for s in scores]
        safe=[i for i in safe if not any(groups[i]<groups[j] for j in safe)]
        # Identical feasible subsets must not receive multiple policy logits.
        distinct={}
        for i in sorted(safe,key=lambda i:i!=f["current"]):
            distinct.setdefault(scores[i]["effective"],i)
        safe=list(distinct.values())
        if f["stage"]=="GREEN" and tick-f["start"]>=cfg["maxGreen"]:
            safe=[i for i in safe if i!=f["current"]]
        return safe

    def options(self,tls,tick,cfg):
        f=self.fsm[tls]
        scores=self.scores[tls]
        safe=self.legal_options(tls,tick,cfg)
        emergency=[i for i in safe if scores[i]["emergency"]>0]
        overdue=[i for i in safe if scores[i]["oldestService"] is not None and tick-scores[i]["oldestService"]>=cfg["antiStarvationWait"]]
        if f["stage"]=="GREEN" and f["current"] in safe and scores[f["current"]]["wait"]>=cfg["antiStarvationWait"]:
            # Do not interrupt service of overdue traffic after just one
            # minimum-green interval when it is still discharging.
            if tick-f["start"]<min(cfg["maxGreen"],2*cfg["minGreen"]):
                overdue=[]
        if emergency:
            return emergency, "EMERGENCY"
        if overdue:
            return [min(overdue,key=lambda i:(scores[i]["oldestService"],-scores[i]["wait"],-scores[i]["D"]))], "ANTI_STARVATION"
        return safe,None

    def select(self,tls,options,forced,state,tick):
        if not options:
            return -1
        cur=self.fsm[tls]["current"]
        best=max(options,key=lambda i:(self.scores[tls][i]["D"],-self.fsm[tls]["last"][i]))
        if not forced and self.fsm[tls]["stage"]=="GREEN" and cur in options:
            if self.scores[tls][best]["D"] <= self.scores[tls][cur]["D"]+max(1.5,abs(self.scores[tls][cur]["D"])*.2):
                return cur
        return best

    def decide(self,tick,state,config):
        cfg=DEFAULTS|config
        self.refresh(state)
        self.events=[]
        self.last_actions={}
        self.last_masks={}
        self.last_forced={}
        for tls,f in self.fsm.items():
            if f["stage"]=="GREEN":
                for index,c in enumerate(f["active"]):
                    if c=="G":
                        f["movement_last"][index]=tick
                f["last"][f["current"]]=tick
            self.scores[tls]=self.score(tls,state,cfg)
        self.prepare_policy(tick,state,cfg)
        result={}
        for tls,plans in self.plans.items():
            f=self.fsm[tls]
            stage,cur,age=f["stage"],f["current"],tick-f["start"]
            ped=state.get("pedDemand",{}).get(tls,-1)
            occupied=any(v["edgeId"].startswith(":"+tls+"_") for v in state["vehicles"]) or any(p["edgeId"].startswith(":"+tls+"_c") for p in state["pedestrians"])
            options,forced=self.options(tls,tick,cfg)
            limits=dict(GREEN=cfg["maxGreen"],AMBER=cfg["amberDuration"],ALL_RED=cfg["allRedDuration"],PED_WALK=7,PED_CLEAR=self.clearance[tls])
            if stage=="GREEN":
                if age>=cfg["minGreen"]:
                    candidate=self.scores[tls][cur]["effective"]
                    unsafe=any(a=="G" and b!="G" for a,b in zip(f["active"],candidate))
                    switch=unsafe or age>=cfg["maxGreen"] or ped>=cfg["pedMaxWait"] or forced is not None or tick%self.interval==0
                    if switch:
                        reason="PED_SERVE" if ped>=cfg["pedMaxWait"] else "SPILLBACK_HOLD" if unsafe else forced or ("MAX_GREEN" if age>=cfg["maxGreen"] else None)
                        target=self.request(tls,options,reason,state,tick)
                        if reason=="PED_SERVE" or unsafe or target!=cur or age>=cfg["maxGreen"]:
                            f.update(stage="AMBER",start=tick,target=target,ped=ped>=cfg["pedMaxWait"] or (ped>=0 and age>=cfg["maxGreen"]))
                            self.log(tick,tls,reason or "AI_SWITCH",cur,max(0,target),f"{reason or 'AI_SWITCH'}: phase {cur+1} to {target+1 if target>=0 else 'hold'}")
            elif stage=="AMBER" and age>=limits[stage]:
                f.update(stage="ALL_RED",start=tick)
            elif stage=="PED_WALK" and age>=limits[stage]:
                f.update(stage="PED_CLEAR",start=tick)
            elif stage=="PED_CLEAR" and age>=limits[stage] and not occupied:
                f.update(stage="ALL_RED",start=tick)
            elif stage=="ALL_RED" and age>=limits[stage] and not occupied:
                if f["ped"] or ped>=cfg["pedMaxWait"]:
                    f.update(stage="PED_WALK",start=tick,ped=False)
                else:
                    target=f["target"]
                    if target not in options or forced:
                        target=self.request(tls,options,forced,state,tick)
                    if target>=0:
                        f.update(stage="GREEN",start=tick,current=target,target=-1,active=self.scores[tls][target]["effective"])
            stage,cur=f["stage"],f["current"]
            signal="r"*len(plans[cur])
            if stage=="GREEN":
                signal=f["active"]
            elif stage=="AMBER":
                signal=f["active"].replace("G","y")
            elif stage=="PED_WALK":
                signal="".join("G" if i in self.geometry["junctions"][tls]["crossings"] else "r" for i in range(len(signal)))
            age=tick-f["start"]
            self.status[tls]=dict(phase=stage,phaseIndex=cur+1,stateStr=signal,elapsed=age,remaining=max(0,limits[stage]-age),pedWalkActive=stage=="PED_WALK")
            self.decision_details[tls]=dict(safePhases=[i+1 for i in options],reason=forced or ("CAPACITY_HOLD" if not options else self.mode),downstreamBlocked=not bool(options))
            result[tls]=signal
        return result

    def request(self,tls,options,forced,state,tick):
        chosen=self.select(tls,options,forced,state,tick) if options else -1
        self.last_actions[tls]=chosen
        self.last_masks[tls]=options
        self.last_forced[tls]=forced is not None
        return chosen

    def prepare_policy(self,tick,state,cfg):
        pass
