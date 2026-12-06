import { count, gte, sql } from "drizzle-orm";
import { Clock, Effect, Layer } from "effect";
import { Database } from "../db/Database.ts";
import { deliveries } from "../db/schema.ts";
import { ManagementHealth } from "../http/Management.ts";
import { HealthState } from "./HealthState.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

export const ManagementHealthLive = Layer.effect(
  ManagementHealth,
  Effect.gen(function* () {
    const db = yield* Database;
    const health = yield* HealthState;

    const recentDeliveryCounts = Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      const rows = yield* db
        .select({ n: count(), status: deliveries.status })
        .from(deliveries)
        .where(gte(deliveries.sentAt, new Date(now - DAY_MS)))
        .groupBy(deliveries.status);
      const counts = { expired: 0, failed: 0, sent: 0, suppressed: 0 };
      for (const { n, status } of rows) {
        counts[status] = n;
      }
      return counts;
    });

    return {
      check: Effect.gen(function* () {
        const [database, counts, snapshot] = yield* Effect.all(
          [
            Effect.result(db.execute(sql`select 1`)),
            Effect.result(recentDeliveryCounts),
            health.snapshot,
          ],
          { concurrency: "unbounded" },
        );
        const info = {
          dispatch: {
            status: "up",
            ...snapshot.dispatch,
            ...(counts._tag === "Success"
              ? { last24h: counts.success }
              : { countsError: counts.failure.message, last24h: null }),
          },
          ingest: { status: "up", ...snapshot.ingest },
        };

        if (database._tag === "Failure") {
          const error = {
            database: { message: database.failure.message, status: "down" },
          };
          return {
            status: 503,
            body: { status: "error", info, error, details: { ...info, ...error } },
          };
        }
        const healthy = { database: { status: "up" }, ...info };
        return {
          status: 200,
          body: { status: "ok", info: healthy, error: {}, details: healthy },
        };
      }).pipe(Effect.withTracerEnabled(false)),
    };
  }),
);
