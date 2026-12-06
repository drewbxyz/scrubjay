# Dispatch benchmark

Historical profiling used PostgreSQL 17.12 and Node 26.12.1 with 150,000 observations, 734,700 existing deliveries, and a local fake Discord sender. The benchmark advanced a test clock and called dispatch directly. A **simulated wake, zero pending alerts** represented an empty pass. In production, dispatch waits for a successful regional poll (scheduled every 15 minutes by default) or a retry deadline.

In the 560-send burst, batching reduced median ledger calls from 560 to 112 and time with a write in flight from 87.2 ms to 46.6 ms. Each figure is a median over ten warm active passes. The measured worker also performed an expiry sweep. These measurements describe the ledger optimization; a full-pass timing for the current worker is unavailable.

## Retention index trial

The candidate was a B-tree on `deliveries(sent_at)`. Each variant ran the 560-send benchmark on four fresh clones, reversing execution order on alternate pairs. The burst figures are medians of 40 active passes per variant, excluding the first pass of each clone. The cleanup figures are medians of ten warm executions of the retention DELETE in rolled-back transactions. The sparse cleanup case aged the oldest 2,000 delivery IDs past 30 days.

| Historical timestamps | Index | Full burst | Time recording deliveries | Cleanup, zero eligible | Cleanup, 2,000 eligible | Index size before bursts |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Original shared timestamp | None | 64.7 ms | 46.4 ms | 83.72 ms | 86.95 ms | — |
| Original shared timestamp | B-tree | 62.1 ms | 45.5 ms | 0.50 ms | 4.52 ms | 4.9 MiB |
| Distinct over 29 days | None | 88.6 ms | 57.9 ms | 97.14 ms | 91.74 ms | — |
| Distinct over 29 days | B-tree | 92.5 ms | 64.5 ms | 0.44 ms | 48.72 ms | 15.8 MiB |

For the spread fixture, the same 734,700 ledger rows had `sent_at` values 3.4 seconds apart in delivery ID order. Both arms were cloned from the same vacuumed database. Three of four paired burst medians increased with the index. Per-run medians ranged from 80–96 ms without the index and 66–113 ms with it. On this workload the nightly cleanup saved roughly 43–97 ms, while the pooled burst median increased about 4 ms.
