import { and, eq, gt, isNull, ne, notExists, or, sql } from "drizzle-orm";
import { Data, Effect } from "effect";
import { Database } from "../db/Database.js";
import { lockEBirdChannel, lockEBirdRegion } from "../db/EBirdRegionLock.js";
import {
  deliveries,
  filteredSpecies,
  initializedEBirdRegions,
  locations,
  observations,
  channelEBirdSubscriptions as subscriptions,
} from "../db/schema.js";
import { isAllowedEBirdState } from "../ebird/AllowedStates.js";

const REGION_PATTERN = /^[A-Z]{2}(-[A-Z0-9]+){1,2}$/;
const BACKFILL_WINDOW_MS = 8 * 24 * 60 * 60 * 1000;
export const PAGE_SIZE = 10;

type SubscriptionKey = Pick<
  typeof subscriptions.$inferSelect,
  "channelId" | "stateCode" | "countyCode"
>;

export class InvalidRegionError extends Data.TaggedError("InvalidRegionError")<{
  regionCode: string;
}> {
  override get message() {
    return `Invalid region code: ${this.regionCode}`;
  }
}

export class RegionNotAllowedError extends Data.TaggedError(
  "RegionNotAllowedError",
)<{
  stateCode: string;
}> {
  override get message() {
    return `Subscriptions in ${this.stateCode} are disabled on this ScrubJay deployment.`;
  }
}

const parseRegion = Effect.fnUntraced(function* (regionCode: string) {
  const normalized = regionCode.trim().toUpperCase();
  if (!REGION_PATTERN.test(normalized)) {
    return yield* new InvalidRegionError({ regionCode });
  }
  const [country, state, county] = normalized.split("-");
  return {
    countyCode: county === undefined ? "*" : normalized,
    stateCode: `${country}-${state}`,
  };
});

const byKey = (key: SubscriptionKey) =>
  and(
    eq(subscriptions.channelId, key.channelId),
    eq(subscriptions.stateCode, key.stateCode),
    eq(subscriptions.countyCode, key.countyCode),
  );

export const subscribe = Effect.fn("Subscriptions.subscribe")(function* (
  channelId: string,
  regionCode: string,
) {
  const region = yield* parseRegion(regionCode);
  const allowsState = yield* isAllowedEBirdState;
  if (!allowsState(region.stateCode)) {
    return yield* new RegionNotAllowedError({ stateCode: region.stateCode });
  }
  const db = yield* Database;
  const since = new Date(
    (yield* Effect.clockWith((clock) => clock.currentTimeMillis)) -
      BACKFILL_WINDOW_MS,
  );

  return yield* db.transaction((tx) =>
    Effect.gen(function* () {
      yield* tx.execute(lockEBirdChannel(channelId));
      yield* tx.execute(lockEBirdRegion(region.stateCode));

      // The first subscriber after a gap needs a fresh polling baseline.
      yield* tx.delete(initializedEBirdRegions).where(
        and(
          eq(initializedEBirdRegions.stateCode, region.stateCode),
          notExists(
            tx
              .select({ active: sql`1` })
              .from(subscriptions)
              .where(
                and(
                  eq(subscriptions.stateCode, region.stateCode),
                  eq(subscriptions.active, true),
                ),
              ),
          ),
        ),
      );

      const activated = yield* tx
        .insert(subscriptions)
        .values({ channelId, ...region })
        .onConflictDoUpdate({
          set: { active: true, lastUpdated: sql`CURRENT_TIMESTAMP` },
          setWhere: eq(subscriptions.active, false),
          target: [
            subscriptions.channelId,
            subscriptions.stateCode,
            subscriptions.countyCode,
          ],
        })
        .returning({ channelId: subscriptions.channelId });

      if (activated.length === 0) return false;

      // Suppress history only for locations newly covered by this subscription.
      // Existing active coverage must keep its pending alerts.
      yield* tx
        .insert(deliveries)
        .select(
          tx
            .select({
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
            .leftJoin(
              filteredSpecies,
              and(
                eq(filteredSpecies.channelId, channelId),
                eq(filteredSpecies.commonName, observations.comName),
              ),
            )
            .where(
              and(
                eq(locations.stateCode, region.stateCode),
                region.countyCode === "*"
                  ? undefined
                  : eq(locations.countyCode, region.countyCode),
                gt(observations.createdAt, since),
                isNull(filteredSpecies.channelId),
                notExists(
                  tx
                    .select({ covered: sql`1` })
                    .from(subscriptions)
                    .where(
                      and(
                        eq(subscriptions.channelId, channelId),
                        eq(subscriptions.active, true),
                        eq(subscriptions.stateCode, locations.stateCode),
                        ne(subscriptions.countyCode, region.countyCode),
                        or(
                          eq(subscriptions.countyCode, "*"),
                          eq(subscriptions.countyCode, locations.countyCode),
                        ),
                      ),
                    ),
                ),
              ),
            ),
        )
        .onConflictDoNothing();
      return true;
    }),
  );
});

export const unsubscribe = Effect.fn("Subscriptions.unsubscribe")(function* (
  channelId: string,
  regionCode: string,
) {
  const region = yield* parseRegion(regionCode);
  const db = yield* Database;
  return yield* db.transaction((tx) =>
    Effect.gen(function* () {
      yield* tx.execute(lockEBirdRegion(region.stateCode));
      const rows = yield* tx
        .delete(subscriptions)
        .where(byKey({ channelId, ...region }))
        .returning({ channelId: subscriptions.channelId });
      return rows.length > 0;
    }),
  );
});

export const activeSubscriptionRegionCodes = Effect.fn(
  "Subscriptions.activeRegionCodes",
)(function* (channelId: string) {
  const db = yield* Database;
  const rows = yield* db
    .select({
      countyCode: subscriptions.countyCode,
      stateCode: subscriptions.stateCode,
    })
    .from(subscriptions)
    .where(
      and(
        eq(subscriptions.channelId, channelId),
        eq(subscriptions.active, true),
      ),
    );
  return rows.map(({ countyCode, stateCode }) =>
    countyCode === "*" ? stateCode : countyCode,
  );
});

export const subscriptionPage = Effect.fn("Subscriptions.page")(function* (
  channelId: string,
  requestedPage: number,
) {
  const db = yield* Database;

  // Derive the count and clamped page in one statement so edits between
  // requests can neither leave a phantom page nor force a full-channel read.
  const { rows } = yield* db.execute<{
    page: number;
    total: number;
    stateCode: string | null;
    countyCode: string | null;
  }>(sql`
    with statistics as (
      select count(*)::int as total
      from ${subscriptions}
      where ${subscriptions.channelId} = ${channelId} and ${subscriptions.active}
    ), page as (
      select total, least(${Math.max(requestedPage, 0)}::bigint, greatest((total - 1) / ${PAGE_SIZE}::int, 0))::int as page
      from statistics
    )
    select page.page, page.total, page_rows.state_code as "stateCode", page_rows.county_code as "countyCode"
    from page
    left join lateral (
      select ${subscriptions.stateCode}, ${subscriptions.countyCode}
      from ${subscriptions}
      where ${subscriptions.channelId} = ${channelId} and ${subscriptions.active}
      order by ${subscriptions.stateCode}, ${subscriptions.countyCode}
      limit ${PAGE_SIZE} offset page.page * ${PAGE_SIZE}::bigint
    ) page_rows on true
    order by page_rows.state_code, page_rows.county_code
  `);

  return {
    page: rows[0]?.page ?? 0,
    subscriptions: rows.flatMap(({ stateCode, countyCode }) =>
      stateCode === null || countyCode === null
        ? []
        : [{ countyCode, stateCode }],
    ),
    total: rows[0]?.total ?? 0,
  };
});
