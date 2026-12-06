import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { EBirdObservation } from "@scrubjay/ebird";
import { Clock, Context, Effect, Schema } from "effect";
import { HttpRouter } from "effect/http";
import { AppLive, routerConfig } from "./app.ts";
import { hotspots } from "./data/hotspots.ts";

const notablePath = "/v2/data/obs/US-CA/recent/notable";

function serveMock(t: TestContext, context = Context.empty()) {
  const { handler, dispose } = HttpRouter.toWebHandler(AppLive, {
    disableLogger: true,
    routerConfig,
  });
  t.after(dispose);
  return (path: string, apiKey?: string) =>
    handler(
      new Request(`http://localhost${path}`, {
        headers: apiKey ? { "x-ebirdapitoken": apiKey } : undefined,
      }),
      context,
    );
}

test("serves API information and health publicly", async (t) => {
  const request = serveMock(t);

  const index = await request("/");
  assert.equal(index.status, 200);
  assert.deepEqual(await index.json(), {
    endpoints: ["GET /v2/data/obs/{regionCode}/recent/notable"],
    message: "Mock API Server for Development",
    version: "2.0",
  });

  const health = await request("/health");
  assert.equal(health.status, 200);
  const body = await health.json();
  assert.ok(typeof body === "object" && body !== null);
  assert.ok("status" in body && "timestamp" in body);
  assert.equal(body.status, "ok");
  assert.ok(typeof body.timestamp === "string");
  assert.equal(new Date(body.timestamp).toISOString(), body.timestamp);
});

test("protects the v2 prefix and keeps JSON error responses", async (t) => {
  const request = serveMock(t);

  for (const path of [notablePath, "/V2/unknown", "/v2?query=1"]) {
    const response = await request(path);
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: "API key required" });
  }

  const denied = await request(notablePath, "invalid");
  assert.equal(denied.status, 401);
  assert.deepEqual(await denied.json(), { error: "Invalid API key" });

  const unknown = await request("/v2/unknown", "dev-key-123");
  assert.equal(unknown.status, 404);
  assert.deepEqual(await unknown.json(), { error: "Endpoint not found" });

  const encodedPrefix = await request(notablePath.replace("/v2", "/%762"));
  assert.equal(encodedPrefix.status, 404);
  assert.deepEqual(await encodedPrefix.json(), { error: "Endpoint not found" });

  const region = await request(
    notablePath.replace("US-CA", "ZZ"),
    "test-api-key",
  );
  assert.equal(region.status, 404);
  assert.deepEqual(await region.json(), { error: "Region not found" });
});

test("limits fixture results and reuses observations generated in the back window", async (t) => {
  const request = serveMock(t);
  const readObservations = async (maxResults: number) => {
    const response = await request(
      `${notablePath}?back=1&hotspot=true&maxResults=${maxResults}`,
      "test-api-key",
    );
    assert.equal(response.status, 200);
    return Schema.decodeUnknownSync(Schema.Array(EBirdObservation))(
      await response.json(),
    );
  };

  const first = await readObservations(2);
  assert.equal(first.length, 2);
  const locationIds = new Set(
    hotspots["US-CA"]?.map((hotspot) => hotspot.locId),
  );
  for (const observation of first) {
    assert.equal(observation.subnational1Code, "US-CA");
    assert.ok(locationIds.has(observation.locId));
    assert.ok(observation.speciesCode);
    assert.equal(observation.obsReviewed, true);
  }

  const second = await readObservations(12);
  assert.equal(second.length, 12);
  assert.deepEqual(second.slice(0, first.length), first);
});

test("allows exactly 10,000 requests per key in a 24-hour window", async (t) => {
  let now = 0;
  const clock = Context.get(Context.empty(), Clock.Clock);
  const request = serveMock(
    t,
    Context.make(Clock.Clock, {
      ...clock,
      currentTimeMillis: Effect.sync(() => now),
    }),
  );
  const missingPath = "/v2/unknown";
  for (let count = 0; count < 10_000; count++) {
    const allowed = await request(missingPath, "test-api-key");
    assert.equal(allowed.status, 404);
    await allowed.text();
  }

  const limited = await request(missingPath, "test-api-key");
  assert.equal(limited.status, 429);
  assert.deepEqual(await limited.json(), { error: "Rate limit exceeded" });

  const otherKey = await request(missingPath, "dev-key-123");
  assert.equal(otherKey.status, 404);
  await otherKey.text();

  now += 24 * 60 * 60 * 1000 + 1;
  const reset = await request(missingPath, "test-api-key");
  assert.equal(reset.status, 404);
  await reset.text();
});
