import { asc, sql } from "drizzle-orm";
import { ConfigProvider, Deferred, Effect, Layer, Metric, Queue } from "effect";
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
  DispatchWorker,
  DispatchWorkerLive,
} from "../../src/dispatch/DispatchWorker.js";
import { HealthStateLive } from "../../src/health/HealthState.js";
import type { TestDb } from "../support/db.ts";
import {
  createTestDb,
  seedFilter,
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

  const withWorker = (
    send: (attempt: Attempt) => Effect.Effect<void, unknown>,
    exercise: (worker: {
      attempts: Attempt[];
      wake: Effect.Effect<void>;
      completedPass: Effect.Effect<void>;
      failedOperation: Effect.Effect<"read" | "sweep">;
      readCount: () => number;
    }) => Effect.Effect<void>,
  ) =>
    Effect.runPromise(
      Effect.gen(function* () {
        yield* TestClock.setTime(NOW);
        const passes = yield* Queue.unbounded<void>();
        const failures = yield* Queue.unbounded<"read" | "sweep">();
        const attempts: Attempt[] = [];
        let reads = 0;
        const queue = yield* AlertQueue;
        const worker = DispatchWorkerLive.pipe(
          Layer.provide(HealthStateLive),
          Layer.provide(
            Layer.succeed(AlertQueue, {
              ...queue,
              pendingPage: (since, after) =>
                Effect.sync(() => {
                  reads++;
                }).pipe(
                  Effect.andThen(queue.pendingPage(since, after)),
                  Effect.tapError(() => Queue.offer(failures, "read")),
                ),
              sweepExpired: (before, floor) =>
                queue.sweepExpired(before, floor).pipe(
                  Effect.tap(() => Queue.offer(passes, undefined)),
                  Effect.tapError(() => Queue.offer(failures, "sweep")),
                ),
            }),
          ),
          Layer.provide(
            Layer.succeed(AlertSender, {
              send: (channelId, message) =>
                Effect.suspend(() => {
                  const attempt = { channelId, message };
                  attempts.push(attempt);
                  return send(attempt);
                }),
            }),
          ),
        );
        yield* Effect.gen(function* () {
          const { wake } = yield* DispatchWorker;
          yield* exercise({
            attempts,
            completedPass: Queue.take(passes),
            failedOperation: Queue.take(failures),
            readCount: () => reads,
            wake,
          });
        }).pipe(Effect.provide(worker));
      }).pipe(
        Effect.provideService(Metric.MetricRegistry, new Map()),
        Effect.provide(TestClock.layer()),
        Effect.provide(
          AlertQueueLive.pipe(
            Layer.provide(DatabaseLive),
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

  it("scans only on wakes while idle", async () => {
    await withWorker(
      () => Effect.void,
      ({ completedPass, readCount, wake }) =>
        Effect.gen(function* () {
          yield* TestClock.adjust("30 minutes");
          expect(readCount()).toBe(0);
          yield* wake;
          yield* completedPass;
          yield* TestClock.adjust("30 minutes");
          expect(readCount()).toBe(1);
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
    await withWorker(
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
      ({ attempts, completedPass, wake }) =>
        Effect.gen(function* () {
          yield* wake;
          yield* completedPass;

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

          yield* wake;
          yield* completedPass;
          expect(attempts).toHaveLength(5);
          transient = false;
          yield* TestClock.adjust("1 minute");
          yield* completedPass;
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
    await withWorker(
      () => Effect.fail(discordFailure(10003)),
      ({ attempts, wake, completedPass }) =>
        Effect.gen(function* () {
          yield* wake;
          yield* completedPass;
          yield* wake;
          yield* completedPass;
          expect(attempts).toHaveLength(1);
          expect(
            yield* Effect.promise(() =>
              db.select().from(channelEBirdSubscriptions),
            ),
          ).toMatchObject([{ active: false }]);
        }),
    );
  });

  it("expires eligible alerts at the window boundary with no send, while excluding stale and filtered rows", async () => {
    await seedSubscription(db);
    await seedFilter(db, { commonName: "Filtered bird" });
    await seedObservation(db, { createdAt: new Date(NOW - 15 * MINUTE_MS) });
    await seedObservation(db, {
      createdAt: new Date(NOW - (15 + 7 * 24 * 60) * MINUTE_MS),
      subId: "FLOOR",
    });
    await seedObservation(db, {
      comName: "Filtered bird",
      createdAt: new Date(NOW - 15 * MINUTE_MS),
      speciesCode: "filter",
      subId: "FILTERED",
    });

    await withWorker(
      () => Effect.void,
      ({ attempts, completedPass, wake }) =>
        Effect.gen(function* () {
          yield* wake;
          yield* completedPass;
          yield* wake;
          yield* completedPass;
          expect(attempts).toEqual([]);
          expect(yield* Effect.promise(outcomes)).toEqual([
            {
              alertId: "verfly:S001",
              channelId: "CH1",
              detail: null,
              status: "expired",
            },
          ]);
        }),
    );
  });

  it("sweeps an unresolved alert when it expires before its next send retry", async () => {
    await seedSubscription(db);
    await seedObservation(db, {
      createdAt: new Date(NOW - 15 * MINUTE_MS + 1),
    });

    await withWorker(
      () => Effect.fail(discordFailure(0)),
      ({ attempts, completedPass, readCount, wake }) =>
        Effect.gen(function* () {
          yield* wake;
          yield* completedPass;
          expect(attempts).toHaveLength(1);
          yield* TestClock.adjust(1);
          yield* completedPass;
          expect(attempts).toHaveLength(1);
          expect(yield* Effect.promise(outcomes)).toMatchObject([
            { status: "expired" },
          ]);
          yield* TestClock.adjust("30 minutes");
          expect(readCount()).toBe(2);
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

    await withWorker(
      ({ channelId }) =>
        channelId === "retry" ? Effect.fail(discordFailure(0)) : Effect.void,
      ({ attempts, completedPass, readCount, wake }) =>
        Effect.gen(function* () {
          yield* wake;
          yield* completedPass;
          expect(attempts.map(({ channelId }) => channelId).sort()).toEqual([
            "healthy",
            "retry",
            "retry",
          ]);
          expect(yield* Effect.promise(outcomes)).toMatchObject([
            { alertId: "verfly:05002", channelId: "healthy", status: "sent" },
          ]);
          yield* TestClock.adjust(MINUTE_MS - 1);
          expect(readCount()).toBe(2);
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
        ({ attempts, completedPass, failedOperation, readCount, wake }) =>
          Effect.gen(function* () {
            yield* wake;
            expect(yield* failedOperation).toBe("read");
            yield* Effect.promise(() =>
              db.execute(
                sql`ALTER TABLE test_hidden_deliveries RENAME TO deliveries`,
              ),
            );
            yield* TestClock.adjust(MINUTE_MS - 1);
            expect(readCount()).toBe(1);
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

  it("retries an expired-alert ledger write without another wake", async () => {
    await seedSubscription(db);
    await seedObservation(db, { createdAt: new Date(NOW - 15 * MINUTE_MS) });
    await db.execute(
      sql`ALTER TABLE deliveries ADD CONSTRAINT test_reject_expired CHECK (status <> 'expired')`,
    );
    try {
      await withWorker(
        () => Effect.void,
        ({ attempts, completedPass, failedOperation, readCount, wake }) =>
          Effect.gen(function* () {
            yield* wake;
            expect(yield* failedOperation).toBe("sweep");
            yield* Effect.promise(() =>
              db.execute(
                sql`ALTER TABLE deliveries DROP CONSTRAINT test_reject_expired`,
              ),
            );
            yield* TestClock.adjust("1 minute");
            yield* completedPass;
            expect(attempts).toHaveLength(0);
            expect(yield* Effect.promise(outcomes)).toMatchObject([
              { status: "expired" },
            ]);
            yield* TestClock.adjust("30 minutes");
            expect(readCount()).toBe(2);
          }),
      );
    } finally {
      await db.execute(
        sql`ALTER TABLE deliveries DROP CONSTRAINT IF EXISTS test_reject_expired`,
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
      await withWorker(
        () => Effect.void,
        ({ attempts, completedPass, wake }) =>
          Effect.gen(function* () {
            yield* wake;
            yield* completedPass;
            expect(yield* Effect.promise(outcomes)).toMatchObject([
              { channelId: "healthy", status: "sent" },
            ]);
            yield* Effect.promise(() =>
              db.execute(
                sql`ALTER TABLE deliveries DROP CONSTRAINT test_reject_channel`,
              ),
            );
            yield* TestClock.adjust("1 minute");
            yield* completedPass;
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
    await withWorker(
      () =>
        Effect.gen(function* () {
          if (++started === 4) yield* Deferred.succeed(occupied, undefined);
          yield* Deferred.await(release);
        }),
      ({ attempts, completedPass, wake }) =>
        Effect.gen(function* () {
          yield* wake;
          yield* Deferred.await(occupied);
          yield* TestClock.adjust(1);
          yield* Deferred.succeed(release, undefined);
          yield* completedPass;
          expect(attempts).toHaveLength(4);
          expect(
            (yield* Effect.promise(outcomes)).map((row) => row.status).sort(),
          ).toEqual(["expired", "sent", "sent", "sent", "sent"]);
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
      ({ attempts, completedPass, readCount, wake }) =>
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
          expect(readCount()).toBe(1);
          expect(attempts).toHaveLength(1);
          expect(yield* Effect.promise(outcomes)).toEqual([]);

          yield* Deferred.succeed(releaseSend, undefined);
          yield* completedPass;
          yield* completedPass;
          yield* Effect.yieldNow;
          expect(readCount()).toBe(2);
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
          expect(readCount()).toBe(2);
          expect(attempts).toHaveLength(2);
        }),
    );
  });

  it("sweeps alerts that expire while waiting behind a send in the same channel", async () => {
    await seedSubscription(db);
    const createdAt = new Date(NOW - 15 * MINUTE_MS + 1);
    await seedObservation(db, { createdAt });
    await seedObservation(db, { createdAt, speciesCode: "zz" });
    const firstSend = Deferred.makeUnsafe<void>();
    const releaseSend = Deferred.makeUnsafe<void>();

    await withWorker(
      () =>
        Deferred.succeed(firstSend, undefined).pipe(
          Effect.andThen(Deferred.await(releaseSend)),
        ),
      ({ attempts, completedPass, wake }) =>
        Effect.gen(function* () {
          yield* wake;
          yield* Deferred.await(firstSend);
          yield* TestClock.adjust(1);
          yield* Deferred.succeed(releaseSend, undefined);
          yield* completedPass;
          expect(attempts).toHaveLength(1);
          expect(yield* Effect.promise(outcomes)).toMatchObject([
            { alertId: "verfly:S001", status: "sent" },
            { alertId: "zz:S001", status: "expired" },
          ]);
        }),
    );
  });
});
