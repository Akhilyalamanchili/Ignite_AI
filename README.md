# FlowSense — Traffic Simulation Lab

Module 2 runs the same Indian left-hand corridor in two independent SUMO processes. Fixed and adaptive signals receive one shared arrival stream. The default Split Compare view renders both worlds in one WebGL canvas. Focus views, driver view, day/night, the Module 1 mentor replay and 2D comparison are available in the viewer.

## Run locally

From the repository root, install Python 3.11+ and Node.js 22.12+ dependencies:

```sh
python -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.txt
.venv/bin/python backend/sumo_net/build_network.py
cd frontend
npm ci
npm run build
cd ..
.venv/bin/python -m backend.app
```

Open **http://127.0.0.1:8000**. The server starts headless SUMO automatically and serves the built frontend. Ctrl+C shuts down its owner thread and SUMO process. Use `--gui fixed`, `--gui dynamic`, or `--gui both` for native SUMO windows. On Windows use the virtual environment's Scripts directory. The Eclipse SUMO wheel provides netconvert and the runtime binaries on supported platforms. The generator also checks SUMO_HOME/bin and PATH.

For development, after installing the Python and frontend dependencies above, run `npm run dev` from the repository root or `frontend/`. This starts the backend with SUMO and the Vite frontend together. Python backend changes reload the development server automatically. Open the local URL Vite prints (usually http://localhost:5173). Press Ctrl+C to stop both servers. Vite proxies HTTP and WebSocket traffic to port 8000. The viewer can display the compiled static network while reconnecting and reports errors from `/api/health`. If the backend is already running separately, use `npm run dev:frontend` from `frontend/`.

## Simulation

J1 and J3 have four arms each. J2 has five, including a 45-degree northeast arm. The junction centres are 130 m apart, with 82 m east/west boundary stubs. Motor lanes are 3.2 m wide with 0.8 m sublanes. Pedestrian sidewalks are 2.8 m wide. The generator emits the plain XML, compiled network, native signal program and viewer geometry into `backend/sumo_net/`. Geometry uses unshifted metres. Three.js maps (x,y) to (x,0,-y). Vehicle fronts face local -Z and rotate by minus the SUMO angle. SUMO reports the front bumper, so rendering offsets each model by half its length.

Fixed runs the compiled motor groups in rotation. Adaptive scores each group using queued PCU, density per open lane-km, longest wait, approaching platoons and downstream spillback. Both controllers enforce amber and all-red clearance. Pedestrians get seven seconds of walk followed by clearance computed from crossing length. The pedestrian threshold requests service at the next safe opportunity. Clearance, phase changes, and physical crowding can add further wait.

Use **Controls → Algorithm** to inspect scores and tune constraints. **Decisions** explains switches and extensions. Lane closures, walk requests, resets and single-step commands apply to both worlds. The left baseline and right adaptive view share their camera. Zero-baseline percentage comparisons return null.

## Custom demand and history

Use **Controls → Data → Load sample rush-hour dataset**, or POST UTF-8 CSV or a JSON array to `/api/arrivals/upload`. The fields are `tick,intersection_id,approach,vehicle_type,turn_direction`, for example `0,J1,W-J1,motorcycle,straight`. Turns are left, straight, or right and must match a compiled route. An invalid upload returns HTTP 422 with row and field errors. Tick zero runs on the next simulation step. An upload replaces future synthetic demand, and existing traffic finishes its trips. Reset rewinds the schedule. Use `POST /api/arrivals/clear` to resume synthetic demand and `GET /api/arrivals/sample` to retrieve the 180-tick CSV.

`/ws/sim` broadcasts fixed and dynamic snapshots, decision events, scores, data source and comparative KPIs. `GET /api/history?since_tick=0` returns up to 3,600 compact tick records for the current run. `GET /api/health` reports both connections and optional checkpoint availability. Adaptive controls accept `UPDATE_ALGO_CONFIG` and `SET_ACTIVE_CONTROLLER` in addition to the Module 1 commands.

## Optional learned controller

Adaptive control is the default and needs no PyTorch installation. With PyTorch installed separately, run `python -m backend.scripts.train_drl --episodes 30` from the repository root for an offline DQN starter. It writes a TorchScript model to `models/dqn_flowsense.pt`. Restart the backend and explicitly select the plug-in to use it. The clearance state machine retains control over mandatory transitions. A checkpoint is not bundled.

## API

- `GET /api/health` returns engine connection, SUMO version, readiness and latest error.
- `GET /api/network` returns static polygons, lane centre lines, widths, tangent vectors, link-index maps and scene anchors.
- `WS /ws/sim` returns dynamic TickSnapshot JSON. Commands are JSON objects with a `type` and optional `value`.

| Command | Value |
| --- | --- |
| PLAY, PAUSE, STEP_ONCE, CLEAR_ALL_BLOCKS | Omit |
| SET_SPEED | 0.5, 1, 2 or 5 |
| RESET | same, new, or an integer seed |
| APPLY_PRESET | Off-Peak, Normal, Evening Rush, Surge Hub |
| SET_VOLUMES, SET_MIX | Object mapping approach IDs to vehicles/min, or class IDs to relative weights |
| REQUEST_PED_WALK | Compiled crossing lane ID, e.g. :J2_c0_0 |
| TOGGLE_LANE_BLOCK | Compiled motor lane ID, e.g. N2-J2_1 |
| UPDATE_CONFIG | Integer timing fields minGreen, maxGreen, green, amber, allRed |

Lane closure permissions restrict entry to authority vehicles. A stationary obstacle near 25 m upstream of the stop line makes the closure physical. Its position can shift to avoid overlapping an existing vehicle. Standard vehicles retain their SUMO lane-changing behaviour. A full closure can strand a route until reopened.

## Metric definitions

Queues count approach vehicles below 0.5 m/s. PCU weights are 0.5 for motorcycles, 1 for autos/cars/other emergency cars, 1.5 for vans/ambulances and 3 for buses/trucks/fire engines. Emergency types are available as demand-mix controls and CSV vehicle categories; their default interactive mix weight is zero. Density divides active PCU by the open lane-kilometres and returns null for a fully closed approach. Occupancy estimates the proportion of lane surface area occupied by vehicle footprints. Spillback reports distance from the stop line to the rearmost queued vehicle divided by connector length.

Wait accumulates each tick below 0.5 m/s, including demand held outside the network before admission. The corridor mean and percentiles include completed, active and pending trips. Throughput includes cumulative and trailing 60-tick vehicle and PCU exit counts. Maximum queue is the largest queue observed on one approach. Pending insertions and authority obstacles do not count as spawned trips. Traffic and environmental values in the viewer come from SUMO.

## Verify

```sh
.venv/bin/python backend/tests/test_module1_sumo.py
.venv/bin/python -m unittest -v backend.tests.test_module2_control
cd frontend && npm run build
```

The headless integration test recompiles the network, checks left-hand geometry including the angled arm, advances real TraCI physics, tests class mix, protected crossings, changing demand, closures and metric accounting.

## Graph MAPPO research controller

Trained checkpoints are local artifacts and the `models/` directory is excluded from Git. Keep `models/graph_mappo.pt` on the machine running the backend. On a fresh clone, copy the trained checkpoint from a separate trusted backup or train a new one using the command below. The adaptive and capacity-aware pressure controllers can run without trained weights.

The capacity-aware Graph MAPPO controller uses the existing SUMO engine and traffic network directly for accelerated headless training. See [the architecture, reward design, curriculum, results and run commands](docs/GRAPH_MAPPO.md), [the measured performance report](docs/PERFORMANCE.md) and [the continuation handoff](CONTINUE.md). Select **Graph MAPPO · trained** or **Capacity-aware max pressure** in Controls → Algorithm. Different phase inventories start a new paired comparison using the same configured demand.

```sh
.venv/bin/python -m pip install -r backend/requirements-rl.txt
.venv/bin/python -m backend.scripts.train_mappo --episodes-per-stage 20 --duration 900 --workers 4
.venv/bin/python -m backend.scripts.evaluate_mappo --seeds 101 102 103 104 105
```
