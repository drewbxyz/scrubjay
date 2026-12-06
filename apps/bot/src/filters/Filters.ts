import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../db/Database.js";
import { channelEBirdSubscriptions, filteredSpecies } from "../db/schema.js";

export const addChannelFilter = Effect.fn("Filters.add")(function* (
  channelId: string,
  commonName: string,
) {
  const db = yield* Database;
  const rows = yield* db
    .insert(filteredSpecies)
    .values({ channelId, commonName })
    .onConflictDoNothing()
    .returning({ channelId: filteredSpecies.channelId });
  return rows.length > 0;
});

export const isChannelFilterable = Effect.fn("Filters.isChannelFilterable")(
  function* (channelId: string) {
    const db = yield* Database;
    const rows = yield* db
      .select({ channelId: channelEBirdSubscriptions.channelId })
      .from(channelEBirdSubscriptions)
      .where(eq(channelEBirdSubscriptions.channelId, channelId))
      .limit(1);
    return rows.length > 0;
  },
);
