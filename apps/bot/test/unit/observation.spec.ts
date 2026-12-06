import { expect, it } from "vitest";
import { transformObservations } from "../../src/ingest/Observation.ts";
import { observation } from "../support/ebird.ts";

it("consolidates evidence for a species on a checklist and retains other species", () => {
  const bird = {
    ...observation("checklist"),
    firstName: "",
    lastName: "",
    userDisplayName: "",
  };
  expect(
    transformObservations([
      { ...bird, evidence: "A", presenceNoted: false },
      { ...bird, evidence: "P" },
      { ...bird, evidence: "P" },
      { ...bird, evidence: "V", speciesCode: "other" },
    ]),
  ).toEqual([
    expect.objectContaining({
      audioCount: 1,
      photoCount: 2,
      presenceNoted: true,
      speciesCode: "verfly",
      videoCount: 0,
    }),
    expect.objectContaining({ speciesCode: "other", videoCount: 1 }),
  ]);
});
