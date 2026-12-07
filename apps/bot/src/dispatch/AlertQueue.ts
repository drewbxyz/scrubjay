import { and, asc, eq, gt, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Array as Arr, Clock, Context, Effect, Layer } from "effect";
import {
  activeChannelSubscriptions,
  alertId,
  deliveryMatch,
  subscriptionMatch,
} from "../db/AlertMatch.js";
import { Database } from "../db/Database.js";
import { lockActiveEBirdChannelRegions } from "../db/EBirdRegionLock.js";
import {
  channelEBirdSubscriptions,
  type DeliveryStatus,
  deliveries,
  filteredSpecies,
  initializedEBirdRegions,
  locations,
  observations,
} from "../db/schema.js";

import { filterMatchesObservation } from "../filters/FilterMatch.js";

export const DISPATCH_WINDOW_MS = 15 * 60 * 1000;
const CONFIRMED_WINDOW_DAYS = 7;
export const PENDING_ALERT_LIMIT = 5_000;
const DELIVERY_BATCH_SIZE = 1_000;
const RESTART_RECOVERY_WINDOW_MS = 30 * 60_000;
const RESTART_ALERT_CAP = 5;

const confirmedObservation = alias(observations, "confirmed_obs");
const unread = and(
  isNull(filteredSpecies.channelId),
  isNull(deliveries.alertId),
);

export type AlertRef = {
  channelId: string;
  speciesCode: string;
  subId: string;
};

type PendingAlertCursor = AlertRef & { createdAtCursor: string };

const pendingAlertFields = {
  audioCount: observations.audioCount,
  channelId: channelEBirdSubscriptions.channelId,
  comName: observations.comName,
  county: locations.county,
  createdAt: observations.createdAt,
  createdAtCeilingMs: sql<number>`ceil(extract(epoch from ${observations.createdAt}) * 1000)::double precision`,
  // A JavaScript Date would truncate PostgreSQL's microseconds.
  createdAtCursor: sql<string>`${observations.createdAt}::text`,
  howMany: observations.howMany,
  isPrivate: locations.isPrivate,
  lat: locations.lat,
  lng: locations.lng,
  locationName: locations.name,
  locId: observations.locId,
  obsDt: observations.obsDt,
  photoCount: observations.photoCount,
  recentlyConfirmed: sql<boolean>`exists (
        select 1
        from ${observations} as ${sql.identifier("confirmed_obs")}
        where ${confirmedObservation.speciesCode} = ${observations.speciesCode}
          and ${confirmedObservation.locId} = ${observations.locId}
          and ${confirmedObservation.obsValid} = true
          and ${confirmedObservation.obsReviewed} = true
          and ${confirmedObservation.obsDt} > now() - make_interval(days => ${CONFIRMED_WINDOW_DAYS})
      )`,
  sciName: observations.sciName,
  speciesCode: observations.speciesCode,
  state: locations.state,
  subId: observations.subId,
  videoCount: observations.videoCount,
};
const selectPending = (
  db: Database["Service"],
  since?: Date,
  page?: { after?: PendingAlertCursor },
) => {
  const select = page
    ? db.selectDistinct(pendingAlertFields)
    : db.select(pendingAlertFields);
  const after = page?.after;
  return select
    .from(observations)
    .innerJoin(locations, eq(locations.id, observations.locId))
    .innerJoin(channelEBirdSubscriptions, subscriptionMatch)
    .leftJoin(
      filteredSpecies,
      filterMatchesObservation(channelEBirdSubscriptions.channelId),
    )
    .leftJoin(deliveries, deliveryMatch)
    .where(
      and(
        since ? gt(observations.createdAt, since) : undefined,
        after &&
          sql`(${observations.createdAt}, ${observations.speciesCode}, ${observations.subId}, ${channelEBirdSubscriptions.channelId}) > (${after.createdAtCursor}::timestamp, ${after.speciesCode}, ${after.subId}, ${after.channelId})`,
        unread,
      ),
    )
    .orderBy(
      asc(observations.createdAt),
      asc(observations.speciesCode),
      asc(observations.subId),
      asc(channelEBirdSubscriptions.channelId),
    )
    .limit(PENDING_ALERT_LIMIT)
    .execute();
};

const writeDeliveries = Effect.fn("AlertQueue.record")(function* (
  db: Pick<Database["Service"], "insert">,
  alerts: readonly AlertRef[],
  status: DeliveryStatus,
  detail?: string,
) {
  for (const batch of Arr.chunksOf(alerts, DELIVERY_BATCH_SIZE)) {
    yield* db
      .insert(deliveries)
      .values(
        batch.map((alert) => ({
          alertId: `${alert.speciesCode}:${alert.subId}`,
          channelId: alert.channelId,
          detail: detail ?? null,
          kind: "ebird",
          status,
        })),
      )
      .onConflictDoNothing();
  }
});

const deactivateChannelSubscriptions = Effect.fn(
  "AlertQueue.deactivateChannel",
)(function* (
  db: Pick<Database["Service"], "select" | "execute" | "update">,
  channelId: string,
) {
  yield* lockActiveEBirdChannelRegions(db, channelId);
  const rows = yield* db
    .update(channelEBirdSubscriptions)
    .set({ active: false })
    .where(activeChannelSubscriptions(channelId))
    .returning({ channelId: channelEBirdSubscriptions.channelId });
  return rows.length;
});

const make = Effect.gen(function* () {
  const db = yield* Database;
  const pendingEBirdAlerts = (since?: Date) =>
    selectPending(db, since).pipe(
      Effect.map((rows) =>
        rows.map(({ createdAtCursor, createdAtCeilingMs, ...alert }) => alert),
      ),
    );

  const pendingPage = (since: Date, after?: PendingAlertCursor) =>
    selectPending(db, since, { after });

  const finishBootstrap = (regions: string[]) =>
    db.transaction((tx) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis;
        const completedAt = new Date(now);
        const successfulRegions = inArray(
          initializedEBirdRegions.stateCode,
          regions,
        );
        const recoverable = and(
          successfulRegions,
          gte(
            initializedEBirdRegions.lastSuccessfulPollAt,
            new Date(now - RESTART_RECOVERY_WINDOW_MS),
          ),
          lte(initializedEBirdRegions.lastSuccessfulPollAt, completedAt),
          gt(observations.createdAt, new Date(now - DISPATCH_WINDOW_MS)),
        );
        const pending = tx
          .selectDistinct({
            alertId: alertId.as("alert_id"),
            channelId: channelEBirdSubscriptions.channelId,
            recoverable: sql<boolean>`(${recoverable}) IS TRUE`.as(
              "recoverable",
            ),
          })
          .from(observations)
          .innerJoin(locations, eq(locations.id, observations.locId))
          .innerJoin(channelEBirdSubscriptions, subscriptionMatch)
          .leftJoin(
            initializedEBirdRegions,
            eq(initializedEBirdRegions.stateCode, locations.stateCode),
          )
          .leftJoin(
            filteredSpecies,
            filterMatchesObservation(channelEBirdSubscriptions.channelId),
          )
          .leftJoin(deliveries, deliveryMatch)
          .where(unread);

        const { rows } = yield* tx.execute<{
          recovering: boolean;
          suppressed: number;
        }>(sql`
          WITH startup_pending AS (${pending}),
          pending_by_channel AS (
            SELECT *, count(*) FILTER (WHERE recoverable) OVER (PARTITION BY channel_id) AS recovery_count
            FROM startup_pending
          ), suppressed AS (
            INSERT INTO ${deliveries} (alert_id, channel_id, alert_kind, status)
            SELECT alert_id, channel_id, 'ebird', 'suppressed'
            FROM pending_by_channel
            WHERE NOT recoverable OR recovery_count > ${RESTART_ALERT_CAP}
            ON CONFLICT DO NOTHING
            RETURNING 1
          )
          SELECT EXISTS (
            SELECT 1 FROM pending_by_channel
            WHERE recoverable AND recovery_count <= ${RESTART_ALERT_CAP}
          ) AS recovering,
          (SELECT count(*)::int FROM suppressed) AS suppressed
        `);

        // Advance the checkpoints only after the backlog decision is durable.
        if (regions.length > 0) {
          yield* tx
            .update(initializedEBirdRegions)
            .set({ lastSuccessfulPollAt: completedAt })
            .where(successfulRegions);
        }
        return rows[0] ?? { recovering: false, suppressed: 0 };
      }),
    );

  const recordChannelGone = (
    channelId: string,
    alerts: readonly AlertRef[],
    detail: string,
  ) =>
    db.transaction((tx) =>
      deactivateChannelSubscriptions(tx, channelId).pipe(
        Effect.tap(() => writeDeliveries(tx, alerts, "failed", detail)),
      ),
    );

  return {
    finishBootstrap,
    pendingEBirdAlerts,
    pendingPage,
    record: (
      alerts: readonly AlertRef[],
      status: DeliveryStatus,
      detail?: string,
    ) => writeDeliveries(db, alerts, status, detail),
    recordChannelGone,
  };
});
export class AlertQueue extends Context.Service<
  AlertQueue,
  Effect.Success<typeof make>
>()("AlertQueue") {}
export const AlertQueueLive = Layer.effect(AlertQueue, make);
export type PendingEBirdAlert = Effect.Success<
  ReturnType<AlertQueue["Service"]["pendingEBirdAlerts"]>
>[number];
export type PendingAlertRow = Effect.Success<
  ReturnType<AlertQueue["Service"]["pendingPage"]>
>[number];
