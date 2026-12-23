import copy
import json
import math
import queue
import secrets
import threading
import time
import tempfile
import os
import traceback
from pathlib import Path
import traci
from filelock import FileLock
from .config import NET, TIMING, binary, EMERGENCY
from .spawner import Spawner
from .state_extractor import Extractor
from .controllers.fixed import FixedController

START_LOCK=threading.Lock()
# getFreeSocketPort releases the socket before SUMO binds. Serialize startup
# across independent training processes as well as the live server threads.
START_FILE_LOCK=Path(tempfile.gettempdir())/f"flowsense-traci-{getattr(os,'getuid',lambda:0)()}.lock"

class World:
    """A world and its connection belong exclusively to the owning worker."""
    def __init__(self,label="sim_main",seed=42,gui=False,controller=FixedController, net_dir=NET):
        self.label,self.seed,self.gui,self.controller_type=label,seed,gui,controller
        self.net_dir=Path(net_dir)
        self.geometry=json.loads((self.net_dir/"network_geometry.json").read_text())
        self.conn=None
        self.open()

    def open(self):
        args=[binary("sumo-gui" if self.gui else "sumo"),"-n",str(self.net_dir/"network.net.xml"),"-r",str(self.net_dir/"types.rou.xml"),"--seed",str(self.seed),"--step-length","1.0","--lateral-resolution","0.8","--collision.action","warn","--no-step-log","true","--time-to-teleport","-1"]
        if self.gui:
            args+=["--start"]
        with START_LOCK, FileLock(str(START_FILE_LOCK),timeout=120):
            traci.start(args,label=self.label,doSwitch=False,numRetries=5)
            self.conn=traci.getConnection(self.label)
        try:
            self.version=self.conn.getVersion()[1]
            self.signal_lengths={j:len(self.conn.trafficlight.getRedYellowGreenState(j)) for j in self.geometry["junctions"]}
            self.spawn=Spawner(self.conn,self.geometry,self.seed)
            self.extractor=Extractor(self.geometry)
            self.controller=self.controller_type(self.geometry)
            self.blocks={}
            self.pending={}
            self.accepted=set()
            self.requests={}
            self.original_permissions={}
            self.config=TIMING.copy()
            self.tick,self.playing,self.speed=0,True,1
            self.state=self.extractor.read(self.conn,{},0)
            self.state["signals"]={j:dict(stateStr=self.conn.trafficlight.getRedYellowGreenState(j),phase="Initial",elapsed=0,remaining=0,pedWalkActive=False) for j in self.geometry["junctions"]}
            self.signals()
        except Exception:
            self.close()
            raise

    def close(self):
        if self.conn:
            self.conn.close()
            self.conn=None

    def signals(self):
        for id,state in self.controller.decide(self.tick,self.snapshot(),self.config).items():
            if len(state)!=self.signal_lengths[id]:
                raise ValueError(f"Signal length mismatch at {id}")
            self.conn.trafficlight.setRedYellowGreenState(id,state)
        self.state["signals"]=copy.deepcopy(self.controller.status) if hasattr(self.controller,"status") else {id:dict(stateStr=self.conn.trafficlight.getRedYellowGreenState(id),phase="External",elapsed=0,remaining=0,pedWalkActive=any(self.conn.trafficlight.getRedYellowGreenState(id)[i] in "Gg" for i in j["crossings"])) for id,j in self.geometry["junctions"].items()}

    def advance(self,batch,walk=None):
        """Advance one physics tick using externally generated demand."""
        tick=self.tick+1
        if walk:
            self.spawn.walk(walk)
            self.requests.setdefault(walk.split("_")[0][1:],self.tick)
        self.pending.update((event.veh_id,event) for event in batch)
        for vid,event in self.pending.items():
            if vid in self.accepted:
                continue
            if self.blocks and any(all(a in self.blocks or b in self.blocks for a,b in choices)
                                   for choices in self.spawn.route_lanes[event.route_id]):
                continue
            self.conn.vehicle.add(vid,event.route_id,event.vType,departLane=event.departLane,departSpeed="max")
            self.accepted.add(vid)
        self.conn.simulationStep()
        self.tick=tick
        departed=set(self.conn.simulation.getDepartedIDList())
        waits={vid:tick-event.spawn_tick+int(vid not in departed) for vid,event in self.pending.items()}
        previous=self.state["signals"]
        self.state=self.extractor.read(self.conn,self.blocks,tick,waits)
        self.state["signals"]=previous
        for vid in departed:
            self.pending.pop(vid,None)
            self.accepted.discard(vid)
        stats=self.state["stats"]
        emergency_pending=[waits[vid] for vid,event in self.pending.items() if event.vType in EMERGENCY]
        stats["emergencyWaitTotal"]+=sum(emergency_pending)
        stats["emergencyCount"]+=len(emergency_pending)
        stats["avgEmergencyWaitSec"]=stats["emergencyWaitTotal"]/max(1,stats["emergencyCount"])
        for tls,start in self.requests.items():
            self.state["pedDemand"][tls]=max(tick-start,self.state["pedDemand"].get(tls,0))
        self.signals()
        for tls,status in self.state["signals"].items():
            if status["pedWalkActive"]:
                self.requests.pop(tls,None)
        return self.snapshot()

    def step(self):
        return self.advance(*self.spawn.batch(self.tick+1))

    def snapshot(self):
        return {**self.state,"blocks":copy.deepcopy(self.blocks),"control":dict(playing=self.playing,speed=self.speed,seed=self.seed,preset=self.spawn.preset,volumes=self.spawn.volumes.copy(),mix=self.spawn.mix.copy(),config=self.config.copy())}

    def block(self,lane,preferred=None):
        info=next((l for l in self.geometry["lanes"] if l["id"]==lane),None)
        if info is None:
            raise ValueError("Select a vehicle lane")
        c=self.conn
        obstacle="block_"+lane
        if lane in self.blocks:
            c.vehicle.remove(obstacle)
            c.lane.setDisallowed(lane,self.original_permissions.pop(lane))
            del self.blocks[lane]
            return
        pos=preferred if preferred is not None else max(1,info["length"]-25)
        occupied=[]
        for id in c.lane.getLastStepVehicleIDs(lane):
            front=c.vehicle.getLanePosition(id)
            occupied.append((front-c.vehicle.getLength(id)-2,front+2))
        # Keep the barrier near the requested position and out of occupied footprints.
        candidates=sorted(range(2,int(info["length"])-1),key=lambda s:abs(s-pos))
        pos=next((s for s in candidates if all(s<rear or s-1>front for rear,front in occupied)),None)
        if pos is None:
            raise ValueError("Lane is full. Clear space before placing a barricade.")
        original=c.lane.getDisallowed(lane)
        edge=info["edgeId"]
        route="barrier_"+edge
        if route not in c.route.getIDList():
            c.route.add(route,[edge])
        c.vehicle.add(obstacle,route,"barricade",departLane=str(info["index"]),departPos=str(pos),departSpeed="0")
        try:
            c.vehicle.moveTo(obstacle,lane,pos)
            c.vehicle.setSpeed(obstacle,0)
            c.vehicle.setLaneChangeMode(obstacle,0)
            c.lane.setAllowed(lane,["authority"])
        except Exception:
            c.vehicle.remove(obstacle)
            raise
        self.original_permissions[lane]=original
        x,y=c.simulation.convert2D(edge,pos,info["index"])
        self.blocks[lane]=dict(x=x,y=y,laneId=lane,angle=math.degrees(math.atan2(*info["tangent"])))

    def command(self,msg):
        op=msg["type"]
        value=msg.get("value")
        if op=="RESET":
            if value=="new":
                seed=secrets.randbelow(2**31-1)
            elif value in (None,"same"):
                seed=self.seed
            elif type(value) is int or isinstance(value,str):
                seed=int(value)
            else:
                raise ValueError("Seed must be a nonnegative 31-bit integer")
            if not 0<=seed<2**31:
                raise ValueError("Seed must be a nonnegative 31-bit integer")
            self.close()
            self.seed=seed
            self.open()
        elif op in ("PLAY","PAUSE"):
            self.playing=op=="PLAY"
        elif op=="STEP_ONCE":
            if not self.playing:
                self.step()
        elif op=="SET_SPEED" and type(value) in (int,float) and value in (.5,1,2,5):
            self.speed=value
        elif op=="APPLY_PRESET":
            self.spawn.set_preset(value)
        elif op in ("SET_VOLUMES","SET_MIX"):
            target=self.spawn.volumes if op=="SET_VOLUMES" else self.spawn.mix
            if not isinstance(value,dict) or any(k not in target or type(v) not in (int,float) or not 0<=v<=120 for k,v in value.items()):
                raise ValueError("Invalid demand setting")
            if op=="SET_MIX" and sum((target|value).values())<=0:
                raise ValueError("Select at least one vehicle class")
            target.update(value)
            if op=="SET_VOLUMES":
                self.spawn.preset="Custom"
        elif op=="REQUEST_PED_WALK":
            self.spawn.walk(value)
        elif op=="TOGGLE_LANE_BLOCK":
            self.block(value,msg.get("position"))
        elif op=="CLEAR_ALL_BLOCKS":
            for lane in list(self.blocks):
                self.block(lane)
        elif op=="UPDATE_CONFIG":
            if not isinstance(value,dict) or set(value)-set(TIMING) or any(type(v)!=int for v in value.values()):
                raise ValueError("Invalid timing settings")
            c=self.config|value
            if not (1<=c["minGreen"]<=c["green"]<=c["maxGreen"]<=180 and 3<=c["amber"]<=60 and 2<=c["allRed"]<=60):
                raise ValueError("Invalid timing bounds or clearance")
            self.config=c
        else:
            raise ValueError("Unknown command or value")
        if op in ("TOGGLE_LANE_BLOCK","CLEAR_ALL_BLOCKS"):
            # Paused edits update open-lane denominators without advancing wait counters.
            lanes=copy.deepcopy(self.state["lanes"])
            approaches=copy.deepcopy(self.state["approaches"])
            for l in self.geometry["lanes"]:
                m=lanes[l["id"]]
                m["isBlocked"]=l["id"] in self.blocks
                m["effectiveOpenLanes"]=int(not m["isBlocked"])
                m["densityPcuPerKmPerOpenLane"]=round(1000*m["activePcu"]/l["length"],2) if not m["isBlocked"] else None
            for edge,m in approaches.items():
                open_lanes=[l for l in self.geometry["lanes"] if l["edgeId"]==edge and l["id"] not in self.blocks]
                m["effectiveOpenLanes"]=len(open_lanes)
                m["isBlocked"]=not open_lanes
                m["densityPcuPerKmPerOpenLane"]=round(1000*m["activePcu"]/sum(l["length"] for l in open_lanes),2) if open_lanes else None
            self.state={**self.state,"lanes":lanes,"approaches":approaches}

class Worker(threading.Thread):
    def __init__(self,gui=False):
        super().__init__(name="sumo-owner",daemon=True)
        self.gui=gui
        self.commands=queue.Queue(maxsize=256)
        self.stop_event=threading.Event()
        self.latest=None
        self.error=None
        self.version=None

    def run(self):
        world=None
        try:
            world=World(gui=self.gui)
            self.version=world.version
            self.latest=world.snapshot()
            due=time.monotonic()
            while not self.stop_event.is_set():
                delay=max(0,due-time.monotonic()) if world.playing else .2
                try:
                    msg=self.commands.get(timeout=min(.2,delay))
                    try:
                        world.command(msg)
                        self.error=None
                        if msg["type"] in ("PLAY","RESET","SET_SPEED"):
                            due=time.monotonic()+1/world.speed
                    except (ValueError,KeyError,TypeError,traci.TraCIException) as exc:
                        self.error=str(exc)
                    self.latest={**world.snapshot(),"commandError":self.error}
                except queue.Empty:
                    pass
                if world.playing and time.monotonic()>=due:
                    self.latest=world.step()
                    due=time.monotonic()+1/world.speed
        except Exception as exc:
            traceback.print_exc()
            self.error=str(exc)
        finally:
            if world:
                world.close()
