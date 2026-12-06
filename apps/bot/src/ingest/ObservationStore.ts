import { sql } from "drizzle-orm";
import { Clock, Context, Effect, Layer } from "effect";
import { Database } from "../db/Database.ts";
import { locations, observations } from "../db/schema.ts";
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

// Read each row's values from PostgreSQL's proposed insert on conflict.
function excluded(column: { name: string }) {
  return sql`excluded.${sql.identifier(column.name)}`;
}

const make = Effect.gen(function* () {
  const db = yield* Database;

  return (batch: Observation[]) =>
    Effect.gen(function* () {
      if (batch.length === 0) return;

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

      const lastUpdated = new Date(yield* Clock.currentTimeMillis);
      yield* db.transaction((tx) =>
        Effect.gen(function* () {
          for (const rows of chunk(locationRows, CHUNK_SIZE)) {
            yield* tx
              .insert(locations)
              .values(rows)
              .onConflictDoUpdate({
                set: {
                  county: excluded(locations.county),
                  countyCode: excluded(locations.countyCode),
                  isPrivate: excluded(locations.isPrivate),
                  lastUpdated,
                  lat: excluded(locations.lat),
                  lng: excluded(locations.lng),
                  name: excluded(locations.name),
                  state: excluded(locations.state),
                  stateCode: excluded(locations.stateCode),
                },
                target: [locations.id],
              });
          }

          for (const rows of chunk(observationRows, CHUNK_SIZE)) {
            yield* tx
              .insert(observations)
              .values(rows)
              .onConflictDoUpdate({
                set: {
                  audioCount: excluded(observations.audioCount),
                  comName: excluded(observations.comName),
                  hasComments: excluded(observations.hasComments),
                  howMany: excluded(observations.howMany),
                  lastUpdated,
                  locId: excluded(observations.locId),
                  obsDt: excluded(observations.obsDt),
                  obsReviewed: excluded(observations.obsReviewed),
                  obsValid: excluded(observations.obsValid),
                  photoCount: excluded(observations.photoCount),
                  presenceNoted: excluded(observations.presenceNoted),
                  sciName: excluded(observations.sciName),
                  videoCount: excluded(observations.videoCount),
                },
                target: [observations.speciesCode, observations.subId],
              });
          }
        }),
      );
    });
});

export class ObservationStore extends Context.Service<
  ObservationStore,
  Effect.Success<typeof make>
>()("ObservationStore") {}

export const ObservationStoreLive = Layer.effect(ObservationStore, make);
