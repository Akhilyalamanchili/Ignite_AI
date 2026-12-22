import unittest
from pathlib import Path
from backend.sim.dual_engine import DualRunner
from backend.sim.controllers.drl_controller import PyTorchDRLController
from backend.sim.data_loader import parse,sample

class Module2(unittest.TestCase):
    def setUp(self):
        self.r=DualRunner(19)
        self.addCleanup(self.r.close)

    def test_launch_parity(self):
        r=self.r
        for w in r.worlds.values(): w.spawn.set_preset("Off-Peak")
        for _ in range(150):
            s=r.step()
            for w in r.worlds.values():
                self.assertEqual(w.extractor.departed+len(w.pending),r.fixed.spawn.serial)
                self.assertEqual(w.tick,s["tick"])
        self.assertIsNot(r.fixed.conn,r.dynamic.conn)
        self.assertEqual(len(r.metrics_history),150)
        self.assertLess(abs(s["fixed"]["stats"]["avgWaitAll"]-s["dynamic"]["stats"]["avgWaitAll"]),45)

    def test_rush(self):
        r=self.r
        r.command(dict(type="SET_VOLUMES",value={e:16 if e in ("W-J1","E-J3") else 1 for e in r.fixed.spawn.volumes}))
        last={}
        for _ in range(250):
            s=r.step()
            for tls,status in s["dynamic"]["signals"].items():
                if tls in last and last[tls]["phase"]=="GREEN" and status["phase"]=="AMBER":
                    self.assertLessEqual(10,last[tls]["elapsed"]+1)
                    self.assertLessEqual(last[tls]["elapsed"]+1,60)
                last[tls]=status
        a,b=[s[n]["stats"] for n in ("fixed","dynamic")]
        print("Rush benchmark",[(m["avgWaitAll"],m["maxQueueOverall"]) for m in (a,b)],flush=True)
        self.assertLess(b["avgWaitAll"],a["avgWaitAll"])
        self.assertLess(b["maxQueueOverall"],a["maxQueueOverall"])
        self.assertLess(max(m["maxWait"] for e,m in s["dynamic"]["approaches"].items() if e.startswith(("N","S"))),220)

    def test_block(self):
        r=self.r
        for _ in range(60):r.step()
        lane="N2-J2_1"
        s=r.command(dict(type="TOGGLE_LANE_BLOCK",value=lane))
        self.assertEqual(s["newDecisions"][0]["eventType"],"BLOCKAGE")
        for w in r.worlds.values():
            self.assertEqual(w.conn.lane.getAllowed(lane),("authority",))
            self.assertEqual(w.state["approaches"]["N2-J2"]["effectiveOpenLanes"],1)
        for _ in range(60):
            s=r.step()
            for name in r.worlds:
                self.assertFalse(any(v["id"].startswith("block_") for v in s[name]["vehicles"]))
        r.command(dict(type="CLEAR_ALL_BLOCKS"))
        for w in r.worlds.values(): self.assertFalse(w.blocks)

    def test_pedestrians(self):
        r=self.r
        r.command(dict(type="APPLY_PRESET",value="Surge Hub"))
        r.command(dict(type="REQUEST_PED_WALK",value=":J2_c0_0"))
        stages={n:[] for n in r.worlds}
        for _ in range(220):
            s=r.step()
            for name,w in r.worlds.items():
                for tls,sig in s[name]["signals"].items():
                    crossings=w.geometry["junctions"][tls]["crossings"]
                    if any(p["edgeId"].startswith(":"+tls+"_c") for p in s[name]["pedestrians"]):
                        self.assertTrue(all(c not in "Gg" for i,c in enumerate(sig["stateStr"]) if i not in crossings))
                    if any(sig["stateStr"][i]=="G" for i in crossings):
                        self.assertTrue(all(c=="r" for i,c in enumerate(sig["stateStr"]) if i not in crossings))
                stage=s[name]["signals"]["J2"]["phase"]
                if stages[name][-1:]!=[stage]: stages[name].append(stage)
        for seq in stages.values():
            self.assertIn("PED_WALK PED_CLEAR ALL_RED"," ".join(seq))

    def test_spillback(self):
        r=self.r
        for lane in ("J2-J3_1","J2-J3_2"):r.command(dict(type="TOGGLE_LANE_BLOCK",value=lane))
        events=set()
        for _ in range(200):
            s=r.step()
            events.update(e["eventType"] for e in s["newDecisions"] if e["tlsId"]=="J2")
        self.assertGreater(max(p["terms"][4] for p in s["scores"]["J2"]),.7)
        self.assertIn("SPILLBACK_HOLD",events)

    def test_schedule(self):
        r=self.r
        schedule,errors=parse(sample(),r.catalog)
        self.assertFalse(errors)
        r.command(dict(type="UPLOAD_ARRIVALS",value=schedule))
        requested=set()
        for tick in range(180):
            s=r.step()
            self.assertEqual(len(s["requestedIds"]),len(schedule.get(tick,[])))
            requested.update(s["requestedIds"])
            for w in r.worlds.values():
                self.assertEqual(len(requested),len(w.pending)+w.extractor.departed)
                self.assertTrue(set(s["requestedIds"]) <= set(w.pending)|set(w.extractor.active))
        _,errors=parse(sample().replace("W-J1","nonexistent"),r.catalog)
        self.assertTrue(errors)

    def test_pending_wait_survives_closure_and_entry(self):
        r=self.r
        _,errors=parse("[]",r.catalog)
        self.assertTrue(errors)
        route=r.catalog["J1","W-J1","straight"]
        r.command(dict(type="UPLOAD_ARRIVALS",value={0:[("car",route)]}))
        for lane in ("W-J1_1","W-J1_2"):
            r.command(dict(type="TOGGLE_LANE_BLOCK",value=lane))
        for tick in range(1,6):
            snap=r.step()
            for name in r.worlds:
                stats=snap[name]["stats"]
                self.assertEqual((stats["pendingEntry"],stats["avgWaitAll"]),(1,tick))
                self.assertEqual(stats["maxWaitSec"],tick)
        r.command(dict(type="CLEAR_ALL_BLOCKS"))
        for _ in range(10): snap=r.step()
        for w in r.worlds.values():
            self.assertFalse(w.pending)
            self.assertGreaterEqual(w.state["stats"]["avgWaitAll"],5)

    def test_drl_guard(self):
        ctrl=PyTorchDRLController(self.r.fixed.geometry,Path("no-checkpoint.pt"))
        self.assertIsNone(ctrl.model)
        self.assertFalse(ctrl.enabled)
        self.assertEqual(len(ctrl.decide(0,self.r.dynamic.snapshot(),self.r.dynamic.config)),3)

class ApiIntegration(unittest.TestCase):
    def test_http_replay_and_worker_shutdown(self):
        import json
        import socket
        import threading
        import time
        import urllib.request as http
        import urllib.error
        import uvicorn
        from websockets.sync.client import connect
        from backend.app import app
        with socket.socket() as listener:
            listener.bind(("127.0.0.1",0))
            port=listener.getsockname()[1]
            server=uvicorn.Server(uvicorn.Config(app,log_level="error"))
            thread=threading.Thread(target=server.run,kwargs={"sockets":[listener]},daemon=True)
            thread.start()
            base=f"http://127.0.0.1:{port}"
            try:
                for _ in range(100):
                    try:
                        with http.urlopen(base+"/api/health",timeout=1) as res:
                            if json.load(res)["connected"]: break
                    except OSError: pass
                    time.sleep(.1)
                else: self.fail("Dual server did not become ready")
                processes=[w.conn._process for w in app.state.worker.runner.worlds.values()]
                with connect(f"ws://127.0.0.1:{port}/ws/sim",proxy=None) as ws:
                    def receive(predicate):
                        for _ in range(15):
                            data=json.loads(ws.recv(timeout=5))
                            if predicate(data): return data
                        self.fail("Missing expected snapshot")
                    ws.send(json.dumps(dict(type="PAUSE")))
                    old=receive(lambda s:not s["fixed"]["control"]["playing"])["tick"]
                    with http.urlopen(base+"/api/arrivals/sample") as res: content=res.read()
                    with self.assertRaises(urllib.error.HTTPError) as invalid:
                        http.urlopen(base+"/api/arrivals/upload",data=content.replace(b"W-J1",b"bad"))
                    self.assertEqual(invalid.exception.code,422)
                    self.assertIn("field",json.load(invalid.exception)["detail"][0])
                    with http.urlopen(base+"/api/arrivals/upload",data=content) as res:
                        self.assertEqual(json.load(res)["startTick"],old+1)
                    receive(lambda s:s["dataSource"]=="DATA")
                    serial=app.state.worker.runner.fixed.spawn.serial
                    ws.send(json.dumps(dict(type="STEP_ONCE")))
                    snap=receive(lambda s:s["tick"]==old+1)
                    self.assertEqual(snap["fixed"]["tick"],snap["dynamic"]["tick"])
                    self.assertEqual(snap["requestedIds"],[f"v{i}" for i in range(serial+1,serial+4)])
                    for w in app.state.worker.runner.worlds.values():
                        self.assertTrue(set(snap["requestedIds"])<=set(w.pending)|set(w.extractor.active))
                    with http.urlopen(base+f"/api/history?since_tick={old+1}") as res:
                        self.assertEqual(json.load(res)[0]["tick"],old+1)
                    with http.urlopen(base+"/api/arrivals/clear",data=b"") as res: self.assertEqual(res.status,200)
                    receive(lambda s:s["dataSource"]=="SYNTHETIC")
            finally:
                server.should_exit=True
                thread.join(12)
            self.assertFalse(thread.is_alive())
            self.assertTrue(all(proc.poll() is not None for proc in processes))

if __name__=="__main__": unittest.main()

