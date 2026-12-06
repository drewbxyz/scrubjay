import { Context, Effect, Layer, Metric } from "effect";
import { Database } from "../db/Database.ts";
import { channelEBirdSubscriptions } from "../db/schema.ts";
import { HealthState } from "../health/HealthState.ts";
import { makeFetcher } from "./EBird.ts";
import { transformObservations } from "./Observation.ts";
import { ObservationStore, ObservationStoreLive } from "./ObservationStore.ts";

const records = Metric.counter("scrubjay.ingest.records", {
  attributes: { unit: "{record}" },
  description: "eBird observations upserted per ingest, by region",
});

const make = Effect.gen(function* () {
  const db = yield* Database;
  const health = yield* HealthState;
  const fetchRegion = yield* makeFetcher;
  const upsert = yield* ObservationStore;

  return (onRegionSuccess: Effect.Effect<void> = Effect.void) =>
    Effect.gen(function* () {
      const sources = yield* db
        .selectDistinct({ region: channelEBirdSubscriptions.stateCode })
        .from(channelEBirdSubscriptions);
      yield* health.recordIngestTick(sources.map(({ region }) => region));
      if (sources.length === 0) {
        yield* Effect.logWarning("No eBird sources configured");
      }

      for (const { region } of sources) {
        yield* Effect.gen(function* () {
          const observations = yield* fetchRegion(region);
          const batch = transformObservations(observations);
          yield* upsert(batch);
          yield* onRegionSuccess;
          yield* health.recordIngestSuccess(region);
          yield* Metric.update(
            Metric.withAttributes(records, { region }),
            batch.length,
          );
          yield* Effect.logInfo("Ingested eBird observations", {
            count: batch.length,
            region,
          });
        }).pipe(
          Effect.catch((error) =>
            Effect.logError("eBird ingest failed", { error, region }),
          ),
        );
      }
    });
});

export class Ingest extends Context.Service<
  Ingest,
  Effect.Success<typeof make>
>()("Ingest") {}

export const IngestLive = Layer.effect(Ingest, make).pipe(
  Layer.provide(ObservationStoreLive),
);
