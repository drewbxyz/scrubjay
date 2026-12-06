# Dispatch benchmark

PostgreSQL 17.12, Node 26.12.1, 150,000 synthetic observations, and 734,700 historical deliveries. The driver invoked the complete dispatch pass and its telemetry wrapper with a controlled clock, a local fake Discord sender, and real ledger writes. It compared main (`e495a0a`), the previous PR worker (`6b181cb`), and the worker without the sweep (`f83995a`), each with its corresponding schema.

Each workload used two rounds on fresh database clones, reversing implementation order in the second round. Cells are medians of 20 warm passes per workload and implementation, excluding the first pass of each clone. The timed section includes pending reads, alert planning, sends, and ledger writes. It excludes fixture insertion and outcome assertions. Live Discord latency and rate limits are outside this benchmark. A **simulated wake, zero pending alerts** means the driver called dispatch on an empty queue. Production dispatch waits for a successful regional poll or a retry deadline.

| Workload (test-clock interval) | Main | Previous PR with checkpoint | Current PR without sweep | Main / current |
| --- | ---: | ---: | ---: | ---: |
| Simulated wake, zero pending alerts (1 min) | 1,268.04 ms | 7.14 ms | 2.81 ms | 450.56× |
| 5 sends (1 min) | 1,274.61 ms | 7.13 ms | 3.89 ms | 327.50× |
| Simulated wake, zero pending alerts (15 min between bursts) | 176.73 ms | 5.52 ms | 1.56 ms | 113.29× |
| 560 sends (15 min) | 284.98 ms | 73.83 ms | 62.50 ms | 4.56× |
| 100 stale alert/channel pairs (15 min) | 1,250.98 ms | 10.89 ms | 1.51 ms | 831.18× |

Every active burst produced 560 sends and 560 committed sent records. For 100 stale pairs, all three workers sent zero messages. Main and the previous PR recorded 100 expired outcomes per active pass. The current worker wrote zero delivery rows for those pairs.

The current burst median was 15.3% lower than the previous PR. The two round medians were 75.9 and 72.1 ms for the previous worker and 62.5 and 62.2 ms for the current worker. The current burst used a median of 112 ledger calls. The two first burst passes, including connection setup, took 458.9 and 314.0 ms on main, 274.1 and 296.3 ms on the previous PR, 106.1 and 101.9 ms on the current PR.

## Retention index trial

The candidate was a B-tree on `deliveries(sent_at)`. Each variant ran the 560-send benchmark on four fresh clones, reversing execution order on alternate pairs. The burst figures are medians of 40 active passes per variant, excluding the first pass of each clone. The cleanup figures are medians of ten warm executions of the retention DELETE in rolled-back transactions. The sparse cleanup case aged the oldest 2,000 delivery IDs past 30 days.

| Historical timestamps | Index | Full burst | Time recording deliveries | Cleanup, zero eligible | Cleanup, 2,000 eligible | Index size before bursts |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Original shared timestamp | None | 64.7 ms | 46.4 ms | 83.72 ms | 86.95 ms | — |
| Original shared timestamp | B-tree | 62.1 ms | 45.5 ms | 0.50 ms | 4.52 ms | 4.9 MiB |
| Distinct over 29 days | None | 88.6 ms | 57.9 ms | 97.14 ms | 91.74 ms | — |
| Distinct over 29 days | B-tree | 92.5 ms | 64.5 ms | 0.44 ms | 48.72 ms | 15.8 MiB |

For the spread fixture, the same 734,700 ledger rows had `sent_at` values 3.4 seconds apart in delivery ID order. Both arms were cloned from the same vacuumed database. Three of four paired burst medians increased with the index. Per-run medians ranged from 80–96 ms without the index and 66–113 ms with it. On this workload the nightly cleanup saved roughly 43–97 ms, while the pooled burst median increased about 4 ms.
