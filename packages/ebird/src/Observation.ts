import { Effect, Schema } from "effect";

const optionalName = Schema.String.pipe(
  Schema.withDecodingDefaultKey(Effect.succeed("")),
);

export const EBirdObservation = Schema.Struct({
  checklistId: Schema.String,
  comName: Schema.String,
  countryCode: Schema.String,
  countryName: Schema.String,
  evidence: Schema.optionalKey(Schema.NullOr(Schema.Literals(["P", "A", "V"]))),
  exoticsCategory: Schema.optionalKey(Schema.NullOr(Schema.String)),
  firstName: optionalName,
  hasComments: Schema.Boolean,
  hasRichMedia: Schema.Boolean,
  howMany: Schema.optionalKey(
    Schema.Int.check(Schema.isBetween({ maximum: 2_147_483_647, minimum: 0 })),
  ),
  isChecklistReviewed: Schema.optionalKey(Schema.Boolean),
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

export type EBirdObservation = typeof EBirdObservation.Type;
