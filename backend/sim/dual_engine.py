import queue
import secrets
import threading
import time
import traceback
from collections import deque
import traci
from .engine import World
from .controllers.fixed import FixedController
from .controllers.drl_controller import PyTorchDRLController, CHECKPOINT as DQN_CHECKPOINT
from .controllers.capacity import CapacityController
from pathlib import Path

MAPPO_CHECKPOINT=Path(__file__).resolve().parents[2]/"models"/"graph_mappo.pt"
from .controllers.adaptive import DEFAULTS
from .data_loader import route_catalog

BOUNDS=dict(minGreen=(1,180),maxGreen=(1,180),amberDuration=(3,60),allRedDuration=(2,60),
            antiStarvationWait=(1,600),pedMaxWait=(1,300),switchMargin=(0,1),queueCap=(1,200),
            densityCap=(1,500),platoonCap=(1,100),**{f"w{i}":(0,1) for i in range(1,6)})

class DualRunner:
    def __init__(self,seed=42,gui="",controller_name="dynamic",factory=None):
        self.gui=gui
        self.controller_name=controller_name
        if factory is None:
            factory=self.controller_factory(controller_name)
        self.worlds={}
        try:
            for name,ctrl in (("fixed",FixedController),("dynamic",factory)):
                w=World(name,seed,gui in (name,"both"),ctrl)
                self.worlds[name]=w
                w.config.update(DEFAULTS)
                w.pending={}
                w.accepted=set()
                w.requests={}
            self.fixed,self.dynamic=self.worlds.values()
            if controller_name=="drl":
                self.dynamic.controller.enabled=True
            self.catalog=route_catalog(self.fixed)
        except BaseException:
            self.close()
            raise
        self.metrics_history=deque(maxlen=3600)
        self.schedule=None
        self.origin=0
        self.events=[]
        self.last_batch=[]
        self.generation=0

    @staticmethod
    def controller_factory(name):
        if name in ("dynamic","drl"):
            return PyTorchDRLController
        if name=="pressure":
            return CapacityController
        if name=="mappo":
            import torch
            from backend.rl.checkpoints import load_model
            from backend.rl.controller import MAPPOController
            torch.set_num_threads(1)
            model,_=load_model(MAPPO_CHECKPOINT)
            return lambda geometry: MAPPOController(geometry,model)
        raise ValueError("Unknown controller")

    def close(self):
        try:
            if "fixed" in self.worlds: self.worlds["fixed"].close()
        finally:
            if "dynamic" in self.worlds: self.worlds["dynamic"].close()

    @property
    def data_source(self): return "DATA" if self.schedule is not None else "SYNTHETIC"

    def snapshot(self):
        a,b=self.fixed.snapshot(),self.dynamic.snapshot()
        def delta(key,sign):
            baseline=a["stats"][key]
            return round(sign*100*(b["stats"][key]-baseline)/baseline,2) if baseline else None
        return dict(tick=a["tick"],generation=self.generation,fixed=a,dynamic=b,dataSource=self.data_source,
                    deltas=dict(waitReductionPct=delta("avgWaitAll",-1),throughputGainPct=delta("rollingVehPerMin",1),
                                maxQueueReductionPct=delta("maxQueueOverall",-1)),
                    scores=self.dynamic.controller.scores.copy(),newDecisions=list(self.events),
                    pendingPerturbations=[],activeController=self.controller_name,
                    drlAvailable=DQN_CHECKPOINT.is_file(),mappoAvailable=MAPPO_CHECKPOINT.is_file(),
                    aiDecisions=getattr(self.dynamic.controller,"decision_details",{}).copy(),requestedIds=[e.veh_id for e in self.last_batch])

    def walk(self,crossing):
        for w in self.worlds.values():
            w.spawn.walk(crossing)
            w.requests.setdefault(crossing.split("_")[0][1:],w.tick)

    def step(self):
        tick=self.fixed.tick+1
        scheduled=None if self.schedule is None else self.schedule.get(tick-self.origin-1,[])
        batch,walk=self.fixed.spawn.batch(tick,scheduled)
        self.last_batch=batch
        for w in self.worlds.values():
            w.advance(batch,walk)
        self.events=list(self.dynamic.controller.events)
        snap=self.snapshot()
        self.metrics_history.append(dict(tick=tick,fixed=snap["fixed"]["stats"],dynamic=snap["dynamic"]["stats"],
                                        deltas=snap["deltas"],events=list(self.events)))
        return snap

    def command(self,msg):
        op,val=msg["type"],msg.get("value")
        self.events=[]
        if op=="RESET":
            seed=self.fixed.seed if val in ("same","same_seed",None) else secrets.randbelow(2**31) if val in ("new","new_seed") else int(val)
            if not 0<=seed<2**31: raise ValueError("Invalid seed")
            schedule,generation=self.schedule,self.generation
            self.close()
            self.__init__(seed,self.gui,self.controller_name)
            self.schedule,self.generation=schedule,generation+1
        elif op=="STEP_ONCE":
            if not self.fixed.playing: return self.step()
        elif op=="REQUEST_PED_WALK": self.walk(val)
        elif op in ("UPLOAD_ARRIVALS","CLEAR_ARRIVALS"):
            self.schedule=val if op=="UPLOAD_ARRIVALS" else None
            self.origin=self.fixed.tick
        elif op=="SET_ACTIVE_CONTROLLER":
            if val==self.controller_name:
                return self.snapshot()
            if val not in ("dynamic","drl","pressure","mappo"):
                raise ValueError("Unknown controller")
            if val=="drl" and not DQN_CHECKPOINT.is_file() or val=="mappo" and not MAPPO_CHECKPOINT.is_file():
                raise ValueError("Model checkpoint unavailable")
            if {val,self.controller_name}<={"dynamic","drl"}:
                ctrl=self.dynamic.controller
                if val=="drl" and ctrl.model is None:
                    raise ValueError("Optional plug-in — no checkpoint loaded")
                ctrl.enabled=val=="drl"
                self.controller_name=val
            else:
                # Phase inventories differ. Start a fresh paired run rather
                # than transferring a live signal into an incompatible plan.
                try:
                    factory=self.controller_factory(val)
                except Exception as exc:
                    raise ValueError(f"Controller unavailable: {exc}") from exc
                if val=="drl":
                    probe=factory(self.dynamic.geometry)
                    if not probe.available:
                        raise ValueError("Optional plug-in — no checkpoint loaded")
                schedule,generation=self.schedule,self.generation
                seed,gui=self.fixed.seed,self.gui
                config,volumes,mix=self.fixed.config.copy(),self.fixed.spawn.volumes.copy(),self.fixed.spawn.mix.copy()
                preset,playing,speed=self.fixed.spawn.preset,self.fixed.playing,self.fixed.speed
                blocks={lane:pos for lane,pos in self.fixed.blocks.items()}
                self.close()
                self.__init__(seed,gui,val,factory)
                self.schedule,self.generation=schedule,generation+1
                for w in self.worlds.values():
                    w.config.update(config)
                    w.spawn.volumes.update(volumes)
                    w.spawn.mix.update(mix)
                    w.spawn.preset=preset
                    w.playing,w.speed=playing,speed
                for lane in blocks:
                    self.command(dict(type="TOGGLE_LANE_BLOCK",value=lane))
        elif op in ("UPDATE_ALGO_CONFIG","UPDATE_CONFIG"):
            if not isinstance(val,dict): raise ValueError("Expected config object")
            values={dict(amber="amberDuration",allRed="allRedDuration").get(k,k):v for k,v in val.items()}
            for k,v in values.items():
                if type(v) not in (int,float) or not (k in BOUNDS or k=="green"): raise ValueError("Unknown setting")
                lo,hi=BOUNDS.get(k,(1,180))
                if not lo<=v<=hi or (k in ("green","minGreen","maxGreen","amberDuration","allRedDuration","antiStarvationWait","pedMaxWait") and int(v)!=v): raise ValueError("Invalid bounds for "+k)
            c=self.fixed.config|values
            if c["minGreen"]>c["maxGreen"]: raise ValueError("Minimum green exceeds maximum")
            c.update(amber=c["amberDuration"],allRed=c["allRedDuration"])
            for w in self.worlds.values(): w.config=c.copy()
        elif op in ("TOGGLE_LANE_BLOCK","CLEAR_ALL_BLOCKS"):
            lanes=[val] if op=="TOGGLE_LANE_BLOCK" else list(self.fixed.blocks)
            for lane in lanes:
                action=dict(type="TOGGLE_LANE_BLOCK",value=lane)
                if lane not in self.fixed.blocks:
                    info=next((l for l in self.fixed.geometry["lanes"] if l["id"]==lane),None)
                    if info is None: raise ValueError("Unknown motor lane")
                    occupied=[]
                    for w in self.worlds.values():
                        for vid in w.conn.lane.getLastStepVehicleIDs(lane):
                            front=w.conn.vehicle.getLanePosition(vid)
                            occupied.append((front-w.conn.vehicle.getLength(vid)-2,front+2))
                    candidates=sorted(range(2,int(info["length"])-1),key=lambda p:abs(p-info["length"]+25))
                    position=next((p for p in candidates if all(p<a or p-1>b for a,b in occupied)),None)
                    if position is None: raise ValueError("No common clear space for a barrier")
                    action["position"]=position
                self.fixed.command(action)
                try: self.dynamic.command(action)
                except Exception:
                    self.fixed.command(action)
                    raise
                tls=next(l["junction"] for l in self.fixed.geometry["lanes"] if l["id"]==lane)
                cur=self.dynamic.controller.fsm.get(tls,{}).get("current",0)
                self.dynamic.controller.log(self.fixed.tick,tls,"BLOCKAGE",cur,cur,
                                            f"{lane} {'closed' if lane in self.fixed.blocks else 'reopened'} in both worlds.")
                event=self.dynamic.controller.events[-1]
                edge=lane.rsplit("_",1)[0]
                metric=self.dynamic.state["approaches"].get(edge)
                if metric:
                    density=metric["densityPcuPerKmPerOpenLane"]
                    detail=f"{metric['effectiveOpenLanes']} open lanes; "+(f"{density:.1f} PCU per open lane-km." if density is not None else "approach closed.")
                    event["topReason"]+=" "+detail
                    event["message"]+=" "+detail
                self.events.append(event)
            if self.metrics_history and self.events:
                self.metrics_history[-1]=dict(self.metrics_history[-1],events=self.metrics_history[-1]["events"]+self.events)
        else:
            for w in self.worlds.values(): w.command(msg)
        return self.snapshot()

class DualWorker(threading.Thread):
    def __init__(self,gui=""):
        super().__init__(name="dual-sumo",daemon=True)
        self.gui=gui
        self.stop_event=threading.Event()
        self.commands=queue.Queue(maxsize=256)
        self.runner=self.latest=self.error=self.version=None

    def run(self):
        try:
            self.runner=DualRunner(gui=self.gui)
            self.version=self.runner.fixed.version
            self.latest=self.runner.snapshot()
            due=time.monotonic()+1
            while not self.stop_event.is_set():
                w=self.runner.fixed
                try: msg=self.commands.get(timeout=min(.2,max(0,due-time.monotonic())) if w.playing else .2)
                except queue.Empty: msg=None
                if msg:
                    ack=msg.pop("_ack",None)
                    try:
                        self.latest=self.runner.command(msg)
                        self.error=None
                        if ack: ack.set_result(self.latest["tick"])
                    except (ValueError,KeyError,TypeError,traci.TraCIException) as exc:
                        self.error=str(exc)
                        self.latest=dict(self.runner.snapshot(),commandError=self.error)
                        if ack: ack.set_exception(ValueError(self.error))
                    if msg["type"] in ("PLAY","RESET","SET_SPEED"): due=time.monotonic()+1/self.runner.fixed.speed
                if self.runner.fixed.playing and time.monotonic()>=due:
                    self.latest=self.runner.step()
                    due=time.monotonic()+1/self.runner.fixed.speed
        except Exception as exc:
            traceback.print_exc()
            self.error=str(exc)
        finally:
            if self.runner: self.runner.close()

