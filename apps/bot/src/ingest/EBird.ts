import { EBirdObservation } from "@scrubjay/ebird";
import { Config, Effect, Redacted, Schema } from "effect";

const decodeObservation = Schema.decodeUnknownEffect(EBirdObservation);

export const makeFetcher = Effect.gen(function* () {
  const baseUrl = yield* Config.String("EBIRD_BASE_URL").pipe(
    Config.withDefault("https://api.ebird.org/"),
  );
  const token = yield* Config.Redacted("EBIRD_TOKEN");

  return (region: string) =>
    Effect.gen(function* () {
      const data = yield* Effect.tryPromise(async (signal) => {
        const url = new URL(
          `/v2/data/obs/${encodeURIComponent(region)}/recent/notable?back=7&detail=full`,
          baseUrl,
        );
        const response = await fetch(url, {
          headers: { "X-eBirdApiToken": Redacted.value(token) },
          signal,
        });
        if (!response.ok) {
          throw new Error(
            `eBird API returned ${response.status} ${response.statusText}`,
          );
        }
        const payload: unknown = await response.json();
        if (!Array.isArray(payload)) {
          throw new Error("eBird API returned a non-array payload");
        }
        return payload as readonly unknown[];
      }).pipe(
        Effect.timeout("10 seconds"),
        Effect.withSpan("eBird fetch notable observations", {
          attributes: { region },
          kind: "client",
        }),
      );

      const observations: EBirdObservation[] = [];
      for (const [index, row] of data.entries()) {
        const result = yield* Effect.result(decodeObservation(row));
        if (result._tag === "Success") {
          observations.push(result.success);
        } else {
          yield* Effect.logWarning("Skipping malformed eBird observation", {
            error: result.failure.message,
            index,
            region,
          });
        }
      }
      return observations;
    });
});
