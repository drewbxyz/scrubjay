# Dispatch benchmark

The fixture models two states, 60 counties, 2,000 locations, 120 channels, 121 active subscriptions, 150,000 observations over roughly 14 days, and 734,700 existing deliveries. It includes county and statewide subscriptions with overlapping coverage. The scale is synthetic. Production cardinalities and traffic distributions were unavailable.

The driver calls the same dispatch pass and telemetry wrapper as the worker, with a controlled application clock, PostgreSQL 17.12 and Node 26.12.1. It times pending reads, grouping, a local fake sender, real ledger writes, expiry and metrics. It verifies the number of sends and committed delivery outcomes after each active pass. Fixture inserts and verification queries are outside the timer. Both revisions use the same alert formatter.

## Results

The benchmark advances a test clock and calls dispatch directly. In production, a successful regional ingest poll wakes dispatch (every 15 minutes by default), or a retry deadline wakes it after a failure.

Each workload started with a fresh database clone. Pass zero includes database connection setup and the first full sweep. The table uses the next 20 passes, alternating zero-pending and active passes, with 10 samples for each median. The baseline varied substantially across passes. For example, individual simulated wakes with zero pending alerts in the one-minute scenario took 183–2,071 ms before the change and 4–13 ms after it. The CSV contains all samples, including pass zero.

| Test-clock interval and workload | Original sweep | Incremental sweep | Original full pass | Incremental full pass | Full pass speedup |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 minute (simulated wake, zero pending alerts) | 1,360.5 ms | 3.8 ms | 1,364.2 ms | 7.2 ms | 190× |
| 1 minute, 5 sends | 1,328.2 ms | 2.2 ms | 1,335.7 ms | 7.6 ms | 175× |
| 15 minutes between bursts (simulated wake, zero pending alerts) | 217.4 ms | 4.2 ms | 220.2 ms | 5.7 ms | 39× |
| 15 minutes, 560 sends | 202.5 ms | 4.3 ms | 329.2 ms | 157.9 ms | 2.1× |
| 15 minutes, 100 expired alerts | 1,280.4 ms | 6.3 ms | 1,286.7 ms | 10.5 ms | 123× |

The first five-send pass took 445 ms in both versions. The first burst pass took 530 ms before and 728 ms after, one sample each. A missing or fully invalidated checkpoint still requires the historical scan.

## Profiling the 560-send burst

Each active pass sends 112 different embeds to each of five channels. All five variants used the same instrumented driver and separate fresh database clones, run sequentially. Times are wall-clock medians across ten active passes after the first pass. Each stage timer counts overlapping calls of its own kind once. Different stages can overlap, so their times need not add to the full pass. The driver verifies all 560 sends and all 560 committed delivery rows.

| Worker and sender | Ledger calls | Sender | Ledger | Pending read | Expiry sweep | Full pass |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Original seven-day sweep | 560 | 0.34 ms | 97.0 ms | 7.6 ms | 158.6 ms | 267.3 ms |
| Incremental sweep | 560 | 0.25 ms | 87.2 ms | 5.1 ms | 3.4 ms | 98.4 ms |
| Incremental sweep and batched ledger | 112 | 0.22 ms | 46.6 ms | 5.9 ms | 3.4 ms | 71.5 ms |
| Incremental sweep, 5 ms sender delay | 560 | 1353.95 ms | 678.7 ms | 8.9 ms | 16.6 ms | 1913.8 ms |
| Batched ledger, 5 ms sender delay | 379.5 | 804.03 ms | 363.3 ms | 8.0 ms | 9.5 ms | 826.8 ms |

Sharing successful writes across channels reduced the full pass by 27% against the incremental sweep alone. Against the original seven-day sweep, the measured speedup was 3.74×. A 100× pass on this run would have taken 2.67 ms. Each channel still waits for its delivery write or error handling before starting its next message. The worker allows up to eight channels to make progress and up to four simultaneous Discord sends.

Set `DISPATCH_BENCH_SEND_MS=5` to reproduce the delayed-sender runs. This injects five milliseconds per message using a real timer. Live Discord latency and rate limits are outside this benchmark. [Raw per-pass stage timings](burst-profile.csv).

## Query plans

On the fully delivered seed, the seven-day SELECT used a parallel hash anti join with eight batches. PostgreSQL scanned all 734,700 delivery rows and wrote 4,960 temporary blocks to return zero rows in 477 ms. When the checkpoint narrowed the interval to 15 minutes, the creation-time index returned 113 observations. The join made 555 index-only probes into the delivery ledger, with zero heap fetches and no temporary I/O, in 9.2 ms. A one-minute interval took eight observation reads and 40 ledger probes. These are standalone EXPLAIN timings. The table measures the application, including database round trips.

## Retention index trial

The candidate was a B-tree on `deliveries(sent_at)`. Each variant ran the 560-send benchmark on four fresh clones, reversing execution order on alternate pairs. The burst figures are medians of 40 active passes per variant, excluding the first pass of each clone. The cleanup figures are medians of ten warm executions of the retention DELETE in rolled-back transactions. The sparse cleanup case aged the oldest 2,000 delivery IDs past 30 days.

| Historical timestamps | Index | Full burst | Time recording deliveries | Cleanup, zero eligible | Cleanup, 2,000 eligible | Index size before bursts |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Original shared timestamp | None | 64.7 ms | 46.4 ms | 83.72 ms | 86.95 ms | — |
| Original shared timestamp | B-tree | 62.1 ms | 45.5 ms | 0.50 ms | 4.52 ms | 4.9 MiB |
| Distinct over 29 days | None | 88.6 ms | 57.9 ms | 97.14 ms | 91.74 ms | — |
| Distinct over 29 days | B-tree | 92.5 ms | 64.5 ms | 0.44 ms | 48.72 ms | 15.8 MiB |

For the spread fixture, the same 734,700 ledger rows had `sent_at` values 3.4 seconds apart in delivery ID order. Both arms were cloned from the same vacuumed database. Three of four paired burst medians increased with the index. Per-run medians ranged from 80–96 ms without the index and 66–113 ms with it. On this workload the nightly cleanup saved roughly 43–97 ms, while the pooled burst median increased about 4 ms. [Raw burst timings](retention-index-burst.csv).

## Reproduce

From the repository root, point `DISPATCH_BENCH_DATABASE_URL` at an empty disposable PostgreSQL 17 database. Run each scenario on its own clone of the migrated, seeded database. The driver intentionally uses deterministic IDs and checks the committed results.

```sh
pnpm build
DATABASE_URL="$DISPATCH_BENCH_DATABASE_URL" pnpm --filter bot db:migrate
psql "$DISPATCH_BENCH_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f apps/bot/bench/dispatch-seed.sql
```

With the URL set to a fresh clone, run one of `light`, `burst`, or `expiry`. The last line contains the timing samples as JSON.

```sh
node apps/bot/bench/dispatch.mjs burst
```

To compare queue implementations, build the same benchmark checkout with the original AlertQueue source in a separate worktree. Use the same driver, formatter, schema, fixture, and Node version for both builds.

```sh
psql "$DISPATCH_BENCH_DATABASE_URL" -X -v "lower='2026-06-30 11:45'" -v 'comparison=>' -f apps/bot/bench/expiry-plan.sql
psql "$DISPATCH_BENCH_DATABASE_URL" -X -v "lower='2026-07-07 11:30'" -v 'comparison=>=' -f apps/bot/bench/expiry-plan.sql
```
