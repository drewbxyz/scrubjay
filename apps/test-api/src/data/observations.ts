import type { EBirdObservation } from "@scrubjay/ebird";
import catalog from "@scrubjay/ebird/us-regions.json" with { type: "json" };
import { species } from "./species.ts";

export type ObservationPayload = typeof EBirdObservation.Encoded;

const california = catalog.states.find(({ code }) => code === "US-CA");
if (!california)
  throw new Error("Missing California in the eBird region catalog");
const { code: stateCode, name: stateName } = california;
const locations = {
  goldenGate: {
    lat: 37.7694,
    lng: -122.4862,
    locationPrivate: false,
    locId: "L1234567",
    locName: "Golden Gate Park",
    subnational2Code: "US-CA-075",
    subnational2Name: "San Francisco",
  },
  montereyBay: {
    lat: 36.6002,
    lng: -121.8947,
    locationPrivate: false,
    locId: "L5678901",
    locName: "Monterey Bay",
    subnational2Code: "US-CA-053",
    subnational2Name: "Monterey",
  },
  privateLocation: {
    lat: 37.75,
    lng: -122.45,
    locationPrivate: true,
    locId: "L7654321",
    locName: "San Francisco yard",
    subnational2Code: "US-CA-075",
    subnational2Name: "San Francisco",
  },
};

export const observationRegions = new Set([
  "US",
  stateCode,
  ...Object.keys(california.counties),
  ...Object.values(locations).map(({ locId }) => locId),
]);

export const dayMs = 24 * 60 * 60 * 1000;
const hourMs = 60 * 60 * 1000;
const dateFormat = new Intl.DateTimeFormat("sv-SE", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Los_Angeles",
});

function checklist(
  id: number,
  location: keyof typeof locations,
  observedAt: number,
) {
  return (
    rowId: number,
    speciesCode: keyof typeof species,
    fields: Pick<ObservationPayload, "evidence" | "howMany"> &
      Partial<Pick<ObservationPayload, "obsReviewed" | "obsValid">> = {},
  ) => {
    const payload: ObservationPayload = {
      ...locations[location],
      ...species[speciesCode],
      checklistId: `CL${id}`,
      countryCode: "US",
      countryName: "United States",
      hasComments: fields.evidence != null,
      hasRichMedia: fields.evidence != null,
      isChecklistReviewed: fields.obsReviewed ?? true,
      obsDt: dateFormat.format(observedAt),
      obsId: `OBS${rowId}`,
      obsReviewed: true,
      obsValid: true,
      presenceNoted: fields.howMany === undefined,
      speciesCode,
      subId: `S${id}`,
      subnational1Code: stateCode,
      subnational1Name: stateName,
      ...fields,
    };
    return { observedAt, payload };
  };
}

export function createSnapshots(now: number) {
  const mixed = checklist(100000001, "goldenGate", now - hourMs);
  const second = checklist(100000002, "montereyBay", now - 2 * hourMs);
  const presenceOnly = checklist(100000003, "privateLocation", now - 3 * dayMs);
  const provisional = checklist(100000004, "montereyBay", now - hourMs);
  const fresh = checklist(100000005, "montereyBay", now - hourMs / 2);

  const baseline = [
    mixed(1001, "rettro", { evidence: "P", howMany: 1 }),
    mixed(1002, "rettro", { evidence: "P", howMany: 1 }),
    mixed(1003, "rettro", { evidence: "A" }),
    mixed(1004, "rettro", { evidence: "V", howMany: 1 }),
    mixed(1005, "snoowl1", { howMany: 1 }),
    second(2001, "rettro", { evidence: null, howMany: 2 }),
    presenceOnly(3001, "grgowl"),
    provisional(4001, "gyrfal", {
      evidence: "P",
      howMany: 1,
      obsReviewed: false,
      obsValid: false,
    }),
  ];
  const updated = [
    ...baseline,
    mixed(1006, "rettro", { evidence: "P", howMany: 1 }),
    fresh(5001, "layalb", { evidence: "V", howMany: 1 }),
  ];
  const malformed = mixed(1007, "rettro", { evidence: "P", howMany: 1 });
  return {
    baseline,
    malformed: [
      ...updated,
      { ...malformed, payload: { ...malformed.payload, obsDt: "invalid" } },
    ],
    updated,
  };
}
