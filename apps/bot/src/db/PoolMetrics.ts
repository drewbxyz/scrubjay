import { PgClient } from "@effect/sql-pg";
import { Effect, Layer, Metric, Schedule } from "effect";

const connections = Metric.gauge("db.client.connection.count", {
  attributes: { unit: "{connection}" },
  description: "PostgreSQL pool sessions by state",
});
const used = Metric.withAttributes(connections, {
  "db.client.connection.state": "used",
});
const idle = Metric.withAttributes(connections, {
  "db.client.connection.state": "idle",
});
const pending = Metric.gauge("db.client.connection.pending_requests", {
  attributes: { unit: "{request}" },
  description: "Callers waiting for a PostgreSQL pool session",
});

export const PoolMetricsLive = Layer.effectDiscard(
  Effect.gen(function* () {
    const pg = yield* PgClient.PgClient;
    yield* Effect.gen(function* () {
      const stats = yield* pg.poolStats;
      yield* Metric.update(used, stats.used);
      yield* Metric.update(idle, stats.idle);
      yield* Metric.update(pending, stats.pending);
    }).pipe(
      Effect.repeat(Schedule.spaced("5 seconds")),
      Effect.forkScoped,
    );
  }),
);
