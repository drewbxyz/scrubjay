import { and, eq, notExists, or, sql } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { Clock, Context, Effect, Layer } from "effect";
import { Database } from "../db/Database.ts";
import { lockEBirdRegion } from "../db/EBirdRegionLock.ts";
import {
  deliveries,
  initializedEBirdRegions,
  locations,
  observations,
  channelEBirdSubscriptions as subscriptions,
} from "../db/schema.ts";
import type { Observation } from "./Observation.ts";

/**
 * Rows per INSERT statement. Postgres caps a statement at 65,535 bind
 * parameters (~15 columns per row here). Chunks are issued inside ONE
 * transaction, so the cap never splits a batch's atomicity.
 */
const CHUNK_SIZE = 1000;

function chunk<T>(rows: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) {
    out.push(rows.slice(i, i + size));
  }
  return out;
}

// Compare exactly the fields that would be overwritten by the upsert.
function changedFields<K extends string>(
  table: Record<K, PgColumn>,
  keys: K[],
) {
  const columns = keys.map((key) => table[key]);
  const entries = keys.map(
    (key) => [key, sql`excluded.${sql.identifier(table[key].name)}`] as const,
  );
  const current = sql.join(columns, sql`, `);
  const proposed = sql.join(
    entries.map(([, value]) => value),
    sql`, `,
  );
  return {
    set: Object.fromEntries(entries),
    setWhere: sql`row(${current}) is distinct from row(${proposed})`,
  };
}

const locationChanges = changedFields(locations, [
  "county",
  "countyCode",
  "isPrivate",
  "lat",
  "lng",
  "name",
  "state",
  "stateCode",
]);
const observationChanges = changedFields(observations, [
  "audioCount",
  "comName",
  "hasComments",
  "howMany",
  "locId",
  "obsDt",
  "obsReviewed",
  "obsValid",
  "photoCount",
  "presenceNoted",
  "sciName",
  "videoCount",
]);

const make = Effect.gen(function* () {
  const db = yield* Database;

  const save = (region: string, batch: Observation[], recovering = false) =>
    Effect.gen(function* () {
      const { locationRows, observationRows } = yield* Effect.sync(() => {
        const locationRows = [
          ...new Map(
            batch.map((data) => [
              data.locId,
              {
                county: data.county,
                countyCode: data.countyCode,
                id: data.locId,
                isPrivate: data.isPrivate,
                lat: data.lat,
                lng: data.lng,
                name: data.locationName,
                state: data.state,
                stateCode: data.stateCode,
              },
            ]),
          ).values(),
        ];

        const observationRows = batch.map((data) => ({
          audioCount: data.audioCount,
          comName: data.comName,
          hasComments: data.hasComments,
          howMany: data.howMany,
          locId: data.locId,
          obsDt: data.obsDt,
          obsReviewed: data.obsReviewed,
          obsValid: data.obsValid,
          photoCount: data.photoCount,
          presenceNoted: data.presenceNoted,
          sciName: data.sciName,
          speciesCode: data.speciesCode,
          subId: data.subId,
          videoCount: data.videoCount,
        }));

        return { locationRows, observationRows };
      }).pipe(
        Effect.withSpan("ingest prepare database rows", {
          attributes: { "ebird.observation_count": batch.length, region },
        }),
      );

      const lastUpdated = new Date(yield* Clock.currentTimeMillis);
      return yield* db.transaction((tx) =>
        Effect.gen(function* () {
          // An empty successful snapshot also initializes the state.
          yield* tx.execute(lockEBirdRegion(region));
          const initialized = yield* tx
            .insert(initializedEBirdRegions)
            .values({ stateCode: region })
            .onConflictDoNothing()
            .returning({ stateCode: initializedEBirdRegions.stateCode });

          for (const rows of chunk(locationRows, CHUNK_SIZE)) {
            yield* tx
              .insert(locations)
              .values(rows)
              .onConflictDoUpdate({
                set: { ...locationChanges.set, lastUpdated },
                setWhere: locationChanges.setWhere,
                target: [locations.id],
              });
          }

          for (const rows of chunk(observationRows, CHUNK_SIZE)) {
            yield* tx
              .insert(observations)
              .values(rows)
              .onConflictDoUpdate({
                set: { ...observationChanges.set, lastUpdated },
                setWhere: observationChanges.setWhere,
                target: [observations.speciesCode, observations.subId],
              });
          }

          const initial = initialized.length > 0;
          if (!initial && !recovering) return 0;

          const alertId = sql<string>`${observations.speciesCode} || ':' || ${observations.subId}`;
          // Publish the initial observations and their suppression together.
          // This also covers observations already stored before a failed bootstrap.
          const { rowCount } = yield* tx
            .insert(deliveries)
            .select(
              tx
                .selectDistinct({
                  alertId: alertId.as("alert_id"),
                  channelId: subscriptions.channelId,
                  kind: sql<string>`'ebird'`.as("alert_kind"),
                  status: sql<"suppressed">`'suppressed'`.as("status"),
                })
                .from(observations)
                .innerJoin(locations, eq(locations.id, observations.locId))
                .innerJoin(
                  subscriptions,
                  and(
                    eq(subscriptions.stateCode, locations.stateCode),
                    eq(subscriptions.active, true),
                    or(
                      eq(subscriptions.countyCode, locations.countyCode),
                      eq(subscriptions.countyCode, "*"),
                    ),
                  ),
                )
                .where(
                  and(
                    eq(locations.stateCode, region),
                    // created_at defaults to the transaction timestamp and is preserved on upsert.
                    initial
                      ? notExists(
                          tx
                            .select({ recorded: sql`1` })
                            .from(deliveries)
                            .where(
                              and(
                                eq(deliveries.kind, "ebird"),
                                eq(
                                  deliveries.channelId,
                                  subscriptions.channelId,
                                ),
                                eq(deliveries.alertId, alertId),
                              ),
                            ),
                        )
                      : sql`${observations.createdAt} = CURRENT_TIMESTAMP::timestamp`,
                  ),
                ),
            )
            .onConflictDoNothing();
          return rowCount;
        }),
      );
    });

  const invalidate = (region: string) =>
    db.transaction((tx) =>
      Effect.gen(function* () {
        yield* tx.execute(lockEBirdRegion(region));
        yield* tx
          .delete(initializedEBirdRegions)
          .where(eq(initializedEBirdRegions.stateCode, region));
      }),
    );

  return { invalidate, save };
});

export class ObservationStore extends Context.Service<
  ObservationStore,
  Effect.Success<typeof make>
>()("ObservationStore") {}

export const ObservationStoreLive = Layer.effect(ObservationStore, make);
