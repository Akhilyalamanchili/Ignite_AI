from pathlib import Path
import os
import shutil
import sys

NET = Path(__file__).resolve().parents[1] / "sumo_net"
VEHICLES = {
    # PCU, SUMO class, length, width, max speed, min gap, acceleration
    "motorcycle": (.5, "motorcycle", 2.1, .8, 13.9, .8, 3.0),
    "auto": (1., "taxi", 2.6, 1.3, 11.1, 1., 1.8),
    "car": (1., "passenger", 4.2, 1.7, 13.9, 1.8, 2.6),
    "van": (1.5, "delivery", 5., 1.9, 12.5, 2., 1.8),
    "bus": (3., "bus", 10.5, 2.5, 10., 2.5, 1.2),
    "truck": (3., "truck", 8.5, 2.4, 9.5, 2.5, 1.0),
    "ambulance": (1.5, "emergency", 5.5, 2., 13.9, 1.8, 2.6),
    "fire_engine": (3., "emergency", 8.5, 2.5, 12., 2.5, 1.3),
    "emergency": (1., "emergency", 4.8, 1.9, 13.9, 1.8, 2.6),
}
PCU = {name: spec[0] for name, spec in VEHICLES.items()}
EMERGENCY = frozenset(("ambulance", "fire_engine", "emergency"))
MIX = dict(zip(PCU, (32, 21, 31, 8, 5, 3, 0, 0, 0)))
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
