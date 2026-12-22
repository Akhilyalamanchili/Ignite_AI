"""Run directly with the project venv. Requires loopback sockets for real TraCI."""
import json
import sys
import unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[2]))
from backend.sumo_net.build_network import build
from backend.sim.config import NET, MIX
from backend.sim.engine import World

class EnvironmentTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        build()

    def test_invalid_numeric_controls_preserve_world(self):
        world=World()
        try:
            world.step()
            before=world.snapshot()
            for op,value in (("RESET",2.7),("RESET",False),("SET_SPEED",True),
                             ("SET_VOLUMES",{"W-J1":True}),("SET_MIX",{"car":True})):
                with self.subTest(command=op,value=value):
                    with self.assertRaises(ValueError):
                        world.command(dict(type=op,value=value))
                    self.assertEqual(world.snapshot(),before)
        finally:
            world.close()

    def test_labels_reset_and_reproducibility(self):
        first=World(label="test_fixed",seed=19)
        try:
            second=World(label="test_other",seed=19)
            try:
                for _ in range(15):
                    self.assertEqual(first.step(),second.step())
                first.command(dict(type="PAUSE"))
                first.command(dict(type="STEP_ONCE"))
                self.assertEqual(second.tick,15)
                self.assertEqual(first.tick,16)
                first.command(dict(type="RESET",value="same"))
                self.assertEqual(first.tick,0)
                for _ in range(15):
                    replay=first.step()
                self.assertEqual(replay,second.snapshot())
            finally:
                second.close()
        finally:
            first.close()

    def test_geometry_and_runtime(self):
        geo=json.loads((NET/"network_geometry.json").read_text())
        self.assertEqual([len(j["crossings"]) for j in geo["junctions"].values()],[4,5,4])
        self.assertTrue(all(l["width"]==3.2 and "pedestrian" not in l["allowed"] for l in geo["lanes"]))
        for l in geo["lanes"]:
            reverse=next(r for r in geo["lanes"] if r["edgeId"]=="-".join(reversed(l["edgeId"].split("-"))) and r["index"]==l["index"])
            x,y=l["shape"][0];u,v=reverse["stopLine"];dx,dy=l["tangent"]
            self.assertGreater(dx*(y-v)-dy*(x-u),0)
        w=World()
        try:
            self.assertEqual(float(w.conn.simulation.getOption("lateral-resolution")),.8)
            w.command(dict(type="PAUSE"))
            w.command(dict(type="STEP_ONCE"))
            self.assertEqual(w.tick,1)
            lane="N2-J2_1";before=w.conn.lane.getAllowed(lane)
            w.command(dict(type="TOGGLE_LANE_BLOCK",value=lane))
            self.assertEqual(tuple(w.conn.lane.getAllowed(lane)),("authority",))
            snap=w.step()
            self.assertIn("block_"+lane,w.conn.vehicle.getIDList())
            self.assertFalse(any(v["id"].startswith("block_") for v in snap["vehicles"]))
            self.assertEqual(snap["approaches"]["N2-J2"]["effectiveOpenLanes"],1)
            self.assertAlmostEqual(w.conn.vehicle.getSpeed("block_"+lane),0)
            w.command(dict(type="CLEAR_ALL_BLOCKS"))
            self.assertEqual(set(before),set(w.conn.lane.getAllowed(lane)))
            w.command(dict(type="APPLY_PRESET",value="Off-Peak"))
            w.command(dict(type="SET_VOLUMES",value={k:0 for k in w.spawn.volumes}))
            serial=w.spawn.serial;w.step();self.assertEqual(serial,w.spawn.serial)
            w.command(dict(type="SET_VOLUMES",value={"W-J1":120}))
            w.step();self.assertEqual(w.spawn.serial,serial+2)
            w.command(dict(type="APPLY_PRESET",value="Normal"))
            w.command(dict(type="REQUEST_PED_WALK",value=":J1_c0_0"))
            classes=set();crossed=set();walk=set()
            for _ in range(200):
                snap=w.step()
                classes.update(v["type"] for v in snap["vehicles"])
                crossed.update(p["edgeId"] for p in snap["pedestrians"] if "_c" in p["edgeId"])
                for id,sig in snap["signals"].items():
                    self.assertEqual(len(sig["stateStr"]),len(geo["junctions"][id]["links"]))
                    if sig["pedWalkActive"]:
                        walk.add(id)
                        self.assertTrue(all(sig["stateStr"][i]=="r" for i in range(len(sig["stateStr"])) if i not in geo["junctions"][id]["crossings"]))
            self.assertEqual(classes,{name for name,weight in MIX.items() if weight>0})
            self.assertEqual(walk,set(geo["junctions"]))
            self.assertTrue(crossed)
            self.assertGreater(snap["stats"]["totalArrived"],0)
            self.assertEqual(snap["stats"]["totalSpawned"],snap["stats"]["totalArrived"]+len(snap["vehicles"]))
            self.assertGreater(snap["stats"]["avgWaitAll"],0)
            print(f"Tick {w.tick}: {snap['stats']}; observed {len(crossed)} pedestrian crossings")
        finally:
            w.close()

if __name__=="__main__":
    unittest.main()
