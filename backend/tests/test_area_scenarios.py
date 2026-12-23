"""Localized training demand and congestion reward regression tests."""
import unittest
from backend.rl.environment import TrafficEnv
from backend.rl.scenarios import AREA_LEVELS,Scenario
from backend.rl.rewards import TrafficReward
from backend.sim.controllers.capacity import CapacityController

class AreaScenarios(unittest.TestCase):
    def test_rotating_area_demand_is_reproducible(self):
        env=TrafficEnv(CapacityController,topology="corridor",duration=120)
        try:
            env.reset(seed=76)
            world=env.world
            probe=Scenario(world,0,"approach_peak",True,True)
            origins=probe.origins
            focused={Scenario(world,i,"approach_peak",True,True).focus_origins[0]
                     for i in range(len(origins))}
            self.assertEqual(focused,set(origins))
            for level in AREA_LEVELS:
                a=Scenario(world,113,level,True,True)
                b=Scenario(world,113,level,True,True)
                self.assertEqual(a.describe(),b.describe())
                self.assertEqual([a.batch(t,120) for t in range(1,121)],
                                 [b.batch(t,120) for t in range(1,121)])
                self.assertTrue(a.focus_roads)
            moving=Scenario(world,113,"moving_peak",True,True)
            first,last=moving.focus_origins[0],moving.focus_origins[-1]
            self.assertGreater(moving.demand_rate(first,1,120),moving.demand_rate(last,1,120))
            self.assertGreater(moving.demand_rate(last,120,120),moving.demand_rate(first,120,120))
        finally:
            env.close()

    def test_localized_congestion_increases_density_cost(self):
        geo={"lanes":[{"id":str(i),"length":100} for i in range(20)]}
        state=dict(stats={"totalWaitSec":0},lanes={str(i):{"occupancy":100 if i==0 else 0}
                                                  for i in range(20)},
                   vehicles=[],corridors={},tick=1)
        _,base=TrafficReward(geo).calculate(state,{})
        _,tail=TrafficReward(geo,density_tail_weight=.3).calculate(state,{})
        self.assertGreater(tail[1],base[1])

if __name__=="__main__":
    unittest.main()
