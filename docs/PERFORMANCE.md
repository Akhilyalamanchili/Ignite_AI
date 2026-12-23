# FlowSense performance report

## Experiment scope

The selected Graph MAPPO checkpoint is models/graph_mappo.pt (identical to models/graph_mappo_service.pt). Training accumulated 256 episodes and 106,800 simulated seconds (29.67 hours) across seven training variants. The selected checkpoint was fine-tuned on the corrected protected movement controller. Validation scores tied for two head-of-line candidates; the fine-tuned checkpoint won the tie because its training included corrected actual-movement service tracking.

Final evaluation includes 168 corridor regression runs, 36 nine-intersection generalization runs and 36 previously unused-seed stress runs. All controller comparisons within an experiment share the same exogenous seeded demand, routes, vehicle types, pedestrian requests and incident schedule. The 101–103 regression seeds were also used in engineering diagnostics. The 401–403 stress seeds were reserved until the checkpoint was fixed. Each estimate below uses three seeds. The original no-graph comparison uses a smaller training budget and lacks the later head-of-line heuristic; it is an exploratory comparison rather than a controlled graph-only ablation.

## Corridor regression, average vehicle waiting time (seconds)

| Demand | Fixed | Adaptive | Density | Queue | Pressure | Head-of-line pressure | Graph MAPPO | Graphless MAPPO |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| low | 77.14 | 25.39 | 91.35 | 42.74 | 39.33 | 39.24 | 38.06 | 39.47 |
| medium | 104.25 | 64.71 | 139.37 | 87.81 | 90.57 | 80.08 | 81.93 | 90.59 |
| high | 141.28 | 106.17 | 183.42 | 150.71 | 152.89 | 134.65 | 138.20 | 148.67 |
| extreme | 171.20 | 166.86 | 208.37 | 193.26 | 196.25 | 178.53 | 180.77 | 192.89 |
| overload | 186.61 | 186.72 | 210.84 | 204.16 | 204.42 | 194.82 | 194.30 | 205.59 |
| surge | 150.89 | 120.84 | 185.39 | 157.38 | 150.25 | 139.11 | 141.79 | 151.61 |
| incident | 159.46 | 138.85 | 185.90 | 167.41 | 154.92 | 152.33 | 152.52 | 159.75 |

## Severe conditions — regression seeds

| Scenario | Controller | Wait (s) | Occupancy (%) | P95 wait (s) | Throughput (veh/min) | Gridlock proxy (s) | Emergency wait (s) |
|---|---|---:|---:|---:|---:|---:|---:|
| extreme | fixed | 171.20 | 17.28 | 342.00 | 40.58 | 0.00 | 160.91 |
| extreme | adaptive | 166.86 | 17.19 | 339.67 | 38.40 | 20.00 | 157.47 |
| extreme | pressure | 196.25 | 18.79 | 378.33 | 16.71 | 136.00 | 186.73 |
| extreme | pressure_head | 178.53 | 17.90 | 356.67 | 31.56 | 0.00 | 157.19 |
| extreme | mappo | 180.77 | 17.83 | 355.33 | 30.09 | 0.00 | 157.70 |
| overload | fixed | 186.61 | 18.88 | 366.33 | 47.73 | 0.00 | 195.81 |
| overload | adaptive | 186.72 | 18.67 | 368.67 | 42.98 | 11.00 | 192.43 |
| overload | pressure | 204.42 | 19.48 | 387.67 | 21.38 | 23.00 | 206.27 |
| overload | pressure_head | 194.82 | 19.51 | 373.33 | 34.27 | 0.00 | 194.27 |
| overload | mappo | 194.30 | 19.63 | 368.67 | 34.89 | 0.00 | 193.03 |
| incident | fixed | 159.46 | 12.98 | 342.00 | 34.94 | 0.00 | 190.30 |
| incident | adaptive | 138.85 | 12.72 | 298.67 | 44.76 | 0.00 | 158.13 |
| incident | pressure | 154.92 | 13.56 | 329.67 | 35.64 | 0.00 | 149.99 |
| incident | pressure_head | 152.33 | 13.46 | 329.00 | 37.51 | 0.00 | 151.23 |
| incident | mappo | 152.52 | 13.37 | 328.67 | 37.29 | 0.00 | 150.67 |

## Previously unused stress-test seeds 401–403

| Scenario | Controller | Mean wait (s) | Occupancy (%) | Throughput (veh/min) | Gridlock proxy (s) |
|---|---|---:|---:|---:|---:|
| extreme | fixed | 162.49 | 16.07 | 42.76 | 0.00 |
| extreme | adaptive | 152.61 | 15.50 | 46.22 | 0.00 |
| extreme | pressure_head | 173.61 | 16.33 | 33.51 | 0.00 |
| extreme | mappo | 168.94 | 16.67 | 36.93 | 0.00 |
| overload | fixed | 188.13 | 18.92 | 46.80 | 0.00 |
| overload | adaptive | 185.17 | 18.37 | 43.47 | 19.00 |
| overload | pressure_head | 195.06 | 19.61 | 36.13 | 0.00 |
| overload | mappo | 193.77 | 19.65 | 37.87 | 0.00 |
| surge | fixed | 142.25 | 11.90 | 32.89 | 0.00 |
| surge | adaptive | 120.46 | 10.51 | 36.22 | 0.00 |
| surge | pressure_head | 135.99 | 11.80 | 31.11 | 0.00 |
| surge | mappo | 133.15 | 11.68 | 32.75 | 0.00 |

## Nine-intersection generalization

| Demand | Fixed wait (s) | Adaptive wait (s) | Pressure wait (s) | Graph MAPPO wait (s) |
|---|---:|---:|---:|---:|
| high | 57.14 | 37.38 | 62.54 | 58.99 |
| extreme | 82.74 | 77.81 | 89.57 | 87.54 |
| surge | 67.72 | 45.13 | 74.04 | 72.90 |

## Paired percentage changes and 95% confidence intervals

Positive improvement means lower waits/occupancy or increased throughput. Intervals below are paired bootstrap estimates against the fixed-time control. Three seeds provide limited statistical precision.

| Demand | Graph wait improvement (95% CI) | Graph occupancy improvement (95% CI) | Graph throughput improvement (95% CI) |
|---|---:|---:|---:|
| low | 50.7% (40.3, 60.6) | 39.4% (34.0, 48.0) | 26.3% (11.5, 42.2) |
| medium | 21.4% (11.4, 27.4) | 18.2% (13.1, 22.4) | 13.2% (7.1, 25.7) |
| high | 2.2% (-0.8, 3.6) | 3.6% (0.1, 6.3) | -1.4% (-3.5, 2.0) |
| extreme | -5.6% (-10.4, -2.5) | -3.2% (-6.1, 2.4) | -25.8% (-39.9, -13.0) |
| overload | -4.1% (-4.8, -3.7) | -4.0% (-5.0, -2.2) | -26.9% (-35.3, -22.2) |
| surge | 6.0% (-1.1, 10.9) | 6.8% (1.8, 9.4) | 1.9% (-8.5, 14.3) |
| incident | 4.4% (2.5, 5.7) | -3.1% (-4.2, -1.4) | 6.7% (-4.0, 21.9) |

## Findings

- Movement-service correction and shared-lane head-of-line handling reduced extreme-demand average waiting from 194.55 s to 180.77 s (7.1%) relative to the preceding graph checkpoint on regression seeds. The gridlock proxy decreased from 112.0 s to 0.0 s.
- On unused seeds under extreme, Graph MAPPO averaged 168.94 s of waiting versus 152.61 s for the existing adaptive controller. Its mean gridlock proxy was 0.0 s.
- On unused seeds under overload, Graph MAPPO averaged 193.77 s of waiting versus 185.17 s for the existing adaptive controller. Its mean gridlock proxy was 0.0 s.
- On unused seeds under surge, Graph MAPPO averaged 133.15 s of waiting versus 120.46 s for the existing adaptive controller. Its mean gridlock proxy was 0.0 s.
- The head-of-line pressure controller is a strong matched comparator. The performance gap between it and the graph model is small and scenario-dependent, so the experiments do not establish that graph attention alone delivers the benefit. The existing adaptive controller remains the default web comparison. The strict protected learned controller is selectable as an experimental option.
- The gridlock proxy counts seconds of periods with a connector queue extent at least 85% and no completed vehicle trip for at least 30 consecutive seconds. Zero observed seconds in these episodes does not establish absence of gridlock in every possible future scenario. Collision warnings from microscopic traffic behavior are recorded in the raw results. Emergency waits include unreleased vehicles. Recovery times are conditional on recovery observed within the episode; null values are censored.

## Artifacts

- [Combined corridor results CSV](../experiments/evaluation_complete/runs.csv)
- [Combined corridor plots](../experiments/evaluation_complete/performance_corridor.png)
- [Combined statistical summary](../experiments/evaluation_complete/summary.json)
- [Checkpoint and benchmark metadata](../experiments/evaluation_complete/metadata.json)
- [Unused-seed stress CSV](../experiments/evaluation_holdout/runs.csv)
- [Unused-seed stress plots](../experiments/evaluation_holdout/performance_corridor.png)
- [Nine-intersection summary](../experiments/evaluation_grid_service/summary.json)
- [Nine-intersection plots](../experiments/evaluation_grid_service/performance_3.png)
- [Final checkpoint validation](../experiments/selection_service.json)
- [Previous expanded benchmark](../experiments/evaluation_final/summary.json)
- [Reward weighting validation](../experiments/reward_selection.json)

## Live green-allocation follow-up (23 December 2026)

After inspecting the live Normal-demand run, J2 had large connector queues while the starvation selector sometimes prioritized a phase with low discharge pressure despite multiple feasible high-pressure phases. The MAPPO controller now prioritizes productive green time for serviceable queues of at least 12 PCU, retains a productive active green when its pressure remains at least 65% of the best candidate, and uses pressure to choose among overdue movements. Movements overdue by twice the configured starvation threshold receive oldest-service priority. Emergency and pedestrian timing and the receiving-lane masks remain in force. The override is enabled after 30 seconds of demand observation, while occupancy is below 12% and the larger of the 30-second arrival EMA and cumulative arrival rate is at most 5 vehicles/min per external approach. The original learned capacity-aware decisions apply otherwise.

Two paired runs of the exact interactive Normal preset, 900 simulated seconds per run:

| Seed | Original wait (s) | Revised wait (s) | Original completed | Revised completed | Original final queue | Revised final queue | Original final occupancy (%) | Revised final occupancy (%) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 42 | 124.35 | 105.92 | 397 | 431 | 175 | 109 | 11.66 | 9.16 |
| 43 | 111.36 | 100.52 | 416 | 446 | 175 | 139 | 11.44 | 8.82 |
| Mean | 117.86 | 103.22 | 406.5 | 438.5 | 175 | 124 | 11.55 | 8.99 |

Average wait decreased by 12.4%, final queue by 29.1%, and completed trips increased by 7.9% over these two runs. Separate 450-second extreme and surge runs using seeds 401 and 402 produced identical waiting, completed-trip, queue and occupancy results to the pre-change learned policy. SUMO reported lane-following collision warnings in the normal seed 42 experiment; the four graph controller tests passed, including conflict-free protected signals, blocked receiving lanes, emergency handling and congestion clearing.

This is a controller/supervisory policy refinement using the same trained checkpoint. The earlier extensive benchmarks above refer to the earlier controller configuration.

## Spatially imbalanced demand training (23 December 2026)

### Training and selection

The model was extended with seven area-focused demand patterns: one-approach peaks, concentrated junction peaks, destination bottlenecks, directional commute peaks, moving hotspots, freight-heavy mixes and sudden event releases. A local-overload profile raises demand on one approach to 70–110 requested vehicles per minute. Curriculum stages covered corridor, 2×2 and 3×3 networks; the corridor curriculum directly targeted all nine external approaches. The reward adds 30% weight to the worst 10% of lane congestion readings, alongside the existing normalized network reward.

The extension comprised 120 episodes / 72,000 simulated seconds for spatial profiles, 24 / 14,400 seconds for local overload, and 32 / 19,200 seconds for an experimental learned-transition variant: 176 episodes and 105,600 simulated seconds total. Four candidates were compared on 128 paired validation episodes spanning two network layouts, eight area demand profiles, and two seeds. The stage-9 area checkpoint won with score 0.97104, followed by the previous checkpoint at 0.97249, local-overload checkpoint at 0.97340 and learned-transition checkpoint at 0.97850. Lower is better.

### Independent held-out results

The selected area checkpoint and previous checkpoint were compared on 48 matched runs (8 demand patterns × 2 layouts × 3 seeds; 450 seconds each). Positive percentages below mean the area checkpoint did worse for wait and queue, or better for throughput.

| Metric | Area checkpoint vs previous | Paired bootstrap 95% CI |
|---|---:|---:|
| Average vehicle wait | +0.10% | −0.21% to +0.45% |
| Mean road occupancy | −0.14% | −0.53% to +0.20% |
| Hotspot queue | +0.31% | −0.40% to +1.18% |
| Hotspot waiting | +0.44% | −0.09% to +1.05% |
| Throughput | +0.16% | −0.56% to +0.96% |

The confidence intervals include zero. The additional training therefore did not establish a reliable gain on unseen traffic seeds, and `models/graph_mappo.pt` was left unchanged. The area candidate is saved separately as `models/graph_mappo_area_best.pt` for further experiments. The experimental learned-transition variant was worse than the area checkpoint: average wait +1.80% (95% CI +0.77% to +2.88%), hotspot queue +3.44% (+1.16% to +5.64%), hotspot waiting +1.78% (+0.31% to +3.37%), and throughput −2.07% (−3.81% to −0.25%).

Across these synthetic held-out cases, the existing adaptive baseline remained stronger than both MAPPO variants. Relative to the area checkpoint, adaptive control had 18.9% lower mean wait, 11.2% lower mean occupancy, 20.3% lower mean hotspot queue, and 26.5% higher throughput. These comparisons cover this simulator and demand generator; they are not field performance claims. SUMO reported microscopic collision events in these runs. Conflict-free signal masks and transition checks do not prevent every car-following collision warning.

The consolidated 192-run dataset includes adaptive, prior MAPPO, selected area MAPPO and experimental transition MAPPO rows. It is stored in [CSV](../experiments/evaluation_area_complete/runs.csv) and [JSON](../experiments/evaluation_area_complete/runs.json), with [paired summary](../experiments/evaluation_area_complete/summary.json), [corridor plots](../experiments/evaluation_area_complete/performance_corridor.png), [3×3 plots](../experiments/evaluation_area_complete/performance_3.png), [hotspot plots](../experiments/evaluation_area_complete/hotspots_corridor.png) and [run metadata](../experiments/evaluation_area_complete/metadata.json). Validation details are in [selection_area_best.json](../experiments/selection_area_best.json). Model weights remain under the Git-ignored `models/` directory.
