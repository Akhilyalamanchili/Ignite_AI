"""One clearance state machine for fixed, adaptive and optional learned policies."""
import math
from .base import SignalController

DEFAULTS = dict(minGreen=8,maxGreen=35,amberDuration=3,allRedDuration=2,
                antiStarvationWait=45,pedMaxWait=40,switchMargin=.05,
                w1=.35,w2=.25,w3=.25,w4=.10,w5=.15,queueCap=25,densityCap=150,platoonCap=8)

class InterlockedController(SignalController):
    adaptive = False

    def __init__(self, geometry):
        self.geometry = geometry
        self.status, self.scores, self.events, self.fsm = {}, {}, [], {}
        self.plans, self.movements, self.clearance = {}, {}, {}
        for tls,j in geometry["junctions"].items():
            phases = []
            for phase in j["phases"]:
                motor = "".join("r" if i in j["crossings"] else c for i,c in enumerate(phase))
                if "y" not in motor and any(c in "Gg" for c in motor) and motor not in phases:
                    phases.append(motor)
            self.plans[tls] = phases
            self.movements[tls] = [[j["links"][str(i)] for i,c in enumerate(p) if c in "Gg"] for p in phases]
            self.clearance[tls] = math.ceil(max(c["length"] for c in geometry["crossings"] if c["id"].startswith(":"+tls+"_")) / 1.2)
            self.fsm[tls] = dict(stage="GREEN",start=0,current=0,target=0,ped=False,last=[-1]*len(phases))

    def score(self, tls, state, cfg):
        result = []
        for links in self.movements[tls]:
            ids = {link["fromLane"] for link in links}
            lanes = [state["lanes"][i] for i in ids]
            incoming = {i.rsplit("_",1)[0] for i in ids}
            outgoing = {m["toLane"].rsplit("_",1)[0] for m in links}
            wait = max(l["maxWait"] for l in lanes)
            queue = sum(l["pcuQueue"] for l in lanes)
            density = max((state["approaches"][e]["densityPcuPerKmPerOpenLane"] or 0 for e in incoming),default=0)
            platoon = sum(state.get("platoons",{}).get(i,0) for i in ids)
            pressure = max((max(state["corridors"][e],state["approaches"][e]["occupancy"]/100,
                                int(state["approaches"][e]["isBlocked"])) for e in outgoing if e in state["corridors"]),default=0)
            terms = [min(1,queue/cfg["queueCap"]),min(1,density/cfg["densityCap"]),
                     min(1,wait/cfg["antiStarvationWait"]),min(1,platoon/cfg["platoonCap"]),pressure if pressure>.70 else 0]
            value=sum(v*cfg["w"+str(k)]*(1 if k<5 else -1) for k,v in enumerate(terms,1))
            result.append(dict(D=round(value,4),terms=terms,wait=wait,queue=queue,approaches=sorted(incoming),outgoing=sorted(outgoing & state["corridors"].keys()),spillback=pressure))
        return result

    def log(self,tick,tls,event,cur,target,reason):
        self.events.append(dict(id=f"{tick}-{tls}-{event}-{len(self.events)}",tick=tick,tlsId=tls,eventType=event,
                                phaseFrom=cur+1,phaseTo=target+1,scoresSnapshot=self.scores.get(tls,[]),
                                topReason=reason,message=f"Tick {tick:04} · {tls} · {reason}"))

    def choose(self,tls,state,cfg,elapsed,ped):
        f=self.fsm[tls]
        cur=f["current"]
        following=(cur+1)%len(self.plans[tls])
        if not self.adaptive:
            return (following,following==0 or ped>=cfg["pedMaxWait"],"SWITCH") if elapsed>=cfg["green"] else None
        scores=self.scores[tls]
        other=[i for i in range(len(scores)) if i!=cur]
        best=max(other,key=lambda i:(scores[i]["D"],-f["last"][i]))
        if elapsed<cfg["minGreen"]: return None
        if elapsed>=cfg["maxGreen"]: return best,ped>=0,"MAX_GREEN"
        if ped>=cfg["pedMaxWait"]: return best,True,"PED_SERVE"
        starved=[i for i in other if scores[i]["wait"]>=cfg["antiStarvationWait"] and f["last"][i]<f["last"][cur]]
        if starved and scores[cur]["wait"]<cfg["antiStarvationWait"]: return min(starved,key=lambda i:(f["last"][i],-scores[i]["wait"])),False,"ANTI_STARVATION"
        if ped>=0 and max(s["D"] for s in scores)<=0: return best,True,"PED_SERVE"
        exceeds_margin = scores[best]["D"] - scores[cur]["D"] > cfg["switchMargin"]
        if scores[cur]["terms"][4] and exceeds_margin:
            return best,False,"SPILLBACK_HOLD"
        if scores[cur]["queue"] == 0 and scores[cur]["terms"][3] == 0 and scores[best]["queue"] > 0:
            return best, ped >= 0, "GAP_OUT"
        if exceeds_margin:
            return best,False,"SWITCH"
        return None

    def decide(self,tick,state,config):
        cfg=DEFAULTS|config
        result={}
        self.events=[]
        for tls,phases in self.plans.items():
            f=self.fsm[tls]
            stage,cur,elapsed=f["stage"],f["current"],tick-f["start"]
            ped=state.get("pedDemand",{}).get(tls,-1)
            if self.adaptive: self.scores[tls]=self.score(tls,state,cfg)
            limits=dict(AMBER=cfg["amberDuration"],ALL_RED=cfg["allRedDuration"],PED_WALK=7,
                        PED_CLEAR=self.clearance[tls],GREEN=cfg["maxGreen"] if self.adaptive else cfg["green"])
            if stage=="GREEN":
                f["last"][cur]=tick
                change=self.choose(tls,state,cfg,elapsed,ped)
                if change:
                    target,walk,event=change
                    f.update(target=target,ped=walk,stage="AMBER",start=tick)
                    if self.adaptive:
                        sc=self.scores[tls]
                        reason=(f"Pedestrian waiting {ped}s; clear traffic for a walk interval." if walk else
                                f"{event.replace('_',' ').title()}: P{cur+1} → P{target+1} after {elapsed}s; demand {sc[cur]['D']:.2f} vs {sc[target]['D']:.2f}, competing queue {sc[target]['queue']:g} PCU.")
                        if event=="SPILLBACK_HOLD":
                            exits=", ".join(sc[cur]["outgoing"])
                            reason=f"Hold P{cur+1}: downstream {exits} spillback {sc[cur]['spillback']:.0%}. Switch to P{target+1} (demand {sc[target]['D']:.2f} vs {sc[cur]['D']:.2f})."
                        if event=="ANTI_STARVATION":
                            reason=f"P{target+1} has waited {sc[target]['wait']:.0f}s; switch after {elapsed}s of P{cur+1} green."
                        if event=="GAP_OUT":
                            reason=(f"Gap-out: P{cur+1} cleared after {elapsed}s; "
                                    f"switch to P{target+1} ({sc[target]['queue']:g} PCU waiting).")
                        self.log(tick,tls,event,cur,target,reason)
                elif self.adaptive and elapsed>=cfg["minGreen"] and elapsed%5==0 and self.scores[tls][cur]["queue"]:
                    self.log(tick,tls,"EXTEND",cur,cur,f"Keep P{cur+1} green at {elapsed}s; {self.scores[tls][cur]['queue']:g} PCU queued.")
            elif elapsed>=limits[stage] and not (
                stage in ("PED_CLEAR","ALL_RED") and any(
                    p["edgeId"].startswith(":"+tls+"_c") for p in state["pedestrians"]
                )
            ):
                if stage=="AMBER": next_stage="ALL_RED"
                elif stage=="PED_WALK": next_stage="PED_CLEAR"
                elif stage=="PED_CLEAR": next_stage="ALL_RED"
                elif f["ped"]:
                    next_stage="PED_WALK"
                    f["ped"]=False
                else:
                    next_stage="GREEN"
                    f["current"]=f["target"]
                f.update(stage=next_stage,start=tick)
            stage,cur=f["stage"],f["current"]
            motor=phases[cur]
            signal="r"*len(motor)
            if stage=="GREEN": signal=motor
            elif stage=="AMBER": signal="".join("y" if c in "gG" else "r" for c in motor)
            elif stage=="PED_WALK":
                crossing=self.geometry["junctions"][tls]["crossings"]
                signal="".join("G" if i in crossing else "r" for i in range(len(motor)))
            age=tick-f["start"]
            self.status[tls]=dict(phase=stage,phaseIndex=cur+1,stateStr=signal,elapsed=age,
                                  remaining=max(0,limits[stage]-age),pedWalkActive=stage=="PED_WALK")
            result[tls]=signal
        return result

