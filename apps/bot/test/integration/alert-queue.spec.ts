import { sql } from "drizzle-orm";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { DatabaseLive } from "../../src/db/Database.js";
import { AlertQueue, AlertQueueLive } from "../../src/dispatch/AlertQueue.js";
import {
  integrationDatabase,
  seedDelivery,
  seedFilter,
  seedLocation,
  seedObservation,
  seedObservationSeries,
  seedSubscription,
  testConfig,
} from "../support/db.ts";

describe("Effect alert queue", () => {
  const pg = integrationDatabase();

  const readQueue = (since?: Date) =>
    Effect.runPromise(
      AlertQueue.use((queue) => queue.pendingEBirdAlerts(since)).pipe(
        Effect.provide(AlertQueueLive),
        Effect.provide(DatabaseLive),
        Effect.provide(testConfig(pg.pool)),
      ),
    );

  it("selects eligible alerts in stable order with confirmation and delivery metadata", async () => {
    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;
    const since = new Date(now - 60_000);
    const createdAt = new Date(since.getTime() + 1);
    const obsDt = new Date(now - day);
    await seedLocation(pg.db, { isPrivate: true });
    await seedLocation(pg.db, { countyCode: "US-CA-999", id: "L002" });
    await seedSubscription(pg.db);
    await seedSubscription(pg.db, { channelId: "CH2", countyCode: "*" });
    await seedSubscription(pg.db, { active: false, channelId: "CH3" });
    await seedSubscription(pg.db, {
      channelId: "CH4",
      countyCode: "*",
      stateCode: "US-OR",
    });
    await seedFilter(pg.db, { channelId: "CH2", commonName: "Other bird" });

    // Seed the tie in reverse order, with two species sharing the checklist.
    await seedObservation(pg.db, {
      comName: "Other bird",
      createdAt,
      obsDt,
      speciesCode: "z-other",
    });
    await seedObservation(pg.db, { createdAt, obsDt, subId: "S002" });
    await seedObservation(pg.db, {
      audioCount: 2,
      createdAt,
      howMany: 5,
      obsDt,
      photoCount: 3,
      videoCount: 4,
    });
    await seedObservation(pg.db, {
      createdAt: since,
      obsDt,
      subId: "S-BOUNDARY",
    });
    await seedObservation(pg.db, {
      createdAt: new Date(since.getTime() - 1),
      obsDt,
      obsReviewed: true,
      obsValid: true,
      subId: "S-BEFORE",
    });
    await seedObservation(pg.db, {
      createdAt,
      locId: "L002",
      obsDt,
      subId: "S000",
    });
    await seedObservation(pg.db, {
      createdAt: since,
      locId: "L002",
      obsDt: new Date(now - 8 * day),
      obsReviewed: true,
      obsValid: true,
      subId: "S-STALE-CONFIRMATION",
    });
    await seedObservation(pg.db, {
      createdAt: since,
      locId: "L002",
      obsDt,
      obsValid: true,
      subId: "S-UNREVIEWED",
    });
    await seedObservation(pg.db, {
      createdAt: since,
      locId: "L002",
      obsDt,
      obsReviewed: true,
      subId: "S-INVALID",
    });
    await seedDelivery(pg.db, { status: "failed" });
    await seedDelivery(pg.db, { channelId: "CH2", kind: "rss" });

    const actual = await readQueue(since);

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
    expect(await readQueue()).toHaveLength(12);
  });

  it("caps reads at 5,000 pending channel alerts and breaks the tie at the boundary", async () => {
    const createdAt = new Date();
    const since = new Date(createdAt.getTime() - 120_000);
    await seedLocation(pg.db);
    await seedLocation(pg.db, { countyCode: "US-CA-999", id: "L002" });
    await seedSubscription(pg.db);
    await seedSubscription(pg.db, { channelId: "CH2", countyCode: "*" });
    await seedObservationSeries(pg.db, 4999, {
      createdAt: sql`${createdAt.toISOString()}::timestamp - interval '1 minute'`,
      locId: sql`'L002'`,
      speciesCode: sql`'filler-' || lpad(i::text, 4, '0')`,
      subId: sql`'N' || i`,
    });
    await seedObservation(pg.db, { createdAt, subId: "TIE" });

    const actual = await readQueue(since);
    expect(actual).toHaveLength(5000);
    expect(actual.at(-1)).toMatchObject({ channelId: "CH1", subId: "TIE" });
  });
});
