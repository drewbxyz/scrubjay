import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { Data, Effect } from "effect";
import { Database } from "../db/Database.js";
import {
  deliveries,
  filteredSpecies,
  locations,
  observations,
  channelEBirdSubscriptions as subscriptions,
} from "../db/schema.js";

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
  const db = yield* Database;
  const since = new Date(
    (yield* Effect.clockWith((clock) => clock.currentTimeMillis)) -
      BACKFILL_WINDOW_MS,
  );

  return yield* db.transaction((tx) =>
    Effect.gen(function* () {
      const inserted = yield* tx
        .insert(subscriptions)
        .values({ channelId, ...region })
        .onConflictDoNothing()
        .returning({ channelId: subscriptions.channelId });

      if (inserted.length === 0) return false;

      // Keep the backfill on the server and in the same transaction as the insert.
      // A unique delivery key protects concurrent or overlapping subscriptions.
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
  const rows = yield* db
    .delete(subscriptions)
    .where(byKey({ channelId, ...region }))
    .returning({ channelId: subscriptions.channelId });
  return rows.length > 0;
});

export const listSubscriptions = Effect.fn("Subscriptions.list")(function* (
  filter: { channelId?: string; stateCode?: string } = {},
) {
  const db = yield* Database;
  return yield* db
    .select()
    .from(subscriptions)
    .where(
      and(
        filter.channelId
          ? eq(subscriptions.channelId, filter.channelId)
          : undefined,
        filter.stateCode
          ? eq(subscriptions.stateCode, filter.stateCode)
          : undefined,
      ),
    )
    .orderBy(
      subscriptions.channelId,
      subscriptions.stateCode,
      subscriptions.countyCode,
    );
});

export const setSubscriptionActive = Effect.fn("Subscriptions.setActive")(
  function* (key: SubscriptionKey, active: boolean) {
    const db = yield* Database;
    const [row] = yield* db
      .update(subscriptions)
      .set({ active })
      .where(byKey(key))
      .returning();
    return row;
  },
);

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
      where ${subscriptions.channelId} = ${channelId}
    ), page as (
      select total, least(${Math.max(requestedPage, 0)}::bigint, greatest((total - 1) / ${PAGE_SIZE}::int, 0))::int as page
      from statistics
    )
    select page.page, page.total, page_rows.state_code as "stateCode", page_rows.county_code as "countyCode"
    from page
    left join lateral (
      select ${subscriptions.stateCode}, ${subscriptions.countyCode}
      from ${subscriptions}
      where ${subscriptions.channelId} = ${channelId}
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
