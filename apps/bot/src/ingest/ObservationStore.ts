import { and, eq, notExists, sql } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import {
  Array as Arr,
  Clock,
  Context,
  Effect,
  Layer,
  Record as Rec,
} from "effect";
import { deliveryMatch, suppressObservationHistory } from "../db/AlertMatch.js";
import { Database } from "../db/Database.ts";
import { lockEBirdRegion } from "../db/EBirdRegionLock.ts";
import {
  deliveries,
  initializedEBirdRegions,
  locations,
  observations,
} from "../db/schema.ts";
import type { Observation } from "./Observation.ts";

/**
 * Rows per INSERT statement. Postgres caps a statement at 65,535 bind
 * parameters (~15 columns per row here). Chunks are issued inside ONE
 * transaction, so the cap never splits a batch's atomicity.
 */
const CHUNK_SIZE = 1000;

// Every prepared row has the same fields. Update exactly the payload columns,
// leaving identity and database-managed timestamps out of the comparison.
function updateOnChange<K extends string>(
  table: Record<NoInfer<K>, PgColumn>,
  fields: Record<K, unknown>,
  identity: K[],
  lastUpdated: Date,
) {
  const keys = Rec.keys(fields).filter((key) => !identity.includes(key));
  const current = sql.join(
    keys.map((key) => table[key]),
    sql`, `,
  );
  const excluded = Object.fromEntries(
    keys.map((key) => [key, sql`excluded.${sql.identifier(table[key].name)}`]),
  );
  const proposed = sql.join(Object.values(excluded), sql`, `);
  return {
    set: { ...excluded, lastUpdated },
    setWhere: sql`row(${current}) is distinct from row(${proposed})`,
    target: identity.map((key) => table[key]),
  };
}

const make = Effect.gen(function* () {
  const db = yield* Database;
  const save = Effect.fnUntraced(function* (
    region: string,
    batch: Observation[],
    mode: "bootstrap" | "poll" | "recovery" = "poll",
  ) {
    const { locationRows, observationRows } = yield* Effect.sync(() => {
      const locationRows = [
        ...new Map(
          batch.map(({ location }) => [location.id, location]),
        ).values(),
      ];
      const observationRows = batch.map(
        ({ location, ...observation }) => observation,
      );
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

        if (mode !== "bootstrap") {
          yield* tx
            .update(initializedEBirdRegions)
            .set({ lastSuccessfulPollAt: lastUpdated })
            .where(eq(initializedEBirdRegions.stateCode, region));
        }

        for (const rows of Arr.chunksOf(locationRows, CHUNK_SIZE)) {
          yield* tx
            .insert(locations)
            .values(rows)
            .onConflictDoUpdate(
              updateOnChange(locations, rows[0], ["id"], lastUpdated),
            );
        }

        for (const rows of Arr.chunksOf(observationRows, CHUNK_SIZE)) {
          yield* tx
            .insert(observations)
            .values(rows)
            .onConflictDoUpdate(
              updateOnChange(
                observations,
                rows[0],
                ["speciesCode", "subId"],
                lastUpdated,
              ),
            );
        }

        const initial = initialized.length > 0;
        if (!initial && mode !== "recovery") return 0;

        // Publish the initial observations and their suppression together.
        // This also covers observations already stored before a failed bootstrap.
        const { rowCount } = yield* suppressObservationHistory(
          tx,
          and(
            eq(locations.stateCode, region),
            // created_at defaults to the transaction timestamp and is preserved on upsert.
            initial
              ? notExists(
                  tx
                    .select({ recorded: sql`1` })
                    .from(deliveries)
                    .where(deliveryMatch),
                )
              : sql`${observations.createdAt} = CURRENT_TIMESTAMP::timestamp`,
          ),
        );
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
