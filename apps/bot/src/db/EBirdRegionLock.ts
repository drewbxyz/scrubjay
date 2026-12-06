import { and, eq, sql } from "drizzle-orm";
import { Effect } from "effect";
import type { Database } from "./Database.js";
import { channelEBirdSubscriptions as subscriptions } from "./schema.js";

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

export const lockActiveEBirdChannelRegions = Effect.fnUntraced(function* (
  db: Pick<Database["Service"], "execute" | "select">,
  channelId: string,
) {
  yield* db.execute(lockEBirdChannel(channelId));
  const { stateCode } = subscriptions;
  const regions = yield* db
    .select({ stateCode })
    .from(subscriptions)
    .where(
      and(
        eq(subscriptions.channelId, channelId),
        eq(subscriptions.active, true),
      ),
    )
    .groupBy(stateCode)
    // Keep lock acquisition ordered across channels.
    .orderBy(sql`hashtext(${stateCode})`);
  for (const region of regions) {
    yield* db.execute(lockEBirdRegion(region.stateCode));
  }
});
