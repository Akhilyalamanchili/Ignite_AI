# FlowSense — resume here

Paused during Module 1 integration. Keep the fixed-cycle baseline until the viewer passes verification. The project is in the working tree, uncommitted.

**Built:** The SUMO generator and compiled left-hand network (J1/J2/J3, 44 motor lanes, 13 crossings), seeded mixed traffic, pedestrians, lane closures, metrics, labelled TraCI worker, FastAPI/WebSocket server, and React/Three.js + Canvas viewer. See README.md for launch commands and backend/sim/controllers/README.md for the controller hook.

**Verified:** Headless SUMO ran 204 ticks with all six vehicle types, pedestrians crossing, live volume changes, and a physical lane blocker excluded from metrics. Separate labelled worlds and same-seed reset produced identical snapshots. A longer run showed occasional sublane collision warnings. Following adjustments to vehicle spacing and connector demand, the network was rebuilt; the final settings still need a regression run.

**Resume in this order:**

1. Run `.venv/bin/python backend/tests/test_module1_sumo.py` from the repository root. Check collision warnings during a longer Normal run.
2. In `frontend/`, check whether the background npm install finished. Run `npm install` if needed, then `npm run build`. The production build and browser checks are pending.
3. Start or restart `.venv/bin/python -m backend.app` after building. Open http://127.0.0.1:8000 and check /api/health. The server was launched during development; check before starting a second copy.
4. Verify 3D alignment at the angled J2 arm, lane picks and cones, walk requests, exact paused stepping, night view, and 2D fallback. Check Ctrl+C cleanup. Then continue with Module 2.
