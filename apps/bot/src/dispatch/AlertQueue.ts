import { and, asc, eq, gt, isNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Context, Effect, Layer } from "effect";
import { Database } from "../db/Database.js";
import {
  channelEBirdSubscriptions,
  deliveries,
  filteredSpecies,
  locations,
  observations,
} from "./AlertQueueSchema.js";

const CONFIRMED_WINDOW_DAYS = 7;
const PENDING_ALERT_LIMIT = 5_000;

const confirmedObservation = alias(observations, "confirmed_obs");

const make = Effect.gen(function* () {
  const db = yield* Database;

  const pendingEBirdAlerts = (since?: Date) =>
    db
      .select({
        audioCount: observations.audioCount,
        channelId: channelEBirdSubscriptions.channelId,
        comName: observations.comName,
        county: locations.county,
        createdAt: observations.createdAt,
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
      })
      .from(observations)
      .innerJoin(locations, eq(locations.id, observations.locId))
      .innerJoin(
        channelEBirdSubscriptions,
        and(
          eq(channelEBirdSubscriptions.active, true),
          eq(channelEBirdSubscriptions.stateCode, locations.stateCode),
          or(
            eq(channelEBirdSubscriptions.countyCode, locations.countyCode),
            eq(channelEBirdSubscriptions.countyCode, "*"),
          ),
        ),
      )
      .leftJoin(
        filteredSpecies,
        and(
          eq(filteredSpecies.channelId, channelEBirdSubscriptions.channelId),
          eq(filteredSpecies.commonName, observations.comName),
        ),
      )
      .leftJoin(
        deliveries,
        and(
          eq(deliveries.kind, "ebird"),
          eq(
            deliveries.alertId,
            sql`${observations.speciesCode} || ':' || ${observations.subId}`,
          ),
          eq(deliveries.channelId, channelEBirdSubscriptions.channelId),
        ),
      )
      .where(
        and(
          since ? gt(observations.createdAt, since) : undefined,
          isNull(filteredSpecies.channelId),
          isNull(deliveries.alertId),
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

  return { pendingEBirdAlerts };
});

export type PendingEBirdAlert = Effect.Success<
  ReturnType<Effect.Success<typeof make>["pendingEBirdAlerts"]>
>[number];

export class AlertQueue extends Context.Service<
  AlertQueue,
  Effect.Success<typeof make>
>()("AlertQueue") {}

export const AlertQueueLive = Layer.effect(AlertQueue, make);
