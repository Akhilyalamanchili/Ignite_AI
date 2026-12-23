"""Staged training with periodic replay of previously encountered scenarios."""
from .scenarios import AREA_LEVELS

STAGES=(
    ("1",("low","medium"),False),
    ("1",("low","medium","high"),True),
    ("corridor",("low","medium","high"),True),
    ("2",("medium","high","extreme"),True),
    ("corridor",("high","extreme","overload"),True),
    ("2",("high","extreme","surge","incident"),True),
    ("3",("medium","high","extreme","surge","overload"),True),
    ("corridor",AREA_LEVELS,True),
    ("2",AREA_LEVELS,True),
    ("3",AREA_LEVELS,True),
    ("corridor",("approach_peak",),True),
    ("corridor",("local_overload",),True),
    ("2",("local_overload","moving_peak"),True),
    ("corridor",AREA_LEVELS+("local_overload",),True),
    ("2",AREA_LEVELS+("local_overload",),True),
)

def scenario_for(stage,index):
    topology,levels,heterogeneous=STAGES[stage]
    if stage>0 and index%5==4:
        topology,levels,heterogeneous=STAGES[(index//5)%stage]
    return topology,levels[index%len(levels)],heterogeneous
