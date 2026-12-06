import { Clock, Effect } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import {
  createSnapshots,
  dayMs,
  type ObservationPayload,
  observationRegions,
} from "../data/observations.ts";

function simpleObservation({
  comName,
  howMany,
  lat,
  lng,
  locationPrivate,
  locId,
  locName,
  obsDt,
  obsReviewed,
  obsValid,
  sciName,
  speciesCode,
  subId,
}: ObservationPayload) {
  return {
    comName,
    howMany,
    lat,
    lng,
    locationPrivate,
    locId,
    locName,
    obsDt,
    obsReviewed,
    obsValid,
    sciName,
    speciesCode,
    subId,
  };
}

function parseLimit(
  value: string | string[] | undefined,
  defaultValue: number,
  maximum: number,
) {
  if (value === undefined) return defaultValue;
  if (typeof value !== "string" || !/^\d+$/.test(value)) return undefined;
  const number = Number(value);
  return number >= 1 && number <= maximum ? number : undefined;
}

export const makeObservationRoutes = Effect.gen(function* () {
  const snapshots = createSnapshots(yield* Clock.currentTimeMillis);
  let activeSnapshot = snapshots.baseline;

  const selectSnapshot = Effect.gen(function* () {
    const { snapshot } = yield* HttpRouter.params;
    if (
      snapshot !== "baseline" &&
      snapshot !== "updated" &&
      snapshot !== "malformed"
    ) {
      return HttpServerResponse.jsonUnsafe(
        { error: "Snapshot not found" },
        { status: 404 },
      );
    }

    activeSnapshot = snapshots[snapshot];
    return HttpServerResponse.jsonUnsafe({ snapshot });
  });

  const recentNotable = Effect.gen(function* () {
    const { regionCode } = yield* HttpRouter.params;
    const { back, detail, hotspot, includeProvisional, maxResults } =
      yield* HttpServerRequest.ParsedSearchParams;

    if (!regionCode || !observationRegions.has(regionCode)) {
      return HttpServerResponse.jsonUnsafe(
        { error: "Region not found" },
        { status: 404 },
      );
    }

    const daysBack = parseLimit(back, 14, 30);
    const limit = parseLimit(maxResults, 10_000, 10_000);
    if (
      daysBack === undefined ||
      limit === undefined ||
      (detail !== undefined && detail !== "full" && detail !== "simple") ||
      [hotspot, includeProvisional].some(
        (value) => value !== undefined && value !== "true" && value !== "false",
      )
    ) {
      return HttpServerResponse.jsonUnsafe(
        { error: "Invalid observation query parameters" },
        { status: 400 },
      );
    }

    const cutoff = (yield* Clock.currentTimeMillis) - daysBack * dayMs;
    const results = activeSnapshot
      .filter(
        ({ observedAt, payload }) =>
          observedAt >= cutoff &&
          [
            payload.countryCode,
            payload.subnational1Code,
            payload.subnational2Code,
            payload.locId,
          ].includes(regionCode) &&
          (hotspot !== "true" || !payload.locationPrivate) &&
          (includeProvisional === "true" || payload.obsReviewed),
      )
      .sort((left, right) => right.observedAt - left.observedAt)
      .slice(0, limit)
      .map(({ payload }) =>
        detail === "full" ? payload : simpleObservation(payload),
      );

    return HttpServerResponse.jsonUnsafe(results);
  });

  return { recentNotable, selectSnapshot };
});
