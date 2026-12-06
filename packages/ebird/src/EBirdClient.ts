import {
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

const make = Effect.gen(function* () {
  const baseUrl = yield* Config.String("EBIRD_BASE_URL").pipe(
    Config.withDefault("https://api.ebird.org/"),
  );
  const token = yield* Config.Redacted("EBIRD_TOKEN");

  const recentNotable = (region: string) =>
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

      return data.map((input) =>
        Result.mapError(decodeObservation(input), (error) => ({
          error,
          input,
        })),
      );
    });

  return { recentNotable };
});

export class EBirdClient extends Context.Service<
  EBirdClient,
  Effect.Success<typeof make>
>()("@scrubjay/ebird/EBirdClient") {
  static readonly layer = Layer.effect(this, make);
}
