"""Record the two repeatable SUMO runs used in the mentor demo."""
import json
from pathlib import Path

from backend.sim.engine import World

OUTPUT = Path(__file__).resolve().parents[1] / "frontend/src/mentorReplay.json"
LANE = "J1-J2_1"


def record(closed):
    world = World(label="mentor", seed=42)
    try:
        world.spawn.volumes.update({"W-J1": 14, "J1-J2": 8})
        frames = []
        for tick in range(181):
            if tick == 30 and closed:
                world.command({"type": "TOGGLE_LANE_BLOCK", "value": LANE})
            if tick % 5 == 0:
                snap = world.snapshot()
                frames.append(dict(
                    wait=snap["stats"]["avgWaitAll"],
                    peak=snap["stats"]["maxQueueOverall"],
                    queue=snap["approaches"]["J1-J2"]["rawQueue"],
                    dots=[[round(v["x"], 1), round(v["y"], 1)] for v in snap["vehicles"]],
                    barrier=[[round(b["x"], 1), round(b["y"], 1)] for b in snap["blocks"].values()],
                ))
            if tick < 180:
                world.step()
        return frames
    finally:
        world.close()


if __name__ == "__main__":
    OUTPUT.write_text(json.dumps({"open": record(False), "closed": record(True)}, separators=(",", ":")))
