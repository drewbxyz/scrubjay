import { asc, sql } from "drizzle-orm";
import {
  ConfigProvider,
  Deferred,
  Effect,
  Fiber,
  Layer,
  Metric,
  Queue,
} from "effect";
import { TestClock } from "effect/testing";
import type { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DatabaseLive } from "../../src/db/Database.js";
import { channelEBirdSubscriptions, deliveries } from "../../src/db/schema.ts";
import { alertOutcomes } from "../../src/dispatch/AlertMetrics.js";
import { AlertQueue, AlertQueueLive } from "../../src/dispatch/AlertQueue.js";
import {
  type AlertMessage,
  AlertSender,
} from "../../src/dispatch/AlertSender.js";
import {
  DispatchPass,
  DispatchPassLive,
  DispatchWorker,
  DispatchWorkerLive,
} from "../../src/dispatch/DispatchWorker.js";
import { HealthStateLive } from "../../src/health/HealthState.js";
import type { TestDb } from "../support/db.ts";
import {
  createTestDb,
  seedLocation,
  seedObservation,
  seedSubscription,
  truncateAll,
} from "../support/db.ts";

const NOW = Date.parse("2026-07-07T12:00:00Z");
const MINUTE_MS = 60_000;
const sentAlerts = Metric.withAttributes(alertOutcomes, { status: "sent" });

type Attempt = { channelId: string; message: AlertMessage };

function discordFailure(code: number) {
  return {
    _tag: "ErrorResponse",
    data: { code, message: "Fake Discord failure" },
  };
}

describe("Effect dispatch worker", () => {
  let db: TestDb;
  let pool: Pool;

  beforeAll(async () => {
    ({ db, pool } = await createTestDb());
  });

  afterAll(async () => {
    await pool?.end();
  });

  beforeEach(async () => {
    await truncateAll(db);
    await seedLocation(db);
  });

  const outcomes = () =>
    db
      .select({
        alertId: deliveries.alertId,
        channelId: deliveries.channelId,
        detail: deliveries.detail,
        status: deliveries.status,
      })
      .from(deliveries)
      .orderBy(asc(deliveries.channelId), asc(deliveries.alertId));

  const withPass = <E>(
    send: (attempt: Attempt) => Effect.Effect<void, unknown>,
    exercise: (
      pass: typeof DispatchPass.Service & { attempts: Attempt[] },
    ) => Effect.Effect<void, E>,
  ) => {
    const attempts: Attempt[] = [];
    const sender = Layer.succeed(AlertSender, {
      send: (channelId, message) =>
        Effect.suspend(() => {
          const attempt = { channelId, message };
          attempts.push(attempt);
          return send(attempt);
        }),
    });
    return Effect.runPromise(
      Effect.gen(function* () {
        yield* TestClock.setTime(NOW);
        const { runOnce } = yield* DispatchPass;
        yield* exercise({ attempts, runOnce });
      }).pipe(
        Effect.provideService(Metric.MetricRegistry, new Map()),
        Effect.provide(TestClock.layer()),
        Effect.provide(
          DispatchPassLive.pipe(
            Layer.provide([HealthStateLive, sender, AlertQueueLive]),
          ),
        ),
        Effect.provide(
          DatabaseLive.pipe(
            Layer.provide(
              ConfigProvider.layer(
                ConfigProvider.fromUnknown({
                  DATABASE_URL: pool.options.connectionString,
                }),
              ),
            ),
          ),
        ),
      ),
    );
  };

  const withWorker = (
    send: (attempt: Attempt) => Effect.Effect<void, unknown>,
    exercise: (worker: {
      attempts: Attempt[];
      wake: Effect.Effect<void>;
      completedPass: Effect.Effect<void>;
      failedPass: Effect.Effect<void>;
      passCount: () => number;
    }) => Effect.Effect<void>,
  ) =>
    withPass(send, ({ attempts, runOnce }) =>
      Effect.gen(function* () {
        const successes = yield* Queue.unbounded<void>();
        const failures = yield* Queue.unbounded<void>();
        let started = 0;
        const observedPass = Layer.succeed(DispatchPass, {
          runOnce: Effect.suspend(() => {
            started++;
            return runOnce;
          }).pipe(
            Effect.tap(() => Queue.offer(successes, undefined)),
            Effect.tapError(() => Queue.offer(failures, undefined)),
          ),
        });
        yield* DispatchWorker.use(({ wake }) =>
          exercise({
            attempts,
            completedPass: Queue.take(successes),
            failedPass: Queue.take(failures),
            passCount: () => started,
            wake,
          }),
        ).pipe(
          Effect.provide(DispatchWorkerLive.pipe(Layer.provide(observedPass))),
        );
      }),
    );

  it("scans only on wakes while idle", async () => {
    await withWorker(
      () => Effect.void,
      ({ completedPass, passCount, wake }) =>
        Effect.gen(function* () {
          yield* TestClock.adjust("30 minutes");
          expect(passCount()).toBe(0);
          yield* wake;
          yield* completedPass;
          yield* TestClock.adjust("30 minutes");
          expect(passCount()).toBe(1);
        }),
    );
  });

  it("records sent and permanent failures, deactivates unknown channels, and retries a transient channel on recovery", async () => {
    const sentAt = new Date(NOW);
    await seedObservation(db, { createdAt: sentAt, photoCount: 2 });
    await seedObservation(db, { createdAt: sentAt, subId: "S002" });
    for (const channelId of [
      "send",
      "gone",
      "access",
      "permissions",
      "retry",
    ]) {
      await seedSubscription(db, { channelId });
    }
    await seedSubscription(db, {
      channelId: "gone",
      countyCode: "*",
      stateCode: "US-OR",
    });

    let transient = true;
    await withPass(
      ({ channelId }) => {
        switch (channelId) {
          case "gone":
            return Effect.fail(discordFailure(10003));
          case "access":
            return Effect.fail(discordFailure(50001));
          case "permissions":
            return Effect.fail(discordFailure(50013));
          case "retry":
            return transient ? Effect.fail(discordFailure(0)) : Effect.void;
          default:
            return Effect.void;
        }
      },
      ({ attempts, runOnce }) =>
        Effect.gen(function* () {
          expect(yield* runOnce).toBe(NOW + MINUTE_MS);

          expect(attempts.map(({ channelId }) => channelId).sort()).toEqual([
            "access",
            "gone",
            "permissions",
            "retry",
            "send",
          ]);
          const sent = attempts.find(({ channelId }) => channelId === "send");
          const embed = sent?.message.embeds?.[0];
          expect(embed?.title).toBe("Vermilion Flycatcher - Santa Clara");
          expect(embed?.fields?.[0]?.value).toContain("👥 2 new report(s)");
          expect(embed?.fields?.[0]?.value).toContain("📷 2 photo(s)");
          const firstPass = yield* Effect.promise(outcomes);
          expect(
            firstPass.map(({ channelId, status, detail }) => [
              channelId,
              status,
              detail,
            ]),
          ).toEqual([
            ["access", "failed", "discord:50001"],
            ["access", "failed", "discord:50001"],
            ["gone", "failed", "discord:10003"],
            ["gone", "failed", "discord:10003"],
            ["permissions", "failed", "discord:50013"],
            ["permissions", "failed", "discord:50013"],
            ["send", "sent", null],
            ["send", "sent", null],
          ]);
          const subscriptions = yield* Effect.promise(() =>
            db.select().from(channelEBirdSubscriptions),
          );
          expect(
            subscriptions
              .filter(({ active }) => !active)
              .map(({ channelId }) => channelId),
          ).toEqual(["gone", "gone"]);

          expect(yield* runOnce).toBe(NOW + MINUTE_MS);
          expect(attempts).toHaveLength(5);
          transient = false;
          yield* TestClock.adjust("1 minute");
          expect(yield* runOnce).toBeUndefined();
          expect(attempts.map(({ channelId }) => channelId).slice(5)).toEqual([
            "retry",
          ]);
          const retried = yield* Effect.promise(outcomes);
          expect(
            retried.filter(({ channelId }) => channelId === "retry"),
          ).toEqual([
            {
              alertId: "verfly:S001",
              channelId: "retry",
              detail: null,
              status: "sent",
            },
            {
              alertId: "verfly:S002",
              channelId: "retry",
              detail: null,
              status: "sent",
            },
          ]);
        }),
    );
  });

  it("stops sending queued groups after the first Unknown Channel response", async () => {
    await seedSubscription(db);
    await seedObservation(db, { createdAt: new Date(NOW) });
    await seedObservation(db, {
      createdAt: new Date(NOW),
      speciesCode: "second",
    });
    await withPass(
      () => Effect.fail(discordFailure(10003)),
      ({ attempts, runOnce }) =>
        Effect.gen(function* () {
          yield* runOnce;
          yield* runOnce;
          expect(attempts).toHaveLength(1);
          expect(
            yield* Effect.promise(() =>
              db.select().from(channelEBirdSubscriptions),
            ),
          ).toMatchObject([{ active: false }]);
        }),
    );
  });

  it("skips an alert exactly at the send-age cutoff without writing a delivery", async () => {
    await seedSubscription(db);
    await seedObservation(db, { createdAt: new Date(NOW - 15 * MINUTE_MS) });
    await withPass(
      () => Effect.void,
      ({ attempts, runOnce }) =>
        Effect.gen(function* () {
          yield* runOnce;
          yield* runOnce;
          expect(attempts).toEqual([]);
          expect(yield* Effect.promise(outcomes)).toEqual([]);
        }),
    );
  });

  it("stays idle when an alert will be too old for its next retry", async () => {
    await seedSubscription(db);
    await seedObservation(db, {
      createdAt: new Date(NOW - 15 * MINUTE_MS + 1),
    });

    await withWorker(
      () => Effect.fail(discordFailure(0)),
      ({ attempts, completedPass, passCount, wake }) =>
        Effect.gen(function* () {
          yield* wake;
          yield* completedPass;
          expect(attempts).toHaveLength(1);
          yield* TestClock.adjust("30 minutes");
          expect(passCount()).toBe(1);
          yield* wake;
          yield* completedPass;
          expect(attempts).toHaveLength(1);
          expect(yield* Effect.promise(outcomes)).toEqual([]);
        }),
    );
  });

  it("delivers past a full page of transient failures with the same microsecond timestamp", async () => {
    await seedLocation(db, { countyCode: "US-CA-087", id: "HEALTHY" });
    await seedSubscription(db, { channelId: "retry" });
    await seedSubscription(db, {
      channelId: "healthy",
      countyCode: "US-CA-087",
    });
    await db.execute(sql`
      INSERT INTO observations (
        species_code, sub_id, common_name, scientific_name, location_id,
        observation_date, created_at, has_comments, how_many, observation_reviewed,
        observation_valid, presence_noted
      )
      SELECT 'verfly', lpad(n::text, 5, '0'), 'Vermilion Flycatcher',
        'Pyrocephalus rubinus', CASE WHEN n <= 5001 THEN 'L001' ELSE 'HEALTHY' END,
        '2026-07-07 12:00:00', '2026-07-07 12:00:00.000001',
        false, 1, false, false, false
      FROM generate_series(1, 5002) n
    `);

    await withPass(
      ({ channelId }) =>
        channelId === "retry" ? Effect.fail(discordFailure(0)) : Effect.void,
      ({ attempts, runOnce }) =>
        Effect.gen(function* () {
          expect(yield* runOnce).toBe(NOW + MINUTE_MS);
          expect(attempts.map(({ channelId }) => channelId).sort()).toEqual([
            "healthy",
            "retry",
            "retry",
          ]);
          expect(yield* Effect.promise(outcomes)).toMatchObject([
            { alertId: "verfly:05002", channelId: "healthy", status: "sent" },
          ]);
        }),
    );
  });

  it("retries a failed pending query after the recovery delay without another wake", async () => {
    await seedSubscription(db);
    await seedObservation(db, { createdAt: new Date(NOW) });
    await db.execute(
      sql`ALTER TABLE deliveries RENAME TO test_hidden_deliveries`,
    );
    try {
      await withWorker(
        () => Effect.void,
        ({ attempts, completedPass, failedPass, passCount, wake }) =>
          Effect.gen(function* () {
            yield* wake;
            yield* failedPass;
            yield* Effect.promise(() =>
              db.execute(
                sql`ALTER TABLE test_hidden_deliveries RENAME TO deliveries`,
              ),
            );
            yield* TestClock.adjust(MINUTE_MS - 1);
            expect(passCount()).toBe(1);
            yield* TestClock.adjust(1);
            yield* completedPass;
            expect(attempts).toHaveLength(1);
            expect(yield* Effect.promise(outcomes)).toMatchObject([
              { status: "sent" },
            ]);
          }),
      );
    } finally {
      await db.execute(
        sql`ALTER TABLE IF EXISTS test_hidden_deliveries RENAME TO deliveries`,
      );
    }
  });

  it("leaves a successful transmission pending when its ledger write fails, then retries the send", async () => {
    await seedSubscription(db);
    await seedObservation(db, { createdAt: new Date(NOW) });
    await db.execute(
      sql`ALTER TABLE deliveries ADD CONSTRAINT test_reject_sent CHECK (status <> 'sent')`,
    );
    try {
      await withWorker(
        () => Effect.void,
        ({ attempts, completedPass, wake }) =>
          Effect.gen(function* () {
            yield* wake;
            yield* completedPass;
            expect(attempts).toHaveLength(1);
            expect(yield* Effect.promise(outcomes)).toEqual([]);
            yield* wake;
            yield* completedPass;
            expect(attempts).toHaveLength(1);
            expect((yield* Metric.value(sentAlerts)).count).toBe(0);
            yield* Effect.promise(() =>
              db.execute(
                sql`ALTER TABLE deliveries DROP CONSTRAINT test_reject_sent`,
              ),
            );
            yield* TestClock.adjust("1 minute");
            yield* completedPass;
            expect(attempts).toHaveLength(2);
            expect((yield* Metric.value(sentAlerts)).count).toBe(1);
            expect(yield* Effect.promise(outcomes)).toEqual([
              {
                alertId: "verfly:S001",
                channelId: "CH1",
                detail: null,
                status: "sent",
              },
            ]);
          }),
      );
    } finally {
      await db.execute(
        sql`ALTER TABLE deliveries DROP CONSTRAINT IF EXISTS test_reject_sent`,
      );
    }
  });

  it("records the other channel when one sent outcome is rejected in a shared write", async () => {
    await seedSubscription(db, { channelId: "healthy" });
    await seedSubscription(db, { channelId: "rejected" });
    await seedObservation(db, { createdAt: new Date(NOW) });
    await db.execute(
      sql`ALTER TABLE deliveries ADD CONSTRAINT test_reject_channel CHECK (channel_id <> 'rejected')`,
    );
    try {
      await withPass(
        () => Effect.void,
        ({ attempts, runOnce }) =>
          Effect.gen(function* () {
            yield* runOnce;
            expect(yield* Effect.promise(outcomes)).toMatchObject([
              { channelId: "healthy", status: "sent" },
            ]);
            yield* Effect.promise(() =>
              db.execute(
                sql`ALTER TABLE deliveries DROP CONSTRAINT test_reject_channel`,
              ),
            );
            yield* TestClock.adjust("1 minute");
            yield* runOnce;
            expect(attempts.map((a) => a.channelId).sort()).toEqual([
              "healthy",
              "rejected",
              "rejected",
            ]);
            expect(yield* Effect.promise(outcomes)).toHaveLength(2);
          }),
      );
    } finally {
      await db.execute(
        sql`ALTER TABLE deliveries DROP CONSTRAINT IF EXISTS test_reject_channel`,
      );
    }
  });

  it("rechecks expiry after waiting for one of four sender slots", async () => {
    for (let i = 0; i < 5; i++)
      await seedSubscription(db, { channelId: String(i) });
    await seedObservation(db, {
      createdAt: new Date(NOW - 15 * MINUTE_MS + 1),
    });
    const release = Deferred.makeUnsafe<void>();
    const occupied = Deferred.makeUnsafe<void>();
    let started = 0;
    await withPass(
      () =>
        Effect.gen(function* () {
          if (++started === 4) yield* Deferred.succeed(occupied, undefined);
          yield* Deferred.await(release);
        }),
      ({ attempts, runOnce }) =>
        Effect.gen(function* () {
          const pass = yield* Effect.forkChild(runOnce);
          yield* Deferred.await(occupied);
          yield* TestClock.adjust(1);
          yield* Deferred.succeed(release, undefined);
          yield* Fiber.join(pass);
          expect(attempts).toHaveLength(4);
          expect(
            (yield* Effect.promise(outcomes)).map((row) => row.status).sort(),
          ).toEqual(["sent", "sent", "sent", "sent"]);
        }),
    );
  });

  it("serializes a slow pass and coalesces ingest wakes into one follow-up", async () => {
    await seedSubscription(db);
    await seedObservation(db, { createdAt: new Date(NOW) });
    const firstSend = Deferred.makeUnsafe<void>();
    const releaseSend = Deferred.makeUnsafe<void>();
    let sends = 0;

    await withWorker(
      () =>
        ++sends === 1
          ? Deferred.succeed(firstSend, undefined).pipe(
              Effect.andThen(Deferred.await(releaseSend)),
            )
          : Effect.void,
      ({ attempts, completedPass, passCount, wake }) =>
        Effect.gen(function* () {
          yield* wake;
          yield* Deferred.await(firstSend);

          // This row arrives after pass one read its snapshot. An ingest
          // wake should make the next pass see it as soon as pass one ends.
          yield* Effect.promise(() =>
            seedObservation(db, { createdAt: new Date(NOW), subId: "DURING" }),
          );
          yield* wake;
          yield* wake;
          yield* TestClock.adjust("1 minute");
          expect(passCount()).toBe(1);
          expect(attempts).toHaveLength(1);
          expect(yield* Effect.promise(outcomes)).toEqual([]);

          yield* Deferred.succeed(releaseSend, undefined);
          yield* completedPass;
          yield* completedPass;
          yield* Effect.yieldNow;
          expect(passCount()).toBe(2);
          expect(attempts).toHaveLength(2);
          expect(yield* Effect.promise(outcomes)).toEqual([
            {
              alertId: "verfly:DURING",
              channelId: "CH1",
              detail: null,
              status: "sent",
            },
            {
              alertId: "verfly:S001",
              channelId: "CH1",
              detail: null,
              status: "sent",
            },
          ]);

          yield* TestClock.adjust("30 minutes");
          expect(passCount()).toBe(2);
          expect(attempts).toHaveLength(2);
        }),
    );
  });

  it("skips alerts that expire while waiting behind a send in the same channel", async () => {
    await seedSubscription(db);
    const createdAt = new Date(NOW - 15 * MINUTE_MS + 1);
    await seedObservation(db, { createdAt });
    await seedObservation(db, { createdAt, speciesCode: "zz" });
    const firstSend = Deferred.makeUnsafe<void>();
    const releaseSend = Deferred.makeUnsafe<void>();

    await withPass(
      () =>
        Deferred.succeed(firstSend, undefined).pipe(
          Effect.andThen(Deferred.await(releaseSend)),
        ),
      ({ attempts, runOnce }) =>
        Effect.gen(function* () {
          const pass = yield* Effect.forkChild(runOnce);
          yield* Deferred.await(firstSend);
          yield* TestClock.adjust(1);
          yield* Deferred.succeed(releaseSend, undefined);
          yield* Fiber.join(pass);
          expect(attempts).toHaveLength(1);
          expect(yield* Effect.promise(outcomes)).toMatchObject([
            { alertId: "verfly:S001", status: "sent" },
          ]);
        }),
    );
  });
});
