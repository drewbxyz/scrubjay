import { Effect } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import moment from "moment-timezone";
import { hotspots } from "../data/hotspots.ts";
import { regions } from "../data/regions.ts";
import { species } from "../data/species.ts";

export interface eBirdObservation {
  speciesCode: string;
  comName: string;
  sciName: string;
  locId: string;
  locName: string;
  obsDt: string;
  howMany: number;
  lat: number;
  lng: number;
  obsValid: boolean;
  obsReviewed: boolean;
  locationPrivate: boolean;
  subId: string;
  countryCode: string;
  countryName: string;
  subnational1Code: string;
  subnational1Name: string;
  subnational2Code: string;
  subnational2Name: string;
  firstName: string;
  lastName: string;
  userDisplayName: string;
  obsId: string;
  checklistId: string;
  presenceNoted: boolean;
  hasRichMedia: boolean;
  hasComments: boolean;
  evidence: "P" | "A" | "V" | null;
  exoticsCategory: string | null;
  isChecklistReviewed: boolean;
}

type Location = {
  locId: string;
  locName: string;
  lat: number;
  lng: number;
};

function generateRandomObservation(
  regionCode: keyof typeof regions,
  locationPool: Location[],
  hotspot: Location | undefined,
  daysBack: number,
): eBirdObservation {
  const region = regions[regionCode];
  const randomSpecies = species[Math.floor(Math.random() * species.length)];
  const randomSubregion = Object.keys(region.counties)[
    Math.floor(Math.random() * Object.keys(region.counties).length)
  ];

  if (!randomSpecies || !randomSubregion) {
    throw new Error("Unable to generate observation data");
  }

  let hotspotData: Location;

  if (hotspot) {
    hotspotData = hotspot;
  } else {
    const shouldReuseLocation = Math.random() < 0.8;
    if (shouldReuseLocation && locationPool.length > 0) {
      const randomLocation =
        locationPool[Math.floor(Math.random() * locationPool.length)];
      // biome-ignore lint/style/noNonNullAssertion: We know it exists because we checked length > 0
      hotspotData = randomLocation!;
    } else {
      hotspotData = {
        lat: 37.7749 + (Math.random() - 0.5) * 0.1,
        lng: -122.4194 + (Math.random() - 0.5) * 0.1,
        locId: crypto.randomUUID(),
        locName: `Random Location ${Math.floor(Math.random() * 1000)}`,
      };

      locationPool.push(hotspotData);
    }
  }

  const obsDt = moment()
    .subtract(Math.floor(Math.random() * daysBack), "days")
    .format("YYYY-MM-DD HH:mm:ss");

  return {
    checklistId: crypto.randomUUID(),
    comName: randomSpecies.comName,
    countryCode: "US",
    countryName: "United States",
    evidence:
      Math.random() > 0.9
        ? (["P", "A", "V"][Math.floor(Math.random() * 3)] as "P" | "A" | "V")
        : null,
    exoticsCategory: null,
    firstName: "John",
    hasComments: Math.random() > 0.7,
    hasRichMedia: Math.random() > 0.8,
    howMany: Math.floor(Math.random() * 10) + 1,
    isChecklistReviewed: Math.random() > 0.2,
    lastName: "Doe",
    lat: hotspotData.lat,
    lng: hotspotData.lng,
    locationPrivate: false,
    locId: hotspotData.locId,
    locName: hotspotData.locName,
    obsDt,
    obsId: crypto.randomUUID(),
    obsReviewed: Math.random() > 0.3,
    obsValid: true,
    presenceNoted: true,
    sciName: randomSpecies.sciName,
    speciesCode: randomSpecies.speciesCode,
    subId: crypto.randomUUID(),
    subnational1Code: region.code,
    subnational1Name: region.name,
    subnational2Code:
      region.counties[randomSubregion as keyof typeof region.counties],
    subnational2Name: randomSubregion,
    userDisplayName: "John Doe",
  };
}

function isKnownRegion(regionCode: string): regionCode is keyof typeof regions {
  return Object.hasOwn(regions, regionCode);
}

export function createNotableObservationsHandler() {
  const notableObservations = new Map<string, eBirdObservation[]>();
  const locationPools = new Map<string, Location[]>(
    Object.entries(hotspots).map(([regionCode, locations]) => [
      regionCode,
      [...locations],
    ]),
  );

  return Effect.gen(function* () {
    const { regionCode } = yield* HttpRouter.params;
    const { maxResults, includeProvisional, hotspot, back } =
      yield* HttpServerRequest.ParsedSearchParams;

    if (!regionCode) {
      return HttpServerResponse.jsonUnsafe(
        { error: "Region code is required" },
        { status: 400 },
      );
    }

    if (!isKnownRegion(regionCode)) {
      return HttpServerResponse.jsonUnsafe(
        { error: "Region not found" },
        { status: 404 },
      );
    }

    const locationPool = locationPools.get(regionCode) ?? [];
    locationPools.set(regionCode, locationPool);
    const regionHotspots = hotspots[regionCode] ?? [];
    const maxResultsNum = Math.min(
      parseInt(String(maxResults), 10) || 50,
      10000,
    );
    const includeProv = includeProvisional === "true";
    const hotspotOnly = hotspot === "true";
    const daysBack = parseInt(String(back), 10) || 7;

    // Filter existing observations to only include those within the time window
    const cutoffDate = moment().subtract(daysBack, "days");
    const existingNotable = (notableObservations.get(regionCode) ?? []).filter(
      (obs) => moment(obs.obsDt).isAfter(cutoffDate),
    );

    const newNotableObservations: eBirdObservation[] = [];

    // Generate more observations (up to 10, or maxResultsNum if less)
    const numToGenerate = Math.min(maxResultsNum, 10);
    for (let i = 0; i < numToGenerate; i++) {
      const hotspotData = hotspotOnly
        ? regionHotspots[Math.floor(Math.random() * regionHotspots.length)]
        : undefined;

      const obs = generateRandomObservation(
        regionCode,
        locationPool,
        hotspotData,
        daysBack,
      );
      obs.obsReviewed = true;
      obs.evidence =
        Math.random() > 0.5
          ? (["P", "A", "V"][Math.floor(Math.random() * 3)] as "P" | "A" | "V")
          : null;

      if (includeProv || obs.obsReviewed) {
        newNotableObservations.push(obs);
      }
    }

    const observations = [...existingNotable, ...newNotableObservations].slice(
      -maxResultsNum,
    );
    notableObservations.set(regionCode, observations);
    return HttpServerResponse.jsonUnsafe(observations);
  });
}
