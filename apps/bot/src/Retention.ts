import { type SQL, sql } from "drizzle-orm";
import { Clock, Context, Effect, Layer } from "effect";
import { Database } from "./db/Database.ts";

const BATCH_SIZE = 10_000;
const DAY_MS = 24 * 60 * 60 * 1000;
// Leave room for both the seven-day eBird lookback and confirmation window.
const OBSERVATION_RETENTION_DAYS = 14;
// Keep delivery history outside the expiry sweep's seven-day search window.
const DELIVERY_RETENTION_DAYS = 30;

const make = Effect.gen(function* () {
  const db = yield* Database;

  const batchedDelete = (query: SQL) =>
    Effect.gen(function* () {
      let total = 0;
      for (;;) {
        const { rowCount } = yield* db.execute(query);
        total += rowCount;
        if (rowCount < BATCH_SIZE) return total;
      }
    });

  return Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    const observationCutoff = new Date(
      now - OBSERVATION_RETENTION_DAYS * DAY_MS,
    );
    const deliveryCutoff = new Date(now - DELIVERY_RETENTION_DAYS * DAY_MS);

    const observations = yield* batchedDelete(sql`
      DELETE FROM observations
      WHERE (species_code, sub_id) IN (
        SELECT species_code, sub_id FROM observations
        WHERE created_at < ${observationCutoff.toISOString()}::timestamp
        LIMIT ${BATCH_SIZE}
      )
    `);
    const deliveries = yield* batchedDelete(sql`
      DELETE FROM deliveries
      WHERE id IN (
        SELECT id FROM deliveries
        WHERE sent_at IS NULL OR sent_at < ${deliveryCutoff.toISOString()}::timestamp
        LIMIT ${BATCH_SIZE}
      )
    `);
    const locations = yield* batchedDelete(sql`
      DELETE FROM locations
      WHERE id IN (
        SELECT id FROM locations
        WHERE NOT EXISTS (
          SELECT 1 FROM observations
          WHERE observations.location_id = locations.id
        )
        LIMIT ${BATCH_SIZE}
      )
    `);
    yield* Effect.logInfo("Pruned eBird history", {
      deliveries,
      locations,
      observations,
    });
  });
});

export class Retention extends Context.Service<
  Retention,
  Effect.Success<typeof make>
>()("Retention") {}

export const RetentionLive = Layer.effect(Retention, make);
