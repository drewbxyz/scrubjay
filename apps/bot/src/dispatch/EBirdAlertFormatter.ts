import type { Discord } from "dfx";

import type { PendingEBirdAlert } from "./AlertQueue.js";

type AlertGroup = [PendingEBirdAlert, ...PendingEBirdAlert[]];

export type DispatchPlan = {
  alerts: AlertGroup;
  channelId: string;
  message: Discord.MessageCreateRequest;
};

/**
 * Build one Discord embed per channel, species, and location group.
 */
export function planEBirdAlerts(
  pending: readonly PendingEBirdAlert[],
): DispatchPlan[] {
  const groups = new Map<string, AlertGroup>();
  for (const alert of pending) {
    const key = `${alert.channelId}:${alert.speciesCode}:${alert.locId}`;
    const group = groups.get(key);
    if (group) {
      group.push(alert);
    } else {
      groups.set(key, [alert]);
    }
  }

  return Array.from(groups.values(), (alerts) => ({
    alerts,
    channelId: alerts[0].channelId,
    message: { embeds: [buildEBirdAlertEmbed(alerts)] },
  }));
}

function aggregateStats(alerts: AlertGroup) {
  return alerts.reduce(
    (acc, alert) => {
      acc.totalReports += 1;
      acc.totalPhotos += alert.photoCount;
      acc.totalVideos += alert.videoCount;
      acc.totalAudio += alert.audioCount;
      acc.latestReport =
        alert.obsDt > acc.latestReport ? alert.obsDt : acc.latestReport;
      return acc;
    },
    {
      latestReport: alerts[0].obsDt,
      totalAudio: 0,
      totalPhotos: 0,
      totalReports: 0,
      totalVideos: 0,
    },
  );
}

function buildEBirdAlertEmbed(alerts: AlertGroup): Discord.RichEmbed {
  const stats = aggregateStats(alerts);
  const confirmed = alerts[0].recentlyConfirmed;

  const locationText = `Reported at ${
    alerts[0].isPrivate
      ? "a private location"
      : `[${alerts[0].locationName}](https://ebird.org/hotspot/${alerts[0].locId})`
  }`;

  let reportText = `👥 ${stats.totalReports} new report(s); ${
    confirmed
      ? "confirmed at location in the last week"
      : "unconfirmed at location in the last week"
  }`;

  const mediaTexts: string[] = [];
  if (stats.totalPhotos > 0)
    mediaTexts.push(`📷 ${stats.totalPhotos} photo(s)`);
  if (stats.totalAudio > 0) mediaTexts.push(`🔊 ${stats.totalAudio} audio`);
  if (stats.totalVideos > 0)
    mediaTexts.push(`🎥 ${stats.totalVideos} video(s)`);

  if (mediaTexts.length > 0) {
    reportText += `\n${mediaTexts.join(" • ")}`;
  }

  return {
    color: confirmed ? 0x2ecc71 : 0xf1c40f,
    description: `${locationText}\nLatest report: ${stats.latestReport.toLocaleString(
      "en-US",
      {
        day: "numeric",
        hour: "numeric",
        hour12: true,
        minute: "2-digit",
        month: "numeric",
        year: "numeric",
      },
    )}`,
    fields: [{ name: "Details", value: reportText }],
    title: `${alerts[0].comName} - ${alerts[0].county}`,
    url: `https://ebird.org/checklist/${alerts[0].subId}`,
  };
}
