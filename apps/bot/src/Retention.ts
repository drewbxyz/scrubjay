import { type SQL, sql } from "drizzle-orm";
import { Clock, Context, Duration, Effect, Layer } from "effect";
import { Database } from "./db/Database.ts";

const BATCH_SIZE = 10_000;
// Keep observations beyond both the seven-day lookback and confirmation window.
const observationRetention = Duration.toMillis(Duration.days(14));
const deliveryRetention = Duration.toMillis(Duration.days(30));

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
      now - observationRetention,
    ).toISOString();
    const deliveryCutoff = new Date(now - deliveryRetention).toISOString();

    const observations = yield* batchedDelete(sql`
      DELETE FROM observations
      WHERE (species_code, sub_id) IN (
        SELECT species_code, sub_id FROM observations
        WHERE created_at < ${observationCutoff}::timestamp
        LIMIT ${BATCH_SIZE}
      )
    `);
    const deliveries = yield* batchedDelete(sql`
      DELETE FROM deliveries
      WHERE id IN (
        SELECT id FROM deliveries
        WHERE sent_at IS NULL OR sent_at < ${deliveryCutoff}::timestamp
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
