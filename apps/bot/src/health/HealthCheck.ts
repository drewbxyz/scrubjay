import { count, gte, sql } from "drizzle-orm";
import { Clock, Context, Effect, Layer } from "effect";
import { Database } from "../db/Database.ts";
import { deliveries } from "../db/schema.ts";
import { HealthState } from "./HealthState.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

export class HealthCheck extends Context.Service<
  HealthCheck,
  { readonly check: Effect.Effect<{ body: unknown; status: number }> }
>()("HealthCheck") {}

export const HealthCheckLive = Layer.effect(
  HealthCheck,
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
            body: {
              details: { ...info, ...error },
              error,
              info,
              status: "error",
            },
            status: 503,
          };
        }
        const healthy = { database: { status: "up" }, ...info };
        return {
          body: { details: healthy, error: {}, info: healthy, status: "ok" },
          status: 200,
        };
      }).pipe(Effect.withTracerEnabled(false)),
    };
  }),
);
