import { Clock, Context, Effect, Layer } from "effect";

const INGEST_STALE_AFTER_MS = 45 * 60 * 1000;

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
      Clock.currentTimeMillis.pipe(
        Effect.map((now) => {
          successes.set(region, now);
          return undefined;
        }),
      ),
    recordIngestTick: (regions: string[]) =>
      Clock.currentTimeMillis.pipe(
        Effect.map((now) => {
          lastIngestTick = now;
          sources = regions;
          return undefined;
        }),
      ),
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
