import { and, desc, eq, gt, or, sql } from "drizzle-orm";
import { Clock, Effect } from "effect";
import { Database } from "../db/Database.js";
import { lockActiveEBirdChannelRegions } from "../db/EBirdRegionLock.js";
import {
  deliveries,
  filteredSpecies,
  locations,
  observations,
  channelEBirdSubscriptions as subscriptions,
} from "../db/schema.js";
import { DISPATCH_WINDOW_MS } from "../dispatch/AlertQueue.js";
import { Taxonomy } from "./Taxonomy.js";

type Filter = typeof filteredSpecies.$inferSelect;

export const addChannelFilter = Effect.fn("Filters.add")(function* (
  channelId: string,
  { commonName, speciesCode }: { commonName: string; speciesCode: string },
) {
  const db = yield* Database;
  const rows = yield* db
    .insert(filteredSpecies)
    .values({ channelId, commonName, speciesCode })
    .onConflictDoNothing()
    .returning({ id: filteredSpecies.id });
  return rows.length > 0;
});

export const isChannelFilterable = Effect.fn("Filters.isChannelFilterable")(
  function* (channelId: string) {
    const db = yield* Database;
    const rows = yield* db
      .select({ channelId: subscriptions.channelId })
      .from(subscriptions)
      .where(
        and(
          eq(subscriptions.channelId, channelId),
          eq(subscriptions.active, true),
        ),
      )
      .limit(1);
    return rows.length > 0;
  },
);

export const findFilterSpecies = Effect.fn("Filters.findSpecies")(function* (
  value: string,
) {
  const speciesCode = value.trim().toLowerCase();
  if (!/^[a-z0-9-]{1,100}$/.test(speciesCode)) return undefined;
  const taxonomy = yield* Taxonomy;
  const taxon = taxonomy.entries().get(speciesCode);
  if (taxon) return taxon;

  const db = yield* Database;
  const [observed] = yield* db
    .select({
      commonName: observations.comName,
      speciesCode: observations.speciesCode,
    })
    .from(observations)
    .where(eq(observations.speciesCode, speciesCode))
    .orderBy(desc(observations.obsDt))
    .limit(1);
  return observed;
});

export const channelFilters = Effect.fn("Filters.list")(function* (
  channelId: string,
) {
  const db = yield* Database;
  const taxonomy = yield* Taxonomy;
  const rows = yield* db
    .select()
    .from(filteredSpecies)
    .where(eq(filteredSpecies.channelId, channelId));
  const catalog = taxonomy.entries();
  return rows
    .map((row) => {
      const taxon = row.speciesCode ? catalog.get(row.speciesCode) : undefined;
      return {
        ...row,
        category: taxon?.category,
        commonName: taxon?.commonName ?? row.commonName,
      };
    })
    .sort(
      (a, b) => a.commonName.localeCompare(b.commonName, "en") || a.id - b.id,
    );
});

const inSubscribedRegions = (channelId: string) =>
  and(
    eq(subscriptions.channelId, channelId),
    eq(subscriptions.active, true),
    eq(subscriptions.stateCode, locations.stateCode),
    or(
      eq(subscriptions.countyCode, "*"),
      eq(subscriptions.countyCode, locations.countyCode),
    ),
  );

export const removeChannelFilter = Effect.fn("Filters.remove")(function* (
  channelId: string,
  filter: Filter,
) {
  const db = yield* Database;
  return yield* db.transaction((tx) =>
    Effect.gen(function* () {
      yield* lockActiveEBirdChannelRegions(tx, channelId);
      const since = new Date(
        (yield* Clock.currentTimeMillis) - DISPATCH_WINDOW_MS,
      );
      const [removed] = yield* tx
        .delete(filteredSpecies)
        .where(
          and(
            eq(filteredSpecies.channelId, channelId),
            eq(filteredSpecies.id, filter.id),
          ),
        )
        .returning();
      if (!removed) return false;

      // Removing a filter resumes the feed without replaying matching observations.
      yield* tx
        .insert(deliveries)
        .select(
          tx
            .selectDistinct({
              alertId:
                sql<string>`${observations.speciesCode} || ':' || ${observations.subId}`.as(
                  "alert_id",
                ),
              channelId: sql<string>`${channelId}::text`.as("channel_id"),
              kind: sql<string>`'ebird'`.as("alert_kind"),
              status: sql<"suppressed">`'suppressed'`.as("status"),
            })
            .from(observations)
            .innerJoin(locations, eq(locations.id, observations.locId))
            .innerJoin(subscriptions, inSubscribedRegions(channelId))
            .where(
              and(
                gt(observations.createdAt, since),
                removed.speciesCode === null
                  ? eq(observations.comName, removed.commonName)
                  : eq(observations.speciesCode, removed.speciesCode),
              ),
            ),
        )
        .onConflictDoNothing();
      return true;
    }),
  );
});

export const recentChannelSpecies = Effect.fn("Filters.recentSpecies")(
  function* (channelId: string) {
    const db = yield* Database;
    const since = new Date((yield* Clock.currentTimeMillis) - 30 * 86_400_000);
    return yield* db
      .selectDistinctOn([observations.speciesCode], {
        commonName: observations.comName,
        observedAt: observations.obsDt,
        scientificName: observations.sciName,
        speciesCode: observations.speciesCode,
      })
      .from(observations)
      .innerJoin(locations, eq(locations.id, observations.locId))
      .innerJoin(subscriptions, inSubscribedRegions(channelId))
      .where(gt(observations.createdAt, since))
      .orderBy(observations.speciesCode, desc(observations.obsDt));
  },
);
