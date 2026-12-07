import { and, eq, isNull, or, type SQL, sql } from "drizzle-orm";
import { filterMatchesObservation } from "../filters/FilterMatch.js";
import type { Database } from "./Database.js";
import {
  channelEBirdSubscriptions,
  deliveries,
  filteredSpecies,
  locations,
  observations,
} from "./schema.js";

export const alertId = sql<string>`${observations.speciesCode} || ':' || ${observations.subId}`;
export const activeChannelSubscriptions = (channelId: string) =>
  and(
    eq(channelEBirdSubscriptions.channelId, channelId),
    eq(channelEBirdSubscriptions.active, true),
  );
export const subscriptionMatch = and(
  eq(channelEBirdSubscriptions.active, true),
  eq(channelEBirdSubscriptions.stateCode, locations.stateCode),
  or(
    eq(channelEBirdSubscriptions.countyCode, locations.countyCode),
    eq(channelEBirdSubscriptions.countyCode, "*"),
  ),
);
export const deliveryMatch = and(
  eq(deliveries.kind, "ebird"),
  eq(deliveries.alertId, alertId),
  eq(deliveries.channelId, channelEBirdSubscriptions.channelId),
);

const suppressedDelivery = (
  channel: string | typeof channelEBirdSubscriptions.channelId,
) => ({
  alertId: alertId.as("alert_id"),
  channelId:
    typeof channel === "string"
      ? sql<string>`${channel}::text`.as("channel_id")
      : channel,
  kind: sql<string>`'ebird'`.as("alert_kind"),
  status: sql<"suppressed">`'suppressed'`.as("status"),
});

// A new subscription backfills its channel directly. For existing coverage,
// overlapping state and county subscriptions must produce one row per channel.
export function suppressObservationHistory(
  tx: Database["Service"],
  where: SQL | undefined,
  newlySubscribedChannel?: string,
) {
  const fields = suppressedDelivery(
    newlySubscribedChannel ?? channelEBirdSubscriptions.channelId,
  );
  const selection =
    newlySubscribedChannel === undefined
      ? tx.selectDistinct(fields)
      : tx.select(fields);
  const located = selection
    .from(observations)
    .innerJoin(locations, eq(locations.id, observations.locId));
  const matches =
    newlySubscribedChannel === undefined
      ? located
          .innerJoin(channelEBirdSubscriptions, subscriptionMatch)
          .where(where)
      : located
          .leftJoin(
            filteredSpecies,
            filterMatchesObservation(newlySubscribedChannel),
          )
          .where(and(where, isNull(filteredSpecies.channelId)));
  return tx.insert(deliveries).select(matches).onConflictDoNothing();
}
