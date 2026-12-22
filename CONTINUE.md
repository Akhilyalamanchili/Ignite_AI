# FlowSense continuation handoff

## Status

The user approved all milestones for the adaptive multi-intersection traffic controller and requested documentation and continuation instructions. All implementation milestones were completed, including an experimental trained checkpoint, accelerated SUMO training, model evaluation, website integration and documentation.

- Architecture, math, safety constraints, feature schema, config, training commands: [docs/GRAPH_MAPPO.md](docs/GRAPH_MAPPO.md)
- Actual experimental results, limitations, confidence intervals and figures: [docs/PERFORMANCE.md](docs/PERFORMANCE.md)
- Selected local inference and resumable checkpoint: models/graph_mappo.pt (same weights as models/graph_mappo_service.pt). The models/ directory is Git-ignored; copy the checkpoint separately to any fresh clone.
- Final training volume across experiments: 256 episodes, 106,800 simulated seconds (29.67 hours).
- Final tests: 168 corridor regression runs, 36 nine-intersection generalization runs, 36 previously unused-seed stress runs.
- Test verification: 15 Python tests passed; TypeScript/Vite build passed; Gymnasium API and integrated controller switching/emergency vehicles exercised.
- Current repository uses CPU PyTorch; CUDA is supported by the training CLI when a suitable PyTorch build is installed. Local RTX 3050 present.
- No training/evaluation jobs remain pending.

## Run the website

From the repository root:

```sh
.venv/bin/python -m pip install -r backend/requirements-rl.txt
cd frontend
npm run build
cd ..
.venv/bin/python -m backend.app
```

Open http://127.0.0.1:8000, then Controls → Algorithm → Graph MAPPO · trained. Capacity-aware pressure and the existing adaptive controller are also available. Switching between phase inventories starts a new paired comparison with the same configured demand.

## Implementation map

- backend/sim/engine.py: common SUMO physics and arrival accounting for live and offline simulation.
- backend/sim/state_extractor.py, config.py and spawner.py: vehicle properties, occupancy, route, waiting and heterogeneous demand.
- backend/sim/controllers/capacity.py: protected phase inventory inferred from SUMO foes, receiving-lane availability, safe transitions, actual movement starvation service and emergency priority.
- backend/rl: observation builder, graph actor/central critic, GRU, reward, environment, scenario and topology generation, rollout training, checkpoint handling.
- backend/scripts/train_mappo.py: curriculum training and checkpointing.
- backend/scripts/select_checkpoint.py: validation on paired seeds and tail-risk-aware checkpoint selection.
- backend/scripts/evaluate_mappo.py: matched demand runs, paired bootstrap intervals and plots.
- backend/configs/mappo.json: reusable initial training settings.
- frontend/src/components/Module2Panels.tsx, Compare.tsx, Actors.tsx: integration, active controller, feasible phases, traffic metrics and emergency vehicle rendering.

## Evidence

Final selected checkpoint was chosen by validation on seeds 701–703 after correcting the per-movement starvation timer. Two head-of-line checkpoints had identical validation scores; the service-fine-tuned model was chosen because it was trained with the corrected logic. An alternative weighting of 0.40 waiting / 0.40 density / 0.12 fairness / 0.08 spillback was evaluated separately and did not improve its validation score.

- experiments/evaluation_complete: combined corrected-controller regression CSV/JSON and plots (8 controllers × 7 scenarios × 3 seeds).
- experiments/evaluation_holdout: unused seeds 401–403, severe demand and surges, 36 runs.
- experiments/evaluation_grid_service: 3×3 grid, seeds 201–203, 36 runs.
- experiments/selection_service.json: final checkpoint comparison and tie-break.
- experiments/training*.jsonl: actual training logs for all variants.
- experiments/evaluation and evaluation_final: historical earlier experiments, preceding the final service correction.

Extreme-demand regression average wait improved from 194.55 s for the preceding graph policy to 180.77 s in the final policy (see exact values in the report). The final graph checkpoint had zero observed gridlock-proxy seconds in the severe unused-seed tests; it still averaged more waiting and occupancy than the existing adaptive controller. The head-of-line non-RL pressure baseline is competitive. The default web comparison therefore remains the existing adaptive controller.

## Reproduce and continue

Preserve the selected checkpoint before training another candidate. The selected model combines the 0.45/0.35/0.12/0.08 reward weights, pressure prior 3, head-of-line correction, graph attention and corrected service logic.

```sh
.venv/bin/python -m backend.scripts.train_mappo --config backend/configs/mappo.json --initialize models/graph_mappo.pt --start-stage 4 --end-stage 6 --episodes-per-stage 40 --duration 900 --workers 4 --head-of-line --output models/graph_mappo_next.pt --log experiments/training_next.jsonl
.venv/bin/python -m backend.scripts.select_checkpoint models/graph_mappo.pt models/graph_mappo_next.pt --seeds 801 802 803 804 805 --output models/graph_mappo_candidate.pt --report experiments/selection_next.json
.venv/bin/python -m backend.scripts.evaluate_mappo --checkpoint models/graph_mappo_candidate.pt --controllers fixed adaptive density queue pressure pressure_head mappo --levels low medium high extreme overload surge incident --seeds 501 502 503 504 505 --duration 900 --workers 4 --output experiments/evaluation_next
```

The existing benchmark is short, uses three seeds per configuration and contains SUMO microscopic collision warnings. Future research should train substantially longer, calibrate demand to saturation capacity, use additional completely unseen networks and seeds, train equal-budget graph/no-graph/DQN comparisons, improve discharge efficiency of protected phases, and validate real-road timing and safety separately. No claim of universal optimality or guaranteed gridlock prevention has been established.

## Live playback follow-up

A subsequent playback problem was traced to an old development backend that had been running for over three hours and had reached a nearly stationary saturated traffic state. The development launcher now reloads the backend on Python source changes. The live server was restarted, the selected MAPPO controller was loaded through the website's WebSocket endpoint, and moving vehicle positions were observed across consecutive ticks at localhost:5173.

## Green-allocation follow-up

In the live Normal scenario, an overloaded J2 had feasible phases capable of serving much larger queues than the initially selected starvation-priority phase. The MAPPO runtime now uses a demand-gated congestion-clearing override (QUEUE_CLEAR) to provide productive green intervals, with pressure-aware overdue service and all original safety interlocks. This is a runtime policy change; model weights are unchanged. In two paired 900-second Normal runs mean queue dropped from 175 to 124, mean wait from 117.86s to 103.22s, and completed trips rose from 406.5 to 438.5. Extreme and surge regression runs on seeds 401/402 reproduced the prior model's metrics. The new controller is active on the development website, with playback at 1× speed. See docs/PERFORMANCE.md for details.
