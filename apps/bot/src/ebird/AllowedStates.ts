import { Config, Option, Schema } from "effect";

export const isAllowedEBirdState = Config.schema(
  Schema.String.check(
    Schema.isPattern(
      /^\s*[a-z]{2}-[a-z0-9]+(?:\s*,\s*[a-z]{2}-[a-z0-9]+)*\s*$/i,
    ),
  ),
  "EBIRD_ALLOWED_STATES",
).pipe(
  Config.option,
  Config.map((configured) => {
    const states = Option.map(
      configured,
      (value) =>
        new Set(value.split(",").map((code) => code.trim().toUpperCase())),
    );
    return (stateCode: string) =>
      Option.isNone(states) || states.value.has(stateCode);
  }),
);
