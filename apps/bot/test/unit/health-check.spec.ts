import { Effect, Layer } from "effect";
import { expect, it } from "vitest";
import { Database } from "../../src/db/Database.ts";
import { HealthCheck, HealthCheckLive } from "../../src/health/HealthCheck.ts";
import { HealthStateLive } from "../../src/health/HealthState.ts";

it("returns a 503 when PostgreSQL is unavailable", async () => {
  const unavailable = Effect.fail(new Error("Database unavailable"));
  const db = {
    execute: () => unavailable,
    select: () => ({
      from: () => ({
        where: () => ({ groupBy: () => unavailable }),
      }),
    }),
  } as unknown as typeof Database.Service;

  await expect(
    Effect.runPromise(
      HealthCheck.use(({ check }) => check).pipe(
        Effect.provide(
          HealthCheckLive.pipe(
            Layer.provide([HealthStateLive, Layer.succeed(Database, db)]),
          ),
        ),
      ),
    ),
  ).resolves.toMatchObject({
    body: {
      details: {
        database: { message: "Database unavailable", status: "down" },
        dispatch: { last24h: null, status: "up" },
      },
      error: { database: { status: "down" } },
      status: "error",
    },
    status: 503,
  });
});
