import type { Discord } from "dfx";
import { Array as Arr } from "effect";

import type { PendingEBirdAlert } from "./AlertQueue.js";

const TAXON_FOOTER_PREFIX = "eBird taxon: ";

export function alertSpeciesCode(footer: string | undefined) {
  if (!footer?.startsWith(TAXON_FOOTER_PREFIX)) return undefined;
  const code = footer.slice(TAXON_FOOTER_PREFIX.length);
  return /^[a-z0-9-]+$/.test(code) ? code : undefined;
}

const reportTime = new Intl.DateTimeFormat("en-US", {
  day: "numeric",
  hour: "numeric",
  hour12: true,
  minute: "2-digit",
  month: "numeric",
  year: "numeric",
});

export function groupEBirdAlerts<Alert extends PendingEBirdAlert>(
  pending: readonly Alert[],
) {
  return Object.values(
    Arr.groupBy(
      pending,
      (alert) => `${alert.channelId}:${alert.speciesCode}:${alert.locId}`,
    ),
  );
}

export function buildEBirdAlertEmbed(
  alerts: Arr.NonEmptyArray<PendingEBirdAlert>,
): Discord.RichEmbed {
  const [first] = alerts;
  let latestReport = first.obsDt;
  let photos = 0;
  let audio = 0;
  let videos = 0;
  for (const alert of alerts) {
    if (alert.obsDt > latestReport) latestReport = alert.obsDt;
    photos += alert.photoCount;
    audio += alert.audioCount;
    videos += alert.videoCount;
  }
  const confirmed = first.recentlyConfirmed;

  let locationText = `Reported at ${
    first.isPrivate
      ? "a private location"
      : `[${first.locationName}](https://ebird.org/hotspot/${first.locId})`
  }`;

  if (
    !first.isPrivate &&
    Math.abs(first.lat) <= 90 &&
    Math.abs(first.lng) <= 180
  ) {
    const directions = new URL("https://www.google.com/maps/dir/");
    directions.searchParams.set("api", "1");
    directions.searchParams.set("destination", `${first.lat},${first.lng}`);
    locationText += ` · [Get directions](${directions})`;
  }

  let reportText = `👥 ${alerts.length} new report(s); ${
    confirmed
      ? "confirmed at location in the last week"
      : "unconfirmed at location in the last week"
  }`;

  const mediaTexts: string[] = [];
  if (photos > 0) mediaTexts.push(`📷 ${photos} photo(s)`);
  if (audio > 0) mediaTexts.push(`🔊 ${audio} audio`);
  if (videos > 0) mediaTexts.push(`🎥 ${videos} video(s)`);

  if (mediaTexts.length > 0) {
    reportText += `\n${mediaTexts.join(" • ")}`;
  }

  return {
    color: confirmed ? 0x2ecc71 : 0xf1c40f,
    description: `${locationText}\nLatest report: ${reportTime.format(latestReport)}`,
    fields: [{ name: "Details", value: reportText }],
    footer: { text: `${TAXON_FOOTER_PREFIX}${first.speciesCode}` },
    title: `${first.comName} - ${first.county}`,
    url: `https://ebird.org/checklist/${first.subId}`,
  };
}
