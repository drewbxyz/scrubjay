import { sql } from "drizzle-orm";

const ebirdRegionNamespace = 727_002;
const ebirdChannelNamespace = 727_003;

// Serialize a state's subscription changes with its observation baseline.
export function lockEBirdRegion(region: string) {
  return sql`SELECT pg_advisory_xact_lock(${ebirdRegionNamespace}, hashtext(${region}))`;
}

// Acquire this before region locks when adding or deactivating subscriptions.
// Deactivation must see every region the channel could have activated.
export function lockEBirdChannel(channelId: string) {
  return sql`SELECT pg_advisory_xact_lock(${ebirdChannelNamespace}, hashtext(${channelId}))`;
}
