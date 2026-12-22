from pathlib import Path
import os
import shutil
import sys

NET = Path(__file__).resolve().parents[1] / "sumo_net"
PCU = dict(motorcycle=.5, auto=1., car=1., van=1.5, bus=3., truck=3.)
MIX = dict(zip(PCU, (32, 21, 31, 8, 5, 3)))
PRESETS = {"Off-Peak": 2, "Normal": 4, "Evening Rush": 10, "Surge Hub": 8}
TIMING = dict(minGreen=10, maxGreen=60, green=28, amber=3, allRed=2)

def binary(name):
    exe=name+".exe" if os.name=="nt" else name
    for path in (Path(sys.prefix)/"Lib"/"site-packages"/"sumo"/"bin"/exe,Path(sys.executable).parent/exe,Path(sys.executable).parent / name, Path(os.getenv("SUMO_HOME", "/usr/share/sumo")) / "bin" / name):
        if path.is_file():
            return str(path)
    if found := shutil.which(name):
        return found
    raise RuntimeError(f"Missing {name}. Activate .venv and run pip install -r backend/requirements.txt, or install Eclipse SUMO.")
