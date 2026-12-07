import type { EBirdObservation } from "@scrubjay/ebird";
import { EBirdClient, EBirdCooldownError } from "@scrubjay/ebird/EBirdClient";
import { eq } from "drizzle-orm";
import { Context, Effect, Layer, Metric } from "effect";
import { Database } from "../db/Database.ts";
import { channelEBirdSubscriptions } from "../db/schema.ts";
import { suppressedAlerts } from "../dispatch/AlertMetrics.ts";
import { isAllowedEBirdState } from "../ebird/AllowedStates.ts";
import { HealthState } from "../health/HealthState.ts";
import { transformObservations } from "./Observation.ts";
import { ObservationStore, ObservationStoreLive } from "./ObservationStore.ts";

const records = Metric.counter("scrubjay.ingest.records", {
  attributes: { unit: "{record}" },
  description: "eBird observations upserted per ingest, by region",
});

const make = Effect.gen(function* () {
  const db = yield* Database;
  const store = yield* ObservationStore;
  const health = yield* HealthState;
  const client = yield* EBirdClient;
  const allowsState = yield* isAllowedEBirdState;

  const recovering = new Set<string>();

  const fetchRegion = (region: string) =>
    Effect.gen(function* () {
      const rows = yield* client.recentNotable(region);
      const observations: EBirdObservation[] = [];
      for (const [index, row] of rows.entries()) {
        if (row._tag === "Success") observations.push(row.success);
        else
          yield* Effect.logWarning("Skipping malformed eBird observation", {
            error: row.failure.error.message,
            index,
            region,
          });
      }
      return observations;
    });

  const ingestRegion = (
    region: string,
    observations: EBirdObservation[],
    mode: "bootstrap" | "poll" | "recovery",
  ) =>
    Effect.gen(function* () {
      const batch = yield* Effect.sync(() =>
        transformObservations(observations),
      ).pipe(
        Effect.withSpan("ingest transform observations", {
          attributes: {
            "ebird.observation_count": observations.length,
            region,
          },
        }),
      );
      const suppressed = yield* store.save(region, batch, mode);
      recovering.delete(region);
      if (suppressed > 0) {
        yield* Metric.update(suppressedAlerts, suppressed);
      }
      yield* health.recordIngestSuccess(region);
      yield* Metric.update(
        Metric.withAttributes(records, { region }),
        batch.length,
      );
      yield* Effect.logInfo("Ingested eBird observations", {
        count: batch.length,
        region,
        suppressed,
      });
    });

  const forRegions = <A, E>(
    run: (region: string) => Effect.Effect<A, E>,
    concurrency = 1,
  ) =>
    Effect.gen(function* () {
      const subscriptions = yield* db
        .selectDistinct({ region: channelEBirdSubscriptions.stateCode })
        .from(channelEBirdSubscriptions)
        .where(eq(channelEBirdSubscriptions.active, true));
      const sources = subscriptions.filter(({ region }) => allowsState(region));
      yield* health.recordIngestTick(sources.map(({ region }) => region));
      if (sources.length === 0) {
        yield* Effect.logWarning("No eBird sources configured");
      }

      return yield* Effect.forEach(
        sources,
        ({ region }) =>
          run(region).pipe(
            Effect.withSpan("ingest region", { attributes: { region } }),
          ),
        {
          concurrency,
        },
      );
    });

  return {
    bootstrap: forRegions((region) =>
      Effect.gen(function* () {
        const fetched = yield* Effect.result(fetchRegion(region));
        if (fetched._tag === "Failure") {
          // The next successful poll must establish a new suppressed baseline.
          yield* store.invalidate(region);
          yield* Effect.logError("eBird bootstrap fetch failed", {
            error: fetched.failure,
            region,
          });
          return null;
        }

        yield* ingestRegion(region, fetched.success, "bootstrap");
        return region;
      }),
    ).pipe(
      Effect.map((regions) => regions.filter((region) => region !== null)),
    ),
    poll: (onRegionSuccess: Effect.Effect<void>) =>
      forRegions(
        (region) =>
          fetchRegion(region).pipe(
            Effect.flatMap((observations) =>
              ingestRegion(
                region,
                observations,
                recovering.has(region) ? "recovery" : "poll",
              ),
            ),
            Effect.andThen(onRegionSuccess),
            Effect.catch((error) => {
              if (error instanceof EBirdCooldownError) {
                return Effect.logDebug("Deferred eBird poll during cooldown", {
                  region,
                });
              }
              recovering.add(region);
              return Effect.logError("eBird ingest failed", { error, region });
            }),
          ),
        2,
      ).pipe(Effect.asVoid),
  };
});

export class Ingest extends Context.Service<
  Ingest,
  Effect.Success<typeof make>
>()("Ingest") {}

export const IngestLive = Layer.effect(Ingest, make).pipe(
  Layer.provide(ObservationStoreLive),
);
