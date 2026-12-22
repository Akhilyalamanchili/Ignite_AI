# FlowSense handoff

Module 1 uses a real three-junction SUMO network, the fixed controller, live WebSocket state and the React/Three.js viewer. Start the built app from the repository root with `.venv/bin/python -m backend.app`, then open http://127.0.0.1:8000. See README.md for installation and native GUI instructions.

The headless integration suite passed with 204 simulated ticks, all six vehicle classes, pedestrian service, closures, isolated simultaneous worlds and deterministic reset. The six-minute Normal run with seed 42 recorded 117 exits. Longer runs can produce SUMO sublane collision warnings. Keep collision reporting enabled during controller evaluation.

The TypeScript check and Vite production build passed. Browser checks exercised live playback, a single paused tick, lane closure and clearing, night mode and the 2D schematic. Hardware FPS and visual parity with the native SUMO GUI still need measurement on the presentation laptop.

Module 2 starts at backend/sim/controllers/base.py. Read backend/sim/controllers/README.md for decision timing and link-index handling.
