import type { EBirdObservation } from "@scrubjay/ebird";

// eBird can report separate evidence rows for one species on one checklist.
export function transformObservations(raw: readonly EBirdObservation[]) {
  const reduced = raw.reduce((acc, row) => {
    const key = `${row.speciesCode}-${row.subId}`;
    const existing = acc.get(key);

    if (existing) {
      existing.audioCount += row.evidence === "A" ? 1 : 0;
      existing.photoCount += row.evidence === "P" ? 1 : 0;
      existing.videoCount += row.evidence === "V" ? 1 : 0;
      existing.presenceNoted = existing.presenceNoted || row.presenceNoted;
    } else {
      acc.set(key, toObservation(row));
    }

    return acc;
  }, new Map<string, ReturnType<typeof toObservation>>());
  return Array.from(reduced.values());
}

function toObservation(row: EBirdObservation) {
  return {
    audioCount: row.evidence === "A" ? 1 : 0,
    comName: row.comName,
    county: row.subnational2Name,
    countyCode: row.subnational2Code,
    hasComments: row.hasComments,
    howMany: row.howMany ?? 0,
    isPrivate: row.locationPrivate,
    lat: row.lat,
    lng: row.lng,
    locationName: row.locName,
    locId: row.locId,
    obsDt: new Date(row.obsDt),
    obsReviewed: row.obsReviewed,
    obsValid: row.obsValid,
    photoCount: row.evidence === "P" ? 1 : 0,
    presenceNoted: row.presenceNoted,
    sciName: row.sciName,
    speciesCode: row.speciesCode,
    state: row.subnational1Name,
    stateCode: row.subnational1Code,
    subId: row.subId,
    videoCount: row.evidence === "V" ? 1 : 0,
  };
}

export type Observation = ReturnType<typeof toObservation>;
