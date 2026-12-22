# Controller contract

Pass a controller factory to `World(label="fixed", seed=42, controller=FixedController)`. Give each additional world its own thread, label and controller instance. The factory receives the compiled geometry. SUMO API calls belong to the world’s thread. Controllers can operate without a TraCI connection.

```python
class DynamicAdaptiveController(SignalController):
    def decide(self, tick: int, state: dict, config: dict) -> dict[str, str]:
        ...
```

The decision at tick *t* controls the interval [t, t+1). Link positions come from `geometry["junctions"][tls_id]["links"]`. Each output must have exactly the compiled number of characters. Reuse compatible green movement groups from the compiled phases. Enforce amber, all-red, pedestrian clearance and green bounds in the controller. A policy can score permitted movement groups before the safety state machine selects the next phase.

The initial input is tick zero. Subsequent inputs contain poses, per-lane and per-approach metrics, spillback and accumulated statistics from the completed physics step. The decision input includes the signal metadata from the interval just completed, lane closures and current controls. The published snapshot includes the chosen signal state for the next interval. A controller may expose a `status` dictionary keyed by junction, containing `stateStr`, `phase`, `elapsed`, `remaining` and `pedWalkActive`.

For reproducible evaluation, use identical seeds, command schedules and demand settings in both worlds. Record snapshots at equal simulated ticks. The transport streams the latest state for interactive viewing. A lossless evaluation recorder belongs immediately after `World.step()`.
