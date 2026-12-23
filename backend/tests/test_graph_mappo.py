"""Regression tests for protected actions, accounting and learned-policy inputs."""
import unittest
import json
import numpy as np
import torch
from backend.rl.networks import GraphMAPPO,tensor_observation
from backend.rl.controller import MAPPOController
from backend.rl.environment import TrafficEnv
from backend.sim.controllers.capacity import CapacityController
from backend.sim.config import EMERGENCY, NET
from backend.sim.controllers.adaptive import DEFAULTS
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

    def test_congested_green_prefers_serviceable_queue(self):
        geometry=json.loads((NET/"network_geometry.json").read_text())
        ctrl=MAPPOController(geometry,GraphMAPPO(prior=2.))
        tls="J2"
        phases=ctrl.plans[tls]
        f=ctrl.fsm[tls]
        f.update(stage="GREEN",current=0,start=0,active=phases[0])
        scores=[dict(safe=i<2,demand=i<2,effective=p,queue=0,D=0,
                     wait=0,oldestService=None,emergency=0)
                for i,p in enumerate(phases)]
        scores[0].update(queue=3,D=2)
        scores[1].update(queue=30,D=28)
        ctrl.scores[tls]=scores
        self.assertEqual(ctrl.options(tls,25,DEFAULTS),([1],"QUEUE_CLEAR"))

        scores[0].update(queue=20,D=24)
        self.assertEqual(ctrl.options(tls,25,DEFAULTS),([0],"QUEUE_CLEAR"))

        scores[1]["emergency"]=1
        self.assertEqual(ctrl.options(tls,25,DEFAULTS),([1],"EMERGENCY"))
        scores[1]["emergency"]=0
        scores[1]["safe"]=False
        self.assertEqual(ctrl.options(tls,25,DEFAULTS),([0],"QUEUE_CLEAR"))

    def test_learned_transition_preserves_oldest_service(self):
        geometry=json.loads((NET/"network_geometry.json").read_text())
        model=GraphMAPPO(prior=2.,learned_transitions=True)
        ctrl=MAPPOController(geometry,model,training=True)
        tls="J2"
        ctrl.queue_clear_available=False
        phases=ctrl.plans[tls]
        scores=[dict(safe=i<3,demand=i<3,effective=p,queue=10,D=10,
                     wait=100,oldestService=(0 if i<2 else 40),emergency=0)
                for i,p in enumerate(phases)]
        ctrl.scores[tls]=scores
        options,reason=ctrl.options(tls,150,DEFAULTS)
        self.assertEqual(reason,"ANTI_STARVATION")
        self.assertEqual(set(options),{0,1})
        scores[1]["safe"]=False
        self.assertEqual(ctrl.options(tls,150,DEFAULTS),([0],"ANTI_STARVATION"))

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
