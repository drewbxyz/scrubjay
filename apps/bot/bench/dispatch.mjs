// Run against a disposable migrated database populated by dispatch-seed.sql.
import assert from "node:assert/strict";
import { ConfigProvider, Effect, Layer } from "effect";
import { TestClock } from "effect/testing";
import { Pool } from "pg";
import { DatabaseLive } from "../dist/db/Database.js";
import { AlertQueue, AlertQueueLive } from "../dist/dispatch/AlertQueue.js";
import { AlertSender } from "../dist/dispatch/AlertSender.js";
import { dispatch } from "../dist/dispatch/DispatchWorker.js";
import { HealthStateLive } from "../dist/health/HealthState.js";
import { withJobTelemetry } from "../dist/JobTelemetry.js";

const connectionString = process.env.DISPATCH_BENCH_DATABASE_URL;
assert.ok(connectionString);
const pool = new Pool({ connectionString });
const start = Date.parse("2026-07-07T12:00:00Z");
const scenario = process.argv[2] ?? "light";
assert.ok(["light", "burst", "expiry"].includes(scenario));
const interval = scenario === "light" ? 60000 : 15 * 60000;
const count = { burst: 112, expiry: 20, light: 1 }[scenario];
const backdate = scenario === "expiry" ? 20 * 60000 : 0;
// Measure wall time with at least one call in flight. Concurrent calls of the
// same kind count once. Sender and ledger intervals can overlap each other.
function profiler() {
  let calls = 0,
    active = 0,
    elapsed = 0,
    first = 0;
  return {
    sample: () => {
      assert.equal(active, 0);
      const result = { calls, ms: elapsed };
      calls = elapsed = 0;
      return result;
    },
    time: (effect) =>
      Effect.suspend(() => {
        calls++;
        if (active++ === 0) first = performance.now();
        return effect.pipe(
          Effect.ensuring(
            Effect.sync(() => {
              if (--active === 0) elapsed += performance.now() - first;
            }),
          ),
        );
      }),
  };
}
const sender = profiler();
const ledger = profiler();
const read = profiler();
const sendDelayMs = Number(process.env.DISPATCH_BENCH_SEND_MS ?? 0);
assert.ok(Number.isFinite(sendDelayMs) && sendDelayMs >= 0);
const samples = [];
let sends = 0;
try {
  await Effect.runPromise(
    Effect.gen(function* () {
      const queue = yield* AlertQueue;
      let sweepMs = 0;
      const timedQueue = {
        ...queue,
        pendingPage: (...args) => read.time(queue.pendingPage(...args)),
        record: (...args) => ledger.time(queue.record(...args)),
        sweepExpired: (...args) =>
          Effect.suspend(() => {
            const began = performance.now();
            return queue.sweepExpired(...args).pipe(
              Effect.tap(() =>
                Effect.sync(() => {
                  sweepMs = performance.now() - began;
                }),
              ),
            );
          }),
      };
      const retries = new Map();
      for (let i = 0; i < 21; i++) {
        // Alternate idle passes and new observations for five channels.
        const active = i % 2 === 0;
        yield* TestClock.setTime(start + i * interval);
        const subId = `bench${i}`;
        let expected = 0;
        if (active) {
          yield* Effect.promise(() =>
            pool.query(
              `insert into observations
          (species_code,sub_id,location_id,common_name,scientific_name,created_at,observation_date,how_many,observation_valid,observation_reviewed,presence_noted,has_comments)
          select 'bench'||g,$1||'-'||g,'L7','bench','bench',$2,$2,1,true,false,false,false
          from generate_series(1,$3::int) g`,
              [
                subId,
                new Date(start + i * interval - backdate).toISOString(),
                count,
              ],
            ),
          );
          expected = 5 * count;
        }
        const oldSends = sends;
        const began = performance.now();
        yield* dispatch(retries).pipe(
          withJobTelemetry("dispatch"),
          Effect.provideService(AlertQueue, timedQueue),
        );
        samples.push({
          active,
          i,
          ledger: ledger.sample(),
          passMs: performance.now() - began,
          pending: read.sample(),
          sender: sender.sample(),
          sweepMs,
        });
        assert.equal(sends - oldSends, backdate ? 0 : expected);
        if (active) {
          const { rows } = yield* Effect.promise(() =>
            pool.query(
              "select count(*)::int as count from deliveries where alert_id like $1 and status = $2",
              [`%:${subId}-%`, backdate ? "expired" : "sent"],
            ),
          );
          assert.equal(rows[0].count, expected);
        }
      }
    }).pipe(
      Effect.provide(
        Layer.succeed(AlertSender, {
          send: () =>
            sender.time(
              Effect.suspend(() => {
                sends++;
                return sendDelayMs
                  ? Effect.promise(
                      () =>
                        new Promise((resolve) =>
                          setTimeout(resolve, sendDelayMs),
                        ),
                    )
                  : Effect.void;
              }),
            ),
        }),
      ),
      Effect.provide(HealthStateLive),
      Effect.provide(TestClock.layer()),
      Effect.provide(
        AlertQueueLive.pipe(
          Layer.provide(DatabaseLive),
          Layer.provide(
            ConfigProvider.layer(
              ConfigProvider.fromUnknown({ DATABASE_URL: connectionString }),
            ),
          ),
        ),
      ),
    ),
  );
  console.log(JSON.stringify(samples));
} finally {
  await pool.end();
}
