import { Config, Effect, Redacted, Schema } from "effect";

const optionalName = Schema.String.pipe(
  Schema.withDecodingDefaultKey(Effect.succeed("")),
);

const Observation = Schema.Struct({
  checklistId: Schema.String,
  comName: Schema.String,
  countryCode: Schema.String,
  countryName: Schema.String,
  evidence: Schema.optionalKey(Schema.NullOr(Schema.Literals(["P", "A", "V"]))),
  firstName: optionalName,
  hasComments: Schema.Boolean,
  hasRichMedia: Schema.Boolean,
  howMany: Schema.optionalKey(
    Schema.Int.check(Schema.isBetween({ maximum: 2_147_483_647, minimum: 0 })),
  ),
  lastName: optionalName,
  lat: Schema.Number.check(Schema.isFinite()),
  lng: Schema.Number.check(Schema.isFinite()),
  locationPrivate: Schema.Boolean,
  locId: Schema.String,
  locName: Schema.String,
  obsDt: Schema.String.check(
    Schema.makeFilter((value) =>
      Number.isNaN(Date.parse(value))
        ? "Unparseable observation date"
        : undefined,
    ),
  ),
  obsId: Schema.String,
  obsReviewed: Schema.Boolean,
  obsValid: Schema.Boolean,
  presenceNoted: Schema.Boolean,
  sciName: Schema.String,
  speciesCode: Schema.String,
  subId: Schema.String,
  subnational1Code: Schema.String,
  subnational1Name: Schema.String,
  subnational2Code: Schema.String,
  subnational2Name: Schema.String,
  userDisplayName: optionalName,
});

export type EBirdObservation = typeof Observation.Type;

const decodeObservation = Schema.decodeUnknownEffect(Observation);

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
