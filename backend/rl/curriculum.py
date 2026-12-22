"""Staged training with periodic replay of previously encountered scenarios."""
STAGES=(
    ("1",("low","medium"),False),
    ("1",("low","medium","high"),True),
    ("corridor",("low","medium","high"),True),
    ("2",("medium","high","extreme"),True),
    ("corridor",("high","extreme","overload"),True),
    ("2",("high","extreme","surge","incident"),True),
    ("3",("medium","high","extreme","surge","overload"),True),
)

def scenario_for(stage,index):
    topology,levels,heterogeneous=STAGES[stage]
    if stage>0 and index%5==4:
        topology,levels,heterogeneous=STAGES[(index//5)%stage]
    return topology,levels[index%len(levels)],heterogeneous
