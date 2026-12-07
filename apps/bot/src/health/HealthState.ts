import { Clock, Context, Effect, Layer, Metric } from "effect";

const INGEST_STALE_AFTER_MS = 45 * 60 * 1000;
const lastIngestSuccess = Metric.gauge(
  "scrubjay.ingest.last_success_timestamp",
  {
    attributes: { unit: "s" },
    description:
      "Unix timestamp of the last successful ingest by active region, or -1 before the first success",
  },
);
const regionLastIngestSuccess = (region: string) =>
  Metric.withAttributes(lastIngestSuccess, { region });

const make = Effect.gen(function* () {
  const bootedAt = yield* Clock.currentTimeMillis;
  let lastDispatchTick: number | null = null;
  let lastIngestTick: number | null = null;
  let sources: string[] = [];
  const successes = new Map<string, number>();

  const isoDate = (millis: number | null) =>
    millis === null ? null : new Date(millis).toISOString();

  return {
    recordDispatchTick: Clock.currentTimeMillis.pipe(
      Effect.map((now) => {
        lastDispatchTick = now;
        return undefined;
      }),
    ),
    recordIngestSuccess: (region: string) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis;
        successes.set(region, now);
        if (sources.includes(region)) {
          yield* Metric.update(regionLastIngestSuccess(region), now / 1000);
        }
      }),
    recordIngestTick: (regions: string[]) =>
      Effect.gen(function* () {
        lastIngestTick = yield* Clock.currentTimeMillis;
        for (const region of sources) {
          if (!regions.includes(region)) {
            yield* Metric.remove(regionLastIngestSuccess(region));
          }
        }
        for (const region of regions) {
          if (!sources.includes(region)) {
            const lastSuccess = successes.get(region);
            yield* Metric.update(
              regionLastIngestSuccess(region),
              lastSuccess === undefined ? -1 : lastSuccess / 1000,
            );
          }
        }
        sources = regions;
      }),
    snapshot: Clock.currentTimeMillis.pipe(
      Effect.map((now) => ({
        dispatch: { lastTickAt: isoDate(lastDispatchTick) },
        ingest: {
          lastTickAt: isoDate(lastIngestTick),
          noSources: lastIngestTick !== null && sources.length === 0,
          regions: Object.fromEntries(
            sources.map((region) => {
              const lastSuccess = successes.get(region);
              return [
                region,
                {
                  lastSuccessAt: isoDate(lastSuccess ?? null),
                  stale:
                    now - (lastSuccess ?? bootedAt) > INGEST_STALE_AFTER_MS,
                },
              ];
            }),
          ),
          sources,
        },
      })),
    ),
  };
});

export class HealthState extends Context.Service<
  HealthState,
  Effect.Success<typeof make>
>()("HealthState") {}

export const HealthStateLive = Layer.effect(HealthState, make);
