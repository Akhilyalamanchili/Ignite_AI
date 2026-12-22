"""Regression tests for protected actions, accounting and learned-policy inputs."""
import unittest
import numpy as np
import torch
from backend.rl.networks import GraphMAPPO,tensor_observation
from backend.rl.controller import MAPPOController
from backend.rl.environment import TrafficEnv
from backend.sim.controllers.capacity import CapacityController
from backend.sim.config import EMERGENCY
from backend.sim.dual_engine import DualRunner

class GraphControl(unittest.TestCase):
    def test_variable_topology_and_signal_conflicts(self):
        torch.set_num_threads(1)
        model=GraphMAPPO(prior=2.)
        for topology in ("1","corridor","2"):
            env=TrafficEnv(lambda g:MAPPOController(g,model,training=True),topology,"extreme",duration=120)
            try:
                env.reset(seed=919)
                observed=0
                previous={}
                for tick in range(120):
                    state,reward,cost=env.tick()
                    world=env.world
                    ctrl=world.controller
                    self.assertTrue(np.isfinite(reward))
                    self.assertEqual(cost.shape,(4,))
                    self.assertEqual(state["stats"]["totalRequested"],env.scenario.serial)
                    self.assertEqual(env.scenario.serial,state["stats"]["totalArrived"]+len(world.extractor.active)+len(world.pending)+state["stats"]["abnormalRemovals"])
                    for tls,signal in state["signals"].items():
                        j=world.geometry["junctions"][tls]
                        greens={i for i,c in enumerate(signal["stateStr"]) if c=="G" and i not in j["crossings"]}
                        for i in greens:
                            self.assertFalse(set(j["foes"][str(i)])&greens)
                        if tls in previous:
                            prev=previous[tls]
                            if prev["phase"]=="GREEN" and signal["phase"]!="GREEN":
                                self.assertEqual(signal["phase"],"AMBER")
                                self.assertGreaterEqual(prev["elapsed"]+1,world.config["minGreen"])
                                self.assertLessEqual(prev["elapsed"]+1,world.config["maxGreen"])
                        previous[tls]=signal
                    event=ctrl.policy_event
                    if event:
                        observed+=1
                        logits,value=model(tensor_observation(event["obs"],"cpu"))
                        self.assertEqual(logits.shape,event["masks"].shape)
                        self.assertTrue(torch.isfinite(value))
                        for i,action in enumerate(event["actions"]):
                            if action>=0:
                                self.assertTrue(event["masks"][i,action])
                self.assertGreater(observed,0)
            finally:
                env.close()

    def test_closed_receiving_lanes_are_red(self):
        env=TrafficEnv(CapacityController,level="extreme",duration=120)
        try:
            env.reset(seed=444)
            world=env.world
            for lane in ("J2-J3_1","J2-J3_2"):
                world.block(lane)
            for _ in range(120):
                state,_,_=env.tick()
                sig=state["signals"]["J2"]["stateStr"]
                for index,link in world.geometry["junctions"]["J2"]["links"].items():
                    if link["toLane"] in world.blocks:
                        self.assertNotEqual(sig[int(index)],"G")
        finally:
            env.close()

    def test_emergency_pending_wait(self):
        runner=DualRunner(7)
        try:
            route=runner.catalog["J1","W-J1","straight"]
            for lane in ("W-J1_1","W-J1_2"):
                runner.command(dict(type="TOGGLE_LANE_BLOCK",value=lane))
            runner.command(dict(type="UPLOAD_ARRIVALS",value={0:[("ambulance",route)]}))
            for i in range(1,6):
                snap=runner.step()
                self.assertEqual(snap["dynamic"]["stats"]["avgEmergencyWaitSec"],i)
                self.assertEqual(snap["dynamic"]["stats"]["emergencyCount"],1)
        finally:
            runner.close()

if __name__=="__main__":
    unittest.main()
