import { Effect, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { expect, it, onTestFinished } from "vitest";
import { Database } from "../../src/db/Database.ts";
import { HealthCheckLive } from "../../src/health/HealthCheck.ts";
import { healthRoute } from "../../src/health/HealthHttp.ts";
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

  const { handler, dispose } = HttpRouter.toWebHandler(
    healthRoute.pipe(
      Layer.provide(HealthCheckLive),
      Layer.provide([HealthStateLive, Layer.succeed(Database, db)]),
    ),
    { disableLogger: true },
  );
  onTestFinished(dispose);
  const response = await handler(new Request("http://localhost/health"));
  expect(response.status).toBe(503);
  expect(await response.json()).toMatchObject({
    details: {
      database: { message: "Database unavailable", status: "down" },
      dispatch: { last24h: null, status: "up" },
    },
    error: { database: { status: "down" } },
    status: "error",
  });
});
