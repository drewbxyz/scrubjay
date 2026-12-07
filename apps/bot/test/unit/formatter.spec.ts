import { expect, it } from "vitest";
import type { PendingEBirdAlert } from "../../src/dispatch/AlertQueue.ts";
import {
  buildEBirdAlertEmbed,
  groupEBirdAlerts,
} from "../../src/dispatch/EBirdAlertFormatter.ts";

it("groups alerts by channel, species, and location while keeping private locations private", () => {
  const alert: PendingEBirdAlert = {
    audioCount: 1,
    channelId: "CH1",
    comName: "Vermilion Flycatcher",
    county: "Santa Clara",
    createdAt: new Date("2026-07-07T12:01:00Z"),
    howMany: 1,
    isPrivate: false,
    lat: 37.3,
    lng: -122,
    locationName: "Test Hotspot",
    locId: "L001",
    obsDt: new Date("2026-07-07T12:00:00Z"),
    photoCount: 2,
    recentlyConfirmed: true,
    sciName: "Pyrocephalus rubinus",
    speciesCode: "verfly",
    state: "California",
    subId: "S001",
    videoCount: 3,
  };
  const later = { ...alert, subId: "S002" };
  const otherChannel = { ...alert, channelId: "CH2" };
  const privateAlert = {
    ...alert,
    audioCount: 0,
    isPrivate: true,
    lat: 38.2,
    lng: -121.9,
    locId: "L002",
    photoCount: 0,
    recentlyConfirmed: false,
    videoCount: 0,
  };

  const groups = groupEBirdAlerts([alert, later, otherChannel, privateAlert]);
  expect(groups).toEqual([[alert, later], [otherChannel], [privateAlert]]);
  const [grouped, , privateLocation] = groups.map(buildEBirdAlertEmbed);
  expect(grouped).toMatchObject({
    color: 0x2ecc71,
    description: expect.stringContaining(
      "Reported at [Test Hotspot](https://ebird.org/hotspot/L001)",
    ),
    fields: [
      {
        name: "Details",
        value:
          "👥 2 new report(s); confirmed at location in the last week\n📷 4 photo(s) • 🔊 2 audio • 🎥 6 video(s)",
      },
    ],
    footer: { text: "eBird taxon: verfly" },
    title: "Vermilion Flycatcher - Santa Clara",
    url: "https://ebird.org/checklist/S001",
  });
  expect(privateLocation?.description).not.toContain("Get directions");
  expect(privateLocation).toMatchObject({
    color: 0xf1c40f,
    description: expect.stringMatching(/^Reported at a private location\n/),
    fields: [
      {
        name: "Details",
        value: "👥 1 new report(s); unconfirmed at location in the last week",
      },
    ],
  });
});
