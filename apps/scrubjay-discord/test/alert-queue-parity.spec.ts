import { sql } from "drizzle-orm";
import { ConfigProvider, Effect, Layer } from "effect";
import type { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { DrizzleService } from "@/core/drizzle/drizzle.service";
import { AlertQueueRepository } from "@/features/dispatch/alert-queue.repository";
import { AlertQueue as NestAlertQueue } from "@/features/dispatch/alert-queue.service";
import {
  createTestDb,
  seedDelivery,
  seedFilter,
  seedLocation,
  seedObservation,
  seedSubscription,
  truncateAll,
} from "@/testing/db-helpers";
import { DatabaseLive } from "../../bot/src/db/Database.js";
import {
  AlertQueueLive,
  AlertQueue as EffectAlertQueue,
} from "../../bot/src/dispatch/AlertQueue.js";

describe("Effect AlertQueue parity", () => {
  let db: DrizzleService;
  let pool: Pool;
  let nestQueue: NestAlertQueue;

  const readEffectQueue = (since?: Date) => {
    const config = ConfigProvider.layer(
      ConfigProvider.fromUnknown({
        DATABASE_URL: pool.options.connectionString,
      }),
    );
    return Effect.runPromise(
      Effect.gen(function* () {
        const queue = yield* EffectAlertQueue;
        return yield* queue.pendingEBirdAlerts(since);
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

  beforeAll(async () => {
    ({ db, pool } = await createTestDb());
    nestQueue = new NestAlertQueue(new AlertQueueRepository(db));
  });

  afterAll(async () => {
    await pool.end();
  });

  beforeEach(async () => {
    await truncateAll(db);
  });

  it("preserves the pending alert read across Nest and Effect", async () => {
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
      subId: "S-OTHER-LOCATION",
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

    const expected = await nestQueue.pendingEBirdAlerts(since);
    const actual = await readEffectQueue(since);

    expect(actual).toEqual(expected);
    expect(
      actual.map(({ speciesCode, subId, channelId, recentlyConfirmed }) => [
        speciesCode,
        subId,
        channelId,
        recentlyConfirmed,
      ]),
    ).toEqual([
      ["verfly", "S-OTHER-LOCATION", "CH2", false],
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
    expect(await readEffectQueue()).toEqual(
      await nestQueue.pendingEBirdAlerts(),
    );
  });

  it("caps reads at 5,000 pending channel alerts and breaks the tie at the boundary", async () => {
    const createdAt = new Date();
    const since = new Date(createdAt.getTime() - 120_000);
    await seedLocation(db);
    await seedLocation(db, { countyCode: "US-CA-999", id: "L002" });
    await seedSubscription(db);
    await seedSubscription(db, { channelId: "CH2", countyCode: "*" });
    await db.db.execute(sql`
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
    expect(actual).toEqual(await nestQueue.pendingEBirdAlerts(since));
    expect(actual).toHaveLength(5000);
    expect(actual.at(-1)).toMatchObject({ channelId: "CH1", subId: "TIE" });
  });
});
