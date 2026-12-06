import { sql } from "drizzle-orm";
import { ConfigProvider, Effect, Layer } from "effect";
import type { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DatabaseLive } from "../../src/db/Database.js";
import {
  AlertQueueLive,
  AlertQueue as EffectAlertQueue,
} from "../../src/dispatch/AlertQueue.js";
import type { TestDb } from "../support/db.ts";
import {
  createTestDb,
  seedDelivery,
  seedFilter,
  seedLocation,
  seedObservation,
  seedSubscription,
  truncateAll,
} from "../support/db.ts";

describe("Effect alert queue", () => {
  let db: TestDb;
  let pool: Pool;

  const runQueue = <A, E>(
    run: (queue: typeof EffectAlertQueue.Service) => Effect.Effect<A, E>,
  ) => {
    const config = ConfigProvider.layer(
      ConfigProvider.fromUnknown({
        DATABASE_URL: pool.options.connectionString,
      }),
    );
    return Effect.runPromise(
      Effect.gen(function* () {
        const queue = yield* EffectAlertQueue;
        return yield* run(queue);
      }).pipe(
        Effect.provide(
          AlertQueueLive.pipe(
            Layer.provide(DatabaseLive),
            Layer.provide(config),
          ),
        ),
      ),
    );
  };

  const readEffectQueue = (since?: Date) =>
    runQueue((queue) => queue.pendingEBirdAlerts(since));

  beforeAll(async () => {
    ({ db, pool } = await createTestDb());
  });

  afterAll(async () => {
    await pool.end();
  });

  beforeEach(async () => {
    await truncateAll(db);
  });

  it("selects eligible alerts in stable order with confirmation and delivery metadata", async () => {
    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;
    const since = new Date(now - 60_000);
    const createdAt = new Date(since.getTime() + 1);
    const obsDt = new Date(now - day);
    await seedLocation(db, { isPrivate: true });
    await seedLocation(db, { countyCode: "US-CA-999", id: "L002" });
    await seedSubscription(db);
    await seedSubscription(db, { channelId: "CH2", countyCode: "*" });
    await seedSubscription(db, { active: false, channelId: "CH3" });
    await seedSubscription(db, {
      channelId: "CH4",
      countyCode: "*",
      stateCode: "US-OR",
    });
    await seedFilter(db, { channelId: "CH2", commonName: "Other bird" });

    // Seed the tie in reverse order, with two species sharing the checklist.
    await seedObservation(db, {
      comName: "Other bird",
      createdAt,
      obsDt,
      speciesCode: "z-other",
    });
    await seedObservation(db, { createdAt, obsDt, subId: "S002" });
    await seedObservation(db, {
      audioCount: 2,
      createdAt,
      howMany: 5,
      obsDt,
      photoCount: 3,
      videoCount: 4,
    });
    await seedObservation(db, { createdAt: since, obsDt, subId: "S-BOUNDARY" });
    await seedObservation(db, {
      createdAt: new Date(since.getTime() - 1),
      obsDt,
      obsReviewed: true,
      obsValid: true,
      subId: "S-BEFORE",
    });
    await seedObservation(db, {
      createdAt,
      locId: "L002",
      obsDt,
      subId: "S000",
    });
    await seedObservation(db, {
      createdAt: since,
      locId: "L002",
      obsDt: new Date(now - 8 * day),
      obsReviewed: true,
      obsValid: true,
      subId: "S-STALE-CONFIRMATION",
    });
    await seedObservation(db, {
      createdAt: since,
      locId: "L002",
      obsDt,
      obsValid: true,
      subId: "S-UNREVIEWED",
    });
    await seedObservation(db, {
      createdAt: since,
      locId: "L002",
      obsDt,
      obsReviewed: true,
      subId: "S-INVALID",
    });
    await seedDelivery(db, { status: "failed" });
    await seedDelivery(db, { channelId: "CH2", kind: "rss" });

    const actual = await readEffectQueue(since);

    expect(
      actual.map(({ speciesCode, subId, channelId, recentlyConfirmed }) => [
        speciesCode,
        subId,
        channelId,
        recentlyConfirmed,
      ]),
    ).toEqual([
      ["verfly", "S000", "CH2", false],
      ["verfly", "S001", "CH2", true],
      ["verfly", "S002", "CH1", true],
      ["verfly", "S002", "CH2", true],
      ["z-other", "S001", "CH1", false],
    ]);
    expect(actual[1]).toMatchObject({
      audioCount: 2,
      createdAt,
      howMany: 5,
      isPrivate: true,
      obsDt,
      photoCount: 3,
      videoCount: 4,
    });
    expect(await readEffectQueue()).toHaveLength(12);
  });

  it("revisits previously swept history when eligibility changes", async () => {
    const through = new Date("2026-07-07T12:00:00Z");
    const floor = new Date("2026-06-30T12:00:00Z");
    const createdAt = new Date("2026-07-05T12:00:00Z");
    const sweep = () => runQueue((queue) => queue.sweepExpired(through, floor));
    await seedLocation(db);
    await seedObservation(db, { createdAt });
    await seedObservation(db, { createdAt: floor, subId: "at-floor" });
    await seedFilter(db);
    expect(await sweep()).toEqual([]);
    await seedSubscription(db);
    expect(await sweep()).toEqual([]);
    await pool.query("DELETE FROM filtered_species");
    const first = [{ alertId: "verfly:S001", channelId: "CH1" }];
    expect(await sweep()).toEqual(first);
    expect(await sweep()).toEqual([]);
    await pool.query("DELETE FROM deliveries");
    expect(await sweep()).toEqual(first);

    await seedSubscription(db, { channelId: "CH2", countyCode: "new" });
    expect(await sweep()).toEqual([]);
    await pool.query("UPDATE locations SET county_code = 'new'");
    expect(await sweep()).toEqual([{ ...first[0], channelId: "CH2" }]);
    await seedObservation(db, { createdAt, subId: "late" });
    expect(await sweep()).toEqual([
      { alertId: "verfly:late", channelId: "CH2" },
    ]);
    expect(await sweep()).toEqual([]);
  });

  it("keeps a concurrent backdated insert eligible when a sweep finishes", async () => {
    const through = new Date("2026-07-07T12:00:00Z");
    const floor = new Date("2026-06-30T12:00:00Z");
    const sweep = () => runQueue((queue) => queue.sweepExpired(through, floor));
    await seedLocation(db);
    await seedSubscription(db);
    await seedObservation(db, { createdAt: floor });
    expect(await sweep()).toEqual([]);
    const writer = await pool.connect();
    try {
      await writer.query("BEGIN");
      await writer.query(`INSERT INTO observations
        SELECT (jsonb_populate_record(o, '{"sub_id":"late","created_at":"2026-07-03 12:00:00.000999"}')).*
        FROM observations o WHERE sub_id = 'S001'`);
      const {
        rows: [writerSession],
      } = await writer.query("SELECT pg_backend_pid() AS pid");
      const pass = sweep();
      try {
        await expect
          .poll(async () => {
            const { rows } = await pool.query(
              `SELECT EXISTS (
            SELECT FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))
          ) AS waiting`,
              [writerSession.pid],
            );
            return rows[0].waiting;
          })
          .toBe(true);
      } finally {
        await writer.query("COMMIT");
        await pass;
      }
      expect(await sweep()).toEqual([
        { alertId: "verfly:late", channelId: "CH1" },
      ]);
    } finally {
      writer.release(true);
    }
  });

  it("caps reads at 5,000 pending channel alerts and breaks the tie at the boundary", async () => {
    const createdAt = new Date();
    const since = new Date(createdAt.getTime() - 120_000);
    await seedLocation(db);
    await seedLocation(db, { countyCode: "US-CA-999", id: "L002" });
    await seedSubscription(db);
    await seedSubscription(db, { channelId: "CH2", countyCode: "*" });
    await db.execute(sql`
      INSERT INTO observations (
        species_code, sub_id, location_id, common_name, scientific_name, observation_date,
        created_at, observation_reviewed, observation_valid, has_comments, presence_noted, how_many
      )
      SELECT 'filler-' || lpad(i::text, 4, '0'), 'N' || i, 'L002', 'Vermilion Flycatcher',
        'Pyrocephalus rubinus', CURRENT_TIMESTAMP, ${createdAt.toISOString()}::timestamp - interval '1 minute',
        false, false, false, false, 1
      FROM generate_series(1, 4999) AS i
    `);
    await seedObservation(db, { createdAt, subId: "TIE" });

    const actual = await readEffectQueue(since);
    expect(actual).toHaveLength(5000);
    expect(actual.at(-1)).toMatchObject({ channelId: "CH1", subId: "TIE" });
  });
});
