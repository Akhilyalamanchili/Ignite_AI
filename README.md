# FlowSense — Traffic Simulation Lab

Module 1 runs a three-junction Indian left-hand arterial in Eclipse SUMO and streams each simulated second over a labelled Python TraCI connection. A React and Three.js diorama and a Canvas schematic share the same network and live state.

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

Open **http://127.0.0.1:8000**. The server starts headless SUMO automatically and serves the built frontend. Ctrl+C shuts down its owner thread and SUMO process. Use `--gui` on the backend command for the native SUMO window. On Windows use the virtual environment's Scripts directory. The Eclipse SUMO wheel provides netconvert and the runtime binaries on supported platforms. The generator also checks SUMO_HOME/bin and PATH.

For development, after installing the Python and frontend dependencies above, run `npm run dev` from the repository root or `frontend/`. This starts the backend with SUMO and the Vite frontend together. Open the local URL Vite prints (usually http://localhost:5173). Press Ctrl+C to stop both servers. Vite proxies HTTP and WebSocket traffic to port 8000. The viewer can display the compiled static network while reconnecting and reports errors from `/api/health`. If the backend is already running separately, use `npm run dev:frontend` from `frontend/`.

## Simulation

J1 and J3 have four arms each. J2 has five, including a 45-degree northeast arm. The junction centres are 130 m apart, with 82 m east/west boundary stubs. Motor lanes are 3.2 m wide with 0.8 m sublanes. Pedestrian sidewalks are 2.8 m wide. The generator emits the plain XML, compiled network, native signal program and viewer geometry into `backend/sumo_net/`. Geometry uses unshifted metres. Three.js maps (x,y) to (x,0,-y). Vehicle fronts face local -Z and rotate by minus the SUMO angle. SUMO reports the front bumper, so rendering offsets each model by half its length.

The fixed controller uses compatible motor groups derived from netconvert, with 28-second major greens, 12-second short protected movements, three seconds amber and two seconds all-red. An exclusive pedestrian interval lasts ceil(longest crossing length / 1.2) + 7 seconds, followed by a full crossing clearance. Request Walk adds a pedestrian waiting for the next protected service. Controllers and policies can be supplied through the [controller contract](backend/sim/controllers/README.md).

Demand uses seeded arrival credits and seeded route/class selection. Each slider generates boundary demand for trips that traverse its approach. Connector demand therefore also contributes vehicles upstream. SUMO retains pending insertions when entry space is unavailable. Mixed traffic includes motorcycles, autos, cars, vans, buses and trucks. Initial demand starts from an empty corridor. Steps advance one simulated second regardless of playback rate.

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

Queues count approach vehicles below 0.5 m/s. PCU weights are 0.5 for motorcycles, 1 for autos/cars, 1.5 for vans and 3 for buses/trucks. Density divides active PCU by the open lane-kilometres and returns null for a fully closed approach. Occupancy estimates the proportion of lane length occupied by vehicle bodies. Spillback reports distance from the stop line to the rearmost queued vehicle divided by connector length.

Wait accumulates each tick below 0.1 m/s. The corridor mean includes completed and active trips. Throughput is cumulative exits per simulated minute from startup. Maximum queue is the largest queue observed on one approach. Pending insertions and authority obstacles do not count as spawned trips. Traffic and environmental values in the viewer come from SUMO.

## Verify

```sh
.venv/bin/python backend/tests/test_module1_sumo.py
cd frontend && npm run build
```

The headless integration test recompiles the network, checks left-hand geometry including the angled arm, advances real TraCI physics, tests class mix, protected crossings, changing demand, closures and metric accounting.
