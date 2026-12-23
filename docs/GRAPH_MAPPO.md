# FlowSense graph MAPPO research implementation

## Design

The existing Python SUMO engine is the source of truth for traffic physics. Training and evaluation use the same World.advance() path as the web comparison, with a seeded independent arrival generator and no browser playback delays. Training runs separate SUMO processes with a shared PyTorch policy. The existing adaptive and fixed controllers remain available. The policy is selectable in the viewer as Graph MAPPO.

This is an experimental simulation controller. The policies and traffic models require further validation before any real-road use.

References:
- [MAPPO (Yu et al., 2022)](https://arxiv.org/abs/2103.01955)
- [CoLight (Wei et al., 2019)](https://arxiv.org/abs/1905.05717)
- [Capacity-aware back-pressure (Gregoire et al.)](https://arxiv.org/abs/1309.6484)
- [Movement demand and pressure features (Zhang et al., 2022)](https://proceedings.mlr.press/v162/zhang22ah.html)
- [SUMO signal control](https://sumo.dlr.de/docs/Simulation/Traffic_Lights.html)

The architecture is a new implementation using these published ideas. No third-party traffic checkpoint is assumed compatible with the FlowSense geometry, per-movement representation and safety action masks.

## State and action structure

Movement feature vector, 25 floats in this order (see observations.py):

1. Movement vehicle count / 20.
2. Movement queued PCU / 20.
3. Incoming PCU density / 150.
4. Incoming occupancy fraction.
5. Movement average vehicle wait / 120 s.
6. Movement maximum wait / 120 s.
7. Incoming lane arrival EMA, vehicles/s.
8. Incoming lane departure EMA, vehicles/s.
9. Incoming speed / 14 m/s.
10. Moving approaching vehicles / 20.
11. Outgoing occupancy fraction.
12. Outgoing free-storage area / lane area.
13. Downstream spillback score.
14. Outgoing occupancy growth rate × 10.
15. Emergency vehicle presence.
16. Maximum emergency wait / 120 s.
17–25. Fractions for motorcycle, auto, car, van, bus, truck, ambulance, fire engine and other emergency vehicle.

The structured observations have dimensions N × P × M × 25, N × P × 8 (phase descriptors), N × 10 (node descriptors), N × N × 8 (directed connector descriptors) and N × 4 × 10 (recent node summaries). N is the number of signals, P the maximum number of candidate phases, and M the maximum number of movements in a phase. Padding, movement, graph and legal action masks are distinct. Graph attention uses the two-hop neighborhood through two edge-aware attention layers. A GRU processes four recent decision observations; these observations may have different time spacing. The shared actor scores each candidate phase, including the current phase to hold. The critic pools all nodes. During inference the actor uses local features and its graph neighborhood; the head-of-line pressure variant additionally uses the broadcast network occupancy scalar to activate its shared-lane congestion correction. It does not require the centralized critic.

The optimized phase inventory is generated from maximal independent sets of the SUMO junction foe graph. Available receiving lanes determine the effective protected subset when a phase begins. A signal request can hold a current phase or transition to another legal phase. Mandatory, unavailable and singleton choices receive no actor gradient. The controller tracks the actual green subset during yellow and clearance. Yellow and all-red durations are enforced; occupied internal junction lanes can extend clearance. Oversaturated receiving lanes, closed lanes, insufficient entry gaps and finite storage influence feasibility and pressure. A min-green commitment can leave an already active movement green until the next safe transition; SUMO's junction keep-clear behavior remains enabled. No claim of zero physical collisions is made, since vehicle-following and sublane models can independently produce collisions.

Emergency priority is triggered by an approaching emergency vehicle with a feasible movement. Overdue pedestrian and traffic service use the same interlocks. If inference fails, the controller reverts to capacity-aware pressure. Max-green termination can lead to a safe all-red hold if no other candidate is feasible. Service age is tracked by actual controlled movement, including partially masked phases, to prioritize feasible overdue traffic. The head-of-line pressure variant considers the first three vehicles of a heavily queued shared lane, favoring phases that can discharge the leading turning movements.

## Reward and optimization

Per simulation tick:
- Waiting cost: incremental stopped vehicle-seconds, including pending demand, divided by fixed storage reference (sum of lane lengths / 10 m).
- Density cost: lane-length-weighted squared occupied-area fractions.
- Fairness cost: squared delay beyond 120 s for active and pending vehicles, normalized by the same reference.
- Spillback cost: mean squared excess beyond 80% normalized connector queue extent.

Initial reward is the negative weighted sum with weights 0.45, 0.35, 0.12 and 0.08. A single network reward trains a shared actor and centralized value function. PPO uses per-action masked categorical likelihoods, elapsed-time discount and GAE at asynchronous decision events, gradient clipping, entropy regularization and robust value loss. A pressure logit prior and initial expert imitation stabilize early exploration. The no-graph run trains an otherwise matching actor/critic architecture independently. The checkpoint stores weights, optimizer, schema, curriculum stage and progress. The trainer uses CPU rollout workers and can optimize on CUDA when a CUDA-enabled PyTorch build is installed.

## Reproduce

The `models/` directory is excluded from Git. Store trained checkpoints separately and copy `graph_mappo.pt` into a local `models/` directory before selecting MAPPO in a fresh clone. The training script creates its output directory automatically.

From the project root:

```sh
.venv/bin/python -m pip install -r backend/requirements-rl.txt
.venv/bin/python backend/sumo_net/build_network.py
.venv/bin/python -m backend.scripts.train_mappo --episodes-per-stage 20 --duration 900 --workers 4 --output models/graph_mappo.pt
.venv/bin/python -m backend.scripts.evaluate_mappo --duration 900 --seeds 101 102 103 104 105 --workers 4
```

Use --config backend/configs/mappo.json for reusable training settings. --reward-weights WAIT DENSITY FAIRNESS SPILLBACK enables reward balance experiments. Use --resume with the same output, seed, curriculum configuration and a larger episodes-per-stage value to continue the last recorded stage. --initialize starts a new optimizer from compatible weights. --start-stage and --end-stage use zero-based indices. --device cuda requests a CUDA-enabled training installation. The workspace currently has CPU PyTorch installed. The NVIDIA RTX 3050 is present but the CPU wheel cannot use it. See the [PyTorch installation selector](https://pytorch.org/get-started/locally/) for an appropriate CUDA wheel.

The seven curriculum stages include a single intersection, mixed vehicles, existing corridor, 2×2 grid, severe corridor overload, 2×2 surge and unseen larger 3×3 layouts. Generated networks are isolated under experiments/networks and can be regenerated. Demand is randomized with Poisson arrivals and route/class sampling. Labels low/medium/high/extreme/overload/surge use 2/5/10/20/35/6 vehicles per minute per external approach before random multipliers; the surge triples demand during the middle 30% of an episode. These values are operational test labels, and have not been calibrated as exact demand-to-capacity ratios. The incident scenario closes a connector from the beginning of an episode and reopens it halfway through; separate tests check closed receiving-road signal masking and pending emergency delay.

Evaluation records every requested run and paired bootstrap confidence intervals. Short episodes are useful engineering tests but do not establish long-horizon stability, traffic safety, or superiority to a tuned adaptive controller. The graphless ablation uses a separate checkpoint and should receive the same training budget for a conclusive comparison.

## Website

```sh
cd frontend
npm run build
cd ..
.venv/bin/python -m backend.app
```

Open http://127.0.0.1:8000. In Controls → Algorithm choose Graph MAPPO (trained) or Capacity-aware max pressure. A change between phase inventories starts a new paired run with the same seed, demand configuration and schedule. The viewer shows legal candidate phases, policy decisions, receiving-capacity holds, occupancy and emergency wait. The default remains the existing adaptive controller until comparative results justify changing it.

The training pipeline writes JSON Lines; evaluation writes CSV, JSON and PNG figures. See [PERFORMANCE.md](PERFORMANCE.md) for the measured results and CONTINUE.md for the final run status and experimental limitations.

## Spatial demand curriculum

The area-training configuration adds geographically concentrated demand to the existing uniform load, surge and incident profiles. Scenario generation remains independent of controller actions, with paired seeds for reproducibility.

| Profile | Traffic pattern |
|---|---|
| approach_peak | A rotating selected external approach receives 24–44 vehicles/min with lighter background demand. |
| junction_peak | A selected junction receives concentrated demand; routes are preferentially directed through it, including interior grid junctions. |
| destination_peak | Arrivals from multiple source roads head toward the same destination. |
| commute_peak | Directional boundary arrivals favor long cross-network routes. |
| moving_peak | Intense demand rotates among three selected approaches during the episode. |
| freight_peak | A localized burst includes a higher proportion of buses and trucks. |
| event_release | A selected group of approaches experiences a large temporary arrival surge and subsequent recovery. |

Additional curriculum stages train these seven profiles on the existing corridor, 2×2 and 3×3 networks, then cycle through individual corridor approaches. Periodic replay preserves exposure to earlier demand scenarios. Training and evaluation use the same timing defaults as the live paired simulator. The original selected checkpoint is backed up locally.

The density reward is extended with a configurable tail term: for the area experiment, 70% of the density cost comes from lane-length-weighted squared occupancy and 30% from the mean squared occupancy of the most congested 10% of lanes. Waiting, fairness and spillback retain their existing weights. This makes geographically concentrated congestion visible even when the overall network occupancy is relatively low. Scenario metadata is saved with each rollout and evaluation record, including selected origins, target junction/destination, peak rate and vehicle composition.

```sh
# Start a new area experiment from the previous trained checkpoint.
cp models/graph_mappo.pt models/graph_mappo_before_area_training.pt
.venv/bin/python -m backend.scripts.train_mappo --config backend/configs/area_training.json --initialize models/graph_mappo_before_area_training.pt

# Continue from the last saved stage and episode after interruption.
.venv/bin/python -m backend.scripts.train_mappo --config backend/configs/area_training.json --resume
```

The selected model is evaluated on independent validation seeds using network metrics and hotspot-specific queue/wait costs. The headless workers use a cross-process startup lock to prevent TraCI port collisions.

The additional `local_overload` scenario raises one selected approach to 70–110 vehicles/min while retaining background demand elsewhere. A separate training variant reduces the pressure prior from 3.0 to 2.0. An optional learned-transition variant allows the actor to select among compatible legal phases during mandatory clearance-triggering decisions and among phases serving the oldest overdue movement. Emergency priorities remain deterministic, and the green limits, conflict checks, receiving-capacity masks and pedestrian clearance remain active. Older checkpoints retain their original decision behavior because the new flag defaults to false.

```sh
.venv/bin/python -m backend.scripts.train_mappo --config backend/configs/area_overload_training.json --initialize models/graph_mappo_area.pt
.venv/bin/python -m backend.scripts.train_mappo --config backend/configs/area_transition_training.json --initialize models/graph_mappo_area_overload.pt
```
