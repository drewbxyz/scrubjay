import { and, asc, eq, gt, gte, isNull, lte, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Context, Effect, Layer } from "effect";
import { Database } from "../db/Database.js";
import { lockEBirdChannel, lockEBirdRegion } from "../db/EBirdRegionLock.js";
import {
  channelEBirdSubscriptions,
  type DeliveryStatus,
  deliveries,
  expirySweep,
  filteredSpecies,
  locations,
  observations,
} from "../db/schema.js";

const CONFIRMED_WINDOW_DAYS = 7;
export const PENDING_ALERT_LIMIT = 5_000;
const DELIVERY_BATCH_SIZE = 1_000;

const confirmedObservation = alias(observations, "confirmed_obs");
const alertIdExpr = sql<string>`${observations.speciesCode} || ':' || ${observations.subId}`;
// Changes to expiry eligibility must also invalidate the stored sweep window.
const subscriptionMatch = and(
  eq(channelEBirdSubscriptions.active, true),
  eq(channelEBirdSubscriptions.stateCode, locations.stateCode),
  or(
    eq(channelEBirdSubscriptions.countyCode, locations.countyCode),
    eq(channelEBirdSubscriptions.countyCode, "*"),
  ),
);
const filteredSpeciesMatch = and(
  eq(filteredSpecies.channelId, channelEBirdSubscriptions.channelId),
  eq(filteredSpecies.commonName, observations.comName),
);
const deliveryMatch = and(
  eq(deliveries.kind, "ebird"),
  eq(deliveries.alertId, alertIdExpr),
  eq(deliveries.channelId, channelEBirdSubscriptions.channelId),
);
const unread = and(
  isNull(filteredSpecies.channelId),
  isNull(deliveries.alertId),
);

export type AlertRef = {
  channelId: string;
  speciesCode: string;
  subId: string;
};

type ExpiredAlert = { alertId: string; channelId: string };
type PendingAlertCursor = AlertRef & { createdAtCursor: string };

const make = Effect.gen(function* () {
  const db = yield* Database;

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
      .leftJoin(filteredSpecies, filteredSpeciesMatch)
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

  const pendingEBirdAlerts = (since?: Date) =>
    selectPending(since).pipe(
      Effect.map((rows) =>
        rows.map(({ createdAtCursor, createdAtCeilingMs, ...alert }) => alert),
      ),
    );

  const pendingPage = (since: Date, after?: PendingAlertCursor) =>
    selectPending(since, { after });

  const record = Effect.fn("AlertQueue.record")(function* (
    alerts: readonly AlertRef[],
    status: DeliveryStatus,
    detail?: string,
  ) {
    for (let i = 0; i < alerts.length; i += DELIVERY_BATCH_SIZE) {
      yield* db
        .insert(deliveries)
        .values(
          alerts.slice(i, i + DELIVERY_BATCH_SIZE).map((alert) => ({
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
  )(function* (channelId: string) {
    yield* db.execute(lockEBirdChannel(channelId));
    const activeChannel = and(
      eq(channelEBirdSubscriptions.channelId, channelId),
      eq(channelEBirdSubscriptions.active, true),
    );
    const { stateCode } = channelEBirdSubscriptions;
    const regions = yield* db
      .select({ stateCode })
      .from(channelEBirdSubscriptions)
      .where(activeChannel)
      .groupBy(stateCode)
      // Order by the advisory lock key so every channel locks regions in the same order.
      .orderBy(sql`hashtext(${stateCode})`);
    for (const region of regions) {
      yield* db.execute(lockEBirdRegion(region.stateCode));
    }
    const rows = yield* db
      .update(channelEBirdSubscriptions)
      .set({ active: false })
      .where(activeChannel)
      .returning({ channelId: channelEBirdSubscriptions.channelId });
    return rows.length;
  });

  const deactivateChannel = (channelId: string) =>
    db.transaction(() => deactivateChannelSubscriptions(channelId));

  const recordChannelGone = (
    channelId: string,
    alerts: readonly AlertRef[],
    detail: string,
  ) =>
    db.transaction(() =>
      deactivateChannelSubscriptions(channelId).pipe(
        Effect.tap(() => record(alerts, "failed", detail)),
      ),
    );

  const sweepExpired = Effect.fn("AlertQueue.sweepExpired")(function* (
    before: Date,
    floor: Date,
  ) {
    const [window] = yield* db
      .select()
      .from(expirySweep)
      .where(eq(expirySweep.singleton, true));
    // Inserts can rewind the checkpoint to the exact timestamp of a late row.
    // Recheck that boundary, while preserving the caller's exclusive floor.
    const resume =
      window?.coveredFrom &&
      window.coveredFrom <= floor &&
      window.coveredThrough &&
      window.coveredThrough > floor
        ? window.coveredThrough
        : undefined;
    const expired = yield* db
      .select({
        alertId: alertIdExpr,
        channelId: channelEBirdSubscriptions.channelId,
      })
      .from(observations)
      .innerJoin(locations, eq(locations.id, observations.locId))
      .innerJoin(channelEBirdSubscriptions, subscriptionMatch)
      .leftJoin(filteredSpecies, filteredSpeciesMatch)
      .leftJoin(deliveries, deliveryMatch)
      .where(
        and(
          resume
            ? gte(observations.createdAt, resume)
            : gt(observations.createdAt, floor),
          lte(observations.createdAt, before),
          unread,
        ),
      );

    const inserted: ExpiredAlert[] = [];
    for (let i = 0; i < expired.length; i += DELIVERY_BATCH_SIZE) {
      const rows = yield* db
        .insert(deliveries)
        .values(
          expired.slice(i, i + DELIVERY_BATCH_SIZE).map((alert) => ({
            ...alert,
            kind: "ebird",
            status: "expired" as const,
          })),
        )
        .onConflictDoNothing()
        .returning({
          alertId: deliveries.alertId,
          channelId: deliveries.channelId,
        });
      inserted.push(...rows);
    }
    // Ledger writes have committed. A concurrent eligibility change makes
    // this result insufficient to advance the window, even for an empty sweep.
    if (window) {
      yield* db
        .update(expirySweep)
        .set({
          coveredFrom: floor,
          coveredThrough: before,
          revision: sql`${expirySweep.revision} + 1`,
        })
        .where(
          and(
            eq(expirySweep.singleton, true),
            eq(expirySweep.revision, window.revision),
          ),
        );
    }
    return inserted;
  });

  return {
    deactivateChannel,
    pendingEBirdAlerts,
    pendingPage,
    record,
    recordChannelGone,
    sweepExpired,
  };
});

export type PendingEBirdAlert = Effect.Success<
  ReturnType<Effect.Success<typeof make>["pendingEBirdAlerts"]>
>[number];

export type PendingAlertRow = Effect.Success<
  ReturnType<Effect.Success<typeof make>["pendingPage"]>
>[number];

export class AlertQueue extends Context.Service<
  AlertQueue,
  Effect.Success<typeof make>
>()("AlertQueue") {}

export const AlertQueueLive = Layer.effect(AlertQueue, make);
