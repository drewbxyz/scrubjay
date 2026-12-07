import {
  Clock,
  Config,
  Context,
  Effect,
  Layer,
  Redacted,
  Result,
  Schema,
} from "effect";
import { EBirdObservation } from "./Observation.js";

const decodeObservation = Schema.decodeUnknownResult(EBirdObservation);
const Taxon = Schema.Struct({
  category: Schema.NonEmptyString,
  comName: Schema.NonEmptyString,
  sciName: Schema.NonEmptyString,
  speciesCode: Schema.NonEmptyString,
});
const decodeTaxonomy = Schema.decodeUnknownSync(Schema.Array(Taxon));

export class EBirdCooldownError extends Error {
  override readonly name = "EBirdCooldownError";

  constructor() {
    super("eBird rate-limit cooldown is active");
  }
}

const make = Effect.gen(function* () {
  const baseUrl = yield* Config.String("EBIRD_BASE_URL").pipe(
    Config.withDefault("https://api.ebird.org/"),
  );
  const token = yield* Config.Redacted("EBIRD_TOKEN");

  let rateLimitedUntil = 0;

  const recentNotable = (region: string) =>
    Effect.gen(function* () {
      if ((yield* Clock.currentTimeMillis) < rateLimitedUntil) {
        return yield* Effect.fail(new EBirdCooldownError());
      }
      const data = yield* Effect.useSpan(
        "eBird fetch notable observations",
        { attributes: { region }, kind: "client" },
        (span) =>
          Effect.tryPromise(async (signal) => {
            const url = new URL(
              `/v2/data/obs/${encodeURIComponent(region)}/recent/notable?back=7&detail=full`,
              baseUrl,
            );
            const started = performance.now();
            const response = await fetch(url, {
              headers: { "X-eBirdApiToken": Redacted.value(token) },
              signal,
            });
            const headersReceived = performance.now();
            span.attribute(
              "ebird.time_to_headers_ms",
              headersReceived - started,
            );
            if (response.status === 429) {
              const retryAfter = response.headers.get("Retry-After");
              await response.body?.cancel();
              return { retryAfter };
            }
            if (!response.ok) {
              throw new Error(
                `eBird API returned ${response.status} ${response.statusText}`,
              );
            }
            const payload: unknown = await response.json();
            span.attribute(
              "ebird.body_and_json_ms",
              performance.now() - headersReceived,
            );
            if (!Array.isArray(payload)) {
              throw new Error("eBird API returned a non-array payload");
            }
            span.attribute("ebird.observation_count", payload.length);
            return payload as readonly unknown[];
          }).pipe(Effect.timeout("10 seconds")),
      );

      if ("retryAfter" in data) {
        const now = yield* Clock.currentTimeMillis;
        const value = data.retryAfter?.trim() ?? "";
        const deadline = /^\d+$/.test(value)
          ? now + Number(value) * 1000
          : Date.parse(value);
        rateLimitedUntil = Math.max(
          rateLimitedUntil,
          Number.isFinite(deadline) && deadline > now ? deadline : now + 60_000,
        );
        return yield* Effect.fail(
          new Error("eBird API returned 429 Too Many Requests"),
        );
      }
      return yield* Effect.sync(() =>
        data.map((input) =>
          Result.mapError(decodeObservation(input), (error) => ({
            error,
            input,
          })),
        ),
      ).pipe(
        Effect.withSpan("eBird decode observations", {
          attributes: { "ebird.observation_count": data.length, region },
        }),
      );
    });

  const taxonomy = Effect.tryPromise(async (signal) => {
    const url = new URL("/v2/ref/taxonomy/ebird?fmt=json", baseUrl);
    const response = await fetch(url, { signal });
    if (!response.ok) {
      throw new Error(`eBird taxonomy returned HTTP ${response.status}`);
    }
    const rows = decodeTaxonomy(await response.json());
    if (
      rows.length === 0 ||
      new Set(rows.map(({ speciesCode }) => speciesCode)).size !== rows.length
    ) {
      throw new Error("eBird taxonomy is empty or contains duplicate codes");
    }
    return rows;
  }).pipe(Effect.timeout("30 seconds"));

  return { recentNotable, taxonomy };
});

export class EBirdClient extends Context.Service<
  EBirdClient,
  Effect.Success<typeof make>
>()("@scrubjay/ebird/EBirdClient") {
  static readonly layer = Layer.effect(this, make);
}
