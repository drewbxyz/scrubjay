import type { EBirdObservation } from "@scrubjay/ebird";

// eBird can report separate evidence rows for one species on one checklist.
export function transformObservations(raw: readonly EBirdObservation[]) {
  const observations = new Map<string, Observation>();
  for (const row of raw) {
    const key = `${row.speciesCode}-${row.subId}`;
    let observation = observations.get(key);
    if (!observation) {
      observation = toObservation(row);
      observations.set(key, observation);
    }
    if (row.evidence === "A") observation.audioCount++;
    if (row.evidence === "P") observation.photoCount++;
    if (row.evidence === "V") observation.videoCount++;
    observation.presenceNoted ||= row.presenceNoted;
  }
  return [...observations.values()];
}

function toObservation(row: EBirdObservation) {
  return {
    audioCount: 0,
    comName: row.comName,
    hasComments: row.hasComments,
    howMany: row.howMany ?? 0,
    location: {
      county: row.subnational2Name,
      countyCode: row.subnational2Code,
      id: row.locId,
      isPrivate: row.locationPrivate,
      lat: row.lat,
      lng: row.lng,
      name: row.locName,
      state: row.subnational1Name,
      stateCode: row.subnational1Code,
    },
    locId: row.locId,
    obsDt: new Date(row.obsDt),
    obsReviewed: row.obsReviewed,
    obsValid: row.obsValid,
    photoCount: 0,
    presenceNoted: row.presenceNoted,
    sciName: row.sciName,
    speciesCode: row.speciesCode,
    subId: row.subId,
    videoCount: 0,
  };
}

export type Observation = ReturnType<typeof toObservation>;
