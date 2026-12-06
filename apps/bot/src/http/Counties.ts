import { Config, Context, Data, Effect, Layer, Redacted, Schema } from "effect";
import { CountyList } from "./Schemas.js";

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export class CountyLookupError extends Data.TaggedError("CountyLookupError")<{
  message: string;
}> {}

export class Counties extends Context.Service<Counties, {
  readonly list: (stateCode: string) => Effect.Effect<typeof CountyList.Type, CountyLookupError>;
}>()("Counties") {}

export const CountiesLive = Layer.effect(Counties, Effect.gen(function* () {
  const baseUrl = yield* Config.String("EBIRD_BASE_URL").pipe(
    Config.withDefault("https://api.ebird.org/"),
  );
  const token = yield* Config.Redacted("EBIRD_TOKEN");
  const cache = new Map<string, {
    counties: typeof CountyList.Type;
    expiresAt: number;
  }>();
  const decode = Schema.decodeUnknownEffect(CountyList);

  const list = Effect.fn("Counties.list")(function* (stateCode: string) {
    const clock = yield* Effect.clockWith(Effect.succeed);
    const now = yield* clock.currentTimeMillis;
    const cached = cache.get(stateCode);
    if (cached && cached.expiresAt > now) return cached.counties;
    cache.delete(stateCode);

    const counties = yield* Effect.gen(function* () {
      const response = yield* Effect.tryPromise({
        try: (signal) => fetch(
          new URL(`/v2/ref/region/list/subnational2/${encodeURIComponent(stateCode)}?fmt=json`, baseUrl),
          { headers: { "X-eBirdApiToken": Redacted.value(token) }, signal },
        ),
        catch: () => new CountyLookupError({ message: `eBird request failed for ${stateCode}` }),
      });

      if (!response.ok) {
        return yield* new CountyLookupError({
          message: `eBird returned ${response.status} for ${stateCode}`,
        });
      }
      const body: unknown = yield* Effect.tryPromise({
        try: () => response.json(),
        catch: () => new CountyLookupError({
          message: `eBird returned a non-JSON body for ${stateCode}`,
        }),
      });
      return yield* decode(body).pipe(
        Effect.mapError(() => new CountyLookupError({
          message: "eBird returned an unexpected region payload",
        })),
      );
    }).pipe(
      Effect.timeout("10 seconds"),
      Effect.catchTag("TimeoutError", () => Effect.fail(new CountyLookupError({
        message: `eBird request failed for ${stateCode}`,
      }))),
    );

    const fetchedAt = yield* clock.currentTimeMillis;
    cache.set(stateCode, { counties, expiresAt: fetchedAt + CACHE_TTL_MS });
    return counties;
  });

  return { list };
}));
