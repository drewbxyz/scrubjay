import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { EBirdObservation } from "@scrubjay/ebird";
import { Clock, Context, Effect, Schema } from "effect";
import { HttpRouter } from "effect/http";
import { AppLive, routerConfig } from "./app.ts";

const notablePath = "/v2/data/obs/US-CA/recent/notable";
const decodeObservations = Schema.decodeUnknownSync(
  Schema.Array(EBirdObservation),
);

function serveMock(t: TestContext, context = Context.empty()) {
  const { handler, dispose } = HttpRouter.toWebHandler(AppLive, {
    disableLogger: true,
    routerConfig,
  });
  t.after(dispose);
  return (path: string, apiKey?: string, method = "GET") =>
    handler(
      new Request(`http://localhost${path}`, {
        headers: apiKey ? { "x-ebirdapitoken": apiKey } : undefined,
        method,
      }),
      context,
    );
}

test("serves API information and health publicly", async (t) => {
  const request = serveMock(t);

  const index = await request("/");
  assert.equal(index.status, 200);
  assert.deepEqual(await index.json(), {
    endpoints: [
      "GET /v2/data/obs/{regionCode}/recent/notable",
      "GET /v2/ref/taxonomy/ebird",
    ],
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

test("serves a stable full snapshot with checklist and media metadata", async (t) => {
  const request = serveMock(t);
  const readObservations = async (query: string, path = notablePath) => {
    const response = await request(`${path}?${query}`, "test-api-key");
    assert.equal(response.status, 200);
    return decodeObservations(await response.json());
  };

  const baseline = await readObservations("back=7&detail=full");
  assert.equal(baseline.length, 7);
  assert.deepEqual(await readObservations("back=7&detail=full"), baseline);
  const media = baseline.filter(
    (row) => row.subId === "S100000001" && row.speciesCode === "rettro",
  );
  assert.deepEqual(
    media.map(({ evidence }) => evidence),
    ["P", "P", "A", "V"],
  );
  assert.equal(new Set(media.map(({ obsId }) => obsId)).size, 4);
  assert.ok(media.every(({ hasRichMedia }) => hasRichMedia));

  const limit = await readObservations("back=1&detail=full&maxResults=2");
  assert.deepEqual(limit, baseline.slice(0, 2));
  const recent = await readObservations("back=1&detail=full");
  assert.deepEqual(
    recent,
    baseline.filter((row) => row.subId !== "S100000003"),
  );
  const hotspots = await readObservations("hotspot=true&detail=full");
  assert.deepEqual(
    hotspots,
    baseline.filter((row) => !row.locationPrivate),
  );
  const provisional = await readObservations(
    "includeProvisional=true&detail=full",
  );
  assert.equal(provisional.length, baseline.length + 1);
  assert.equal(
    provisional.find((row) => row.speciesCode === "gyrfal")?.obsReviewed,
    false,
  );
  assert.deepEqual(
    await readObservations(
      "detail=full",
      notablePath.replace("US-CA", "US-CA-075"),
    ),
    baseline.filter((row) => row.subnational2Code === "US-CA-075"),
  );
  assert.deepEqual(await readObservations("detail=full"), baseline);
});

test("defaults to simple detail and rejects invalid query parameters", async (t) => {
  const request = serveMock(t);
  const key = "test-api-key";
  const response = await request(notablePath, key);
  assert.equal(response.status, 200);
  const rows = await response.json();
  assert.ok(Array.isArray(rows));
  const [row] = rows;
  assert.equal(row.subId, "S100000001");
  assert.ok(!Object.hasOwn(row, "evidence"));
  assert.ok(!Object.hasOwn(row, "obsId"));
  assert.ok(!Object.hasOwn(row, "hasRichMedia"));

  for (const query of [
    "back=0",
    "back=31",
    "maxResults=10001",
    "maxResults=1bird",
    "detail=other",
    "hotspot=yes",
    "includeProvisional=true&includeProvisional=false",
  ]) {
    assert.equal((await request(`${notablePath}?${query}`, key)).status, 400);
  }
});

test("serves the bot taxonomy request without a token", async (t) => {
  const request = serveMock(t);
  const response = await request("/v2/ref/taxonomy/ebird?fmt=json");
  assert.equal(response.status, 200);
  const rows = Schema.decodeUnknownSync(
    Schema.Array(
      Schema.Struct({
        category: Schema.NonEmptyString,
        comName: Schema.NonEmptyString,
        sciName: Schema.NonEmptyString,
        speciesCode: Schema.NonEmptyString,
      }),
    ),
  )(await response.json());
  assert.ok(rows.length > 0);
  assert.equal(
    new Set(rows.map(({ speciesCode }) => speciesCode)).size,
    rows.length,
  );
  assert.ok(
    rows.some(
      ({ speciesCode, category }) =>
        speciesCode === "rettro" && category === "species",
    ),
  );
});

test("changes snapshots only when explicitly selected with a dev token", async (t) => {
  const request = serveMock(t);
  const key = "test-api-key";
  const control = "/__test/snapshot";
  const read = async () => {
    const response = await request(`${notablePath}?detail=full`, key);
    assert.equal(response.status, 200);
    const rows = await response.json();
    assert.ok(Array.isArray(rows));
    return rows;
  };
  const baseline = await read();

  assert.equal(
    (await request(`${control}/updated`, undefined, "POST")).status,
    401,
  );
  assert.equal((await request(`${control}/unknown`, key, "POST")).status, 404);
  assert.deepEqual(await read(), baseline);
  assert.equal((await request(`${control}/updated`, key, "POST")).status, 200);
  const updated = await read();
  assert.equal(updated.length, baseline.length + 2);
  assert.deepEqual(await read(), updated);
  assert.equal(
    (await request(`${control}/malformed`, key, "POST")).status,
    200,
  );
  assert.equal((await read()).length, updated.length + 1);
  assert.equal((await request(`${control}/baseline`, key, "POST")).status, 200);
  assert.deepEqual(await read(), baseline);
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
