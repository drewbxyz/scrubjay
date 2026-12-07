import { PgClient } from "@effect/sql-pg";
import * as PgDrizzle from "drizzle-orm/effect-postgres";
import { Config, Context, Duration, Layer } from "effect";
import { PoolMetricsLive } from "./PoolMetrics.ts";

export class Database extends Context.Service<
  Database,
  PgDrizzle.EffectPgDatabase
>()("Database") {}

export const DatabaseLive = Layer.effect(
  Database,
  PgDrizzle.makeWithDefaults(),
).pipe(
  Layer.merge(PoolMetricsLive),
  Layer.provideMerge(
    // Effect 4.2's PgClient decodes PostgreSQL's binary results itself.
    PgClient.layerConfig(
      Config.Redacted("DATABASE_URL").pipe(
        Config.map((url) => ({
          acquireTimeout: Duration.seconds(10),
          connectTimeout: Duration.seconds(10),
          idleTimeout: Duration.seconds(30),
          maxConnections: 10,
          startupParameters: { statement_timeout: "30000", TimeZone: "UTC" },
          url,
        })),
      ),
    ),
  ),
);
