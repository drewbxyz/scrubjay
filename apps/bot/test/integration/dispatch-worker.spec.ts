import { asc, type SQL, sql } from "drizzle-orm";
import { Clock, Deferred, Effect, Fiber, Layer, Metric, Queue } from "effect";
import { TestClock } from "effect/testing";
import { beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { DatabaseLive } from "../../src/db/Database.js";
import { channelEBirdSubscriptions, deliveries } from "../../src/db/schema.ts";
import { alertsWithStatus } from "../../src/dispatch/AlertMetrics.js";
import { AlertQueueLive } from "../../src/dispatch/AlertQueue.js";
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
import {
  integrationDatabase,
  seedLocation,
  seedObservation,
  seedObservationSeries,
  seedSubscription,
  testConfig,
} from "../support/db.ts";

const NOW = Date.parse("2026-07-07T12:00:00Z");
const MINUTE_MS = 60_000;
const sentAlerts = alertsWithStatus("sent");

type Attempt = { channelId: string; message: AlertMessage };

function blockSends(untilStarted = 1) {
  const occupied = Deferred.makeUnsafe<void>();
  const released = Deferred.makeUnsafe<void>();
  let started = 0;
  return {
    occupied: Deferred.await(occupied),
    release: Deferred.succeed(released, undefined),
    send: () =>
      Effect.gen(function* () {
        if (++started === untilStarted)
          yield* Deferred.succeed(occupied, undefined);
        yield* Deferred.await(released);
      }),
  };
}

function discordFailure(code: number) {
  return {
    _tag: "ErrorResponse",
    data: { code, message: "Fake Discord failure" },
  };
}

describe("Effect dispatch worker", () => {
  const pg = integrationDatabase();

  beforeEach(async () => {
    await seedLocation(pg.db);
  });

  async function seedPending(ageMs = 0) {
    await seedSubscription(pg.db);
    await seedObservation(pg.db, { createdAt: new Date(NOW - ageMs) });
  }

  async function interruptLedger(breakLedger: SQL, restoreLedger: SQL) {
    await pg.db.execute(breakLedger);
    const restore = () => pg.db.execute(restoreLedger);
    onTestFinished(async () => {
      await restore();
    });
    return Effect.promise(restore);
  }

  const subscriptions = Effect.promise(() =>
    pg.db.select().from(channelEBirdSubscriptions),
  );

  const outcomes = Effect.promise(() =>
    pg.db
      .select({
        alertId: deliveries.alertId,
        channelId: deliveries.channelId,
        detail: deliveries.detail,
        status: deliveries.status,
      })
      .from(deliveries)
      .orderBy(asc(deliveries.channelId), asc(deliveries.alertId)),
  );

  const sent = (alertId: string, channelId = "CH1") => ({
    alertId,
    channelId,
    detail: null,
    status: "sent",
  });

  const withPass = <E>(
    send: (attempt: Attempt) => Effect.Effect<void, unknown>,
    exercise: (
      pass: typeof DispatchPass.Service & { attempts: Attempt[] },
    ) => Effect.gen.Return<void, E>,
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
            Layer.provide([AlertQueueLive, HealthStateLive, sender]),
          ),
        ),
        Effect.provide(DatabaseLive.pipe(Layer.provide(testConfig(pg.pool)))),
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
    }) => Effect.gen.Return<void>,
  ) =>
    withPass(send, function* ({ attempts, runOnce }) {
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
        Effect.gen(() =>
          exercise({
            attempts,
            completedPass: Queue.take(successes),
            failedPass: Queue.take(failures),
            passCount: () => started,
            wake,
          }),
        ),
      ).pipe(
        Effect.provide(DispatchWorkerLive.pipe(Layer.provide(observedPass))),
      );
    });

  it("records sent and permanent failures, deactivates unknown channels, and retries a transient channel on recovery", async () => {
    const sentAt = new Date(NOW);
    await seedObservation(pg.db, { createdAt: sentAt, photoCount: 2 });
    await seedObservation(pg.db, { createdAt: sentAt, subId: "S002" });
    const failures = new Map([
      ["gone", 10003],
      ["access", 50001],
      ["permissions", 50013],
      ["retry", 0],
    ]);
    for (const channelId of ["send", ...failures.keys()]) {
      await seedSubscription(pg.db, { channelId });
    }
    await seedSubscription(pg.db, {
      channelId: "gone",
      countyCode: "*",
      stateCode: "US-OR",
    });

    await withPass(
      ({ channelId }) => {
        const code = failures.get(channelId);
        return code === undefined
          ? Effect.void
          : Effect.fail(discordFailure(code));
      },
      function* ({ attempts, runOnce }) {
        expect(yield* runOnce).toBe(NOW + MINUTE_MS);

        expect(attempts.map(({ channelId }) => channelId).sort()).toEqual([
          "access",
          "gone",
          "permissions",
          "retry",
          "send",
        ]);
        const sentAttempt = attempts.find(
          ({ channelId }) => channelId === "send",
        );
        const embed = sentAttempt?.message.embeds?.[0];
        expect(embed?.title).toBe("Vermilion Flycatcher - Santa Clara");
        expect(embed?.fields?.[0]?.value).toContain("👥 2 new report(s)");
        expect(embed?.fields?.[0]?.value).toContain("📷 2 photo(s)");
        const firstPass = yield* outcomes;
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
        expect(
          (yield* subscriptions)
            .filter(({ active }) => !active)
            .map(({ channelId }) => channelId),
        ).toEqual(["gone", "gone"]);

        expect(yield* runOnce).toBe(NOW + MINUTE_MS);
        expect(attempts).toHaveLength(5);
        failures.delete("retry");
        yield* TestClock.adjust("1 minute");
        expect(yield* runOnce).toBeUndefined();
        expect(attempts.map(({ channelId }) => channelId).slice(5)).toEqual([
          "retry",
        ]);
        const retried = yield* outcomes;
        expect(
          retried.filter(({ channelId }) => channelId === "retry"),
        ).toEqual([sent("verfly:S001", "retry"), sent("verfly:S002", "retry")]);
      },
    );
  });

  it("stops sending queued groups after the first Unknown Channel response", async () => {
    await seedPending();
    await seedObservation(pg.db, {
      createdAt: new Date(NOW),
      speciesCode: "second",
    });
    await withPass(
      () => Effect.fail(discordFailure(10003)),
      function* ({ attempts, runOnce }) {
        yield* runOnce;
        yield* runOnce;
        expect(attempts).toHaveLength(1);
        expect(yield* subscriptions).toMatchObject([{ active: false }]);
      },
    );
  });

  it("scans only on wakes and leaves alerts at the send-age cutoff undelivered", async () => {
    await seedSubscription(pg.db);
    await withWorker(
      () => Effect.void,
      function* ({ attempts, completedPass, passCount, wake }) {
        yield* TestClock.adjust("30 minutes");
        expect(passCount()).toBe(0);
        const createdAt = new Date(
          (yield* Clock.currentTimeMillis) - 15 * MINUTE_MS,
        );
        yield* Effect.promise(() => seedObservation(pg.db, { createdAt }));
        yield* wake;
        yield* completedPass;
        yield* TestClock.adjust("30 minutes");
        expect(passCount()).toBe(1);
        yield* wake;
        yield* completedPass;
        expect(attempts).toEqual([]);
        expect(yield* outcomes).toEqual([]);
      },
    );
  });

  it("stays idle when an alert will be too old for its next retry", async () => {
    await seedPending(15 * MINUTE_MS - 1);

    await withWorker(
      () => Effect.fail(discordFailure(0)),
      function* ({ attempts, completedPass, passCount, wake }) {
        yield* wake;
        yield* completedPass;
        expect(attempts).toHaveLength(1);
        yield* TestClock.adjust("30 minutes");
        expect(passCount()).toBe(1);
        yield* wake;
        yield* completedPass;
        expect(attempts).toHaveLength(1);
        expect(yield* outcomes).toEqual([]);
      },
    );
  });

  it("delivers past a full page of transient failures with the same microsecond timestamp", async () => {
    await seedLocation(pg.db, { countyCode: "US-CA-087", id: "HEALTHY" });
    await seedSubscription(pg.db, { channelId: "retry" });
    await seedSubscription(pg.db, {
      channelId: "healthy",
      countyCode: "US-CA-087",
    });
    await seedObservationSeries(pg.db, 5002, {
      createdAt: sql`'2026-07-07 12:00:00.000001'::timestamp`,
      locId: sql`CASE WHEN i <= 5001 THEN 'L001' ELSE 'HEALTHY' END`,
      obsDt: sql`'2026-07-07 12:00:00'::timestamp`,
      speciesCode: sql`'verfly'`,
      subId: sql`lpad(i::text, 5, '0')`,
    });

    await withPass(
      ({ channelId }) =>
        channelId === "retry" ? Effect.fail(discordFailure(0)) : Effect.void,
      function* ({ attempts, runOnce }) {
        expect(yield* runOnce).toBe(NOW + MINUTE_MS);
        expect(attempts.map(({ channelId }) => channelId).sort()).toEqual([
          "healthy",
          "retry",
          "retry",
        ]);
        expect(yield* outcomes).toMatchObject([
          { alertId: "verfly:05002", channelId: "healthy", status: "sent" },
        ]);
      },
    );
  });

  it("retries a failed pending query after the recovery delay without another wake", async () => {
    await seedPending();
    const restore = await interruptLedger(
      sql`ALTER TABLE deliveries RENAME TO test_hidden_deliveries`,
      sql`ALTER TABLE IF EXISTS test_hidden_deliveries RENAME TO deliveries`,
    );
    await withWorker(
      () => Effect.void,
      function* ({ attempts, completedPass, failedPass, passCount, wake }) {
        yield* wake;
        yield* failedPass;
        yield* restore;
        yield* TestClock.adjust(MINUTE_MS - 1);
        expect(passCount()).toBe(1);
        yield* TestClock.adjust(1);
        yield* completedPass;
        expect(attempts).toHaveLength(1);
        expect(yield* outcomes).toMatchObject([{ status: "sent" }]);
      },
    );
  });

  it("leaves a successful transmission pending when its ledger write fails, then retries the send", async () => {
    await seedPending();
    const restore = await interruptLedger(
      sql`ALTER TABLE deliveries ADD CONSTRAINT test_reject_sent CHECK (status <> 'sent')`,
      sql`ALTER TABLE deliveries DROP CONSTRAINT IF EXISTS test_reject_sent`,
    );
    await withWorker(
      () => Effect.void,
      function* ({ attempts, completedPass, wake }) {
        yield* wake;
        yield* completedPass;
        expect(attempts).toHaveLength(1);
        expect(yield* outcomes).toEqual([]);
        yield* wake;
        yield* completedPass;
        expect(attempts).toHaveLength(1);
        expect((yield* Metric.value(sentAlerts)).count).toBe(0);
        yield* restore;
        yield* TestClock.adjust("1 minute");
        yield* completedPass;
        expect(attempts).toHaveLength(2);
        expect((yield* Metric.value(sentAlerts)).count).toBe(1);
        expect(yield* outcomes).toEqual([sent("verfly:S001")]);
      },
    );
  });

  it("records the other channel when one sent outcome is rejected in a shared write", async () => {
    await seedSubscription(pg.db, { channelId: "healthy" });
    await seedSubscription(pg.db, { channelId: "rejected" });
    await seedObservation(pg.db, { createdAt: new Date(NOW) });
    const restore = await interruptLedger(
      sql`ALTER TABLE deliveries ADD CONSTRAINT test_reject_channel CHECK (channel_id <> 'rejected')`,
      sql`ALTER TABLE deliveries DROP CONSTRAINT IF EXISTS test_reject_channel`,
    );
    await withPass(
      () => Effect.void,
      function* ({ attempts, runOnce }) {
        yield* runOnce;
        expect(yield* outcomes).toMatchObject([
          { channelId: "healthy", status: "sent" },
        ]);
        yield* restore;
        yield* TestClock.adjust("1 minute");
        yield* runOnce;
        expect(attempts.map((a) => a.channelId).sort()).toEqual([
          "healthy",
          "rejected",
          "rejected",
        ]);
        expect(yield* outcomes).toHaveLength(2);
      },
    );
  });

  it("rechecks expiry while waiting for a sender slot or an earlier send in the same channel", async () => {
    for (let i = 0; i < 5; i++)
      await seedSubscription(pg.db, { channelId: String(i) });
    const createdAt = new Date(NOW - 15 * MINUTE_MS + 1);
    await seedObservation(pg.db, { createdAt });
    await seedObservation(pg.db, { createdAt, speciesCode: "zz" });
    const gate = blockSends(4);
    await withPass(gate.send, function* ({ attempts, runOnce }) {
      const pass = yield* Effect.forkChild(runOnce);
      yield* gate.occupied;
      yield* TestClock.adjust(1);
      yield* gate.release;
      yield* Fiber.join(pass);
      const channels = attempts.map(({ channelId }) => channelId).sort();
      expect(channels).toHaveLength(4);
      expect(new Set(channels).size).toBe(4);
      expect(yield* outcomes).toEqual(
        channels.map((channel) => sent("verfly:S001", channel)),
      );
    });
  });

  it("serializes a slow pass and coalesces ingest wakes into one follow-up", async () => {
    await seedPending();
    const gate = blockSends();
    await withWorker(
      gate.send,
      function* ({ attempts, completedPass, passCount, wake }) {
        yield* wake;
        yield* gate.occupied;

        // This row arrives after pass one read its snapshot. An ingest
        // wake should make the next pass see it as soon as pass one ends.
        yield* Effect.promise(() =>
          seedObservation(pg.db, { createdAt: new Date(NOW), subId: "DURING" }),
        );
        yield* wake;
        yield* wake;
        yield* TestClock.adjust("1 minute");
        expect(passCount()).toBe(1);
        expect(attempts).toHaveLength(1);
        expect(yield* outcomes).toEqual([]);

        yield* gate.release;
        yield* completedPass;
        yield* completedPass;
        yield* Effect.yieldNow;
        expect(passCount()).toBe(2);
        expect(attempts).toHaveLength(2);
        expect(yield* outcomes).toEqual([
          sent("verfly:DURING"),
          sent("verfly:S001"),
        ]);

        yield* TestClock.adjust("30 minutes");
        expect(passCount()).toBe(2);
        expect(attempts).toHaveLength(2);
      },
    );
  });
});
