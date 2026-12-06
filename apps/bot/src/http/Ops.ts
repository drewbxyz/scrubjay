import { and, desc, eq, gt, sql } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../db/Database.js";
import { deliveries, locations, observations } from "../db/schema.js";
import type { ListDeliveriesQuery, ListObservationsQuery } from "./Schemas.js";

export const listObservations = Effect.fn("Management.listObservations")(
  function* (query: typeof ListObservationsQuery.Type) {
    const db = yield* Database;
    const rows = yield* db
      .select({
        audioCount: observations.audioCount,
        comName: observations.comName,
        county: locations.county,
        countyCode: locations.countyCode,
        createdAt: observations.createdAt,
        howMany: observations.howMany,
        locationName: locations.name,
        locId: observations.locId,
        obsDt: observations.obsDt,
        obsReviewed: observations.obsReviewed,
        obsValid: observations.obsValid,
        photoCount: observations.photoCount,
        sciName: observations.sciName,
        speciesCode: observations.speciesCode,
        state: locations.state,
        stateCode: locations.stateCode,
        subId: observations.subId,
        videoCount: observations.videoCount,
      })
      .from(observations)
      .innerJoin(locations, eq(locations.id, observations.locId))
      .where(and(
        query.stateCode ? eq(locations.stateCode, query.stateCode) : undefined,
        query.countyCode ? eq(locations.countyCode, query.countyCode) : undefined,
        query.speciesCode ? eq(observations.speciesCode, query.speciesCode) : undefined,
        query.since ? gt(observations.createdAt, new Date(query.since)) : undefined,
      ))
      .orderBy(
        desc(observations.createdAt),
        desc(observations.subId),
        desc(observations.speciesCode),
      )
      .limit(query.limit + 1)
      .offset(query.offset);

    return {
      hasMore: rows.length > query.limit,
      observations: rows.slice(0, query.limit),
    };
  },
);

export const listDeliveries = Effect.fn("Management.listDeliveries")(
  function* (query: typeof ListDeliveriesQuery.Type) {
    const db = yield* Database;
    const rows = yield* db
      .select({
        alertId: deliveries.alertId,
        channelId: deliveries.channelId,
        detail: deliveries.detail,
        id: deliveries.id,
        kind: deliveries.kind,
        sentAt: deliveries.sentAt,
        status: deliveries.status,
      })
      .from(deliveries)
      .where(and(
        query.alertId ? eq(deliveries.alertId, query.alertId) : undefined,
        query.channelId ? eq(deliveries.channelId, query.channelId) : undefined,
        query.status ? eq(deliveries.status, query.status) : undefined,
      ))
      .orderBy(sql`${deliveries.sentAt} DESC NULLS FIRST`, desc(deliveries.id))
      .limit(query.limit + 1)
      .offset(query.offset);

    return {
      deliveries: rows.slice(0, query.limit),
      hasMore: rows.length > query.limit,
    };
  },
);
