import { EBirdClient } from "@scrubjay/ebird/EBirdClient";
import { sql } from "drizzle-orm";
import { Effect, Fiber, Layer, ManagedRuntime } from "effect";
import { TestClock } from "effect/testing";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DatabaseLive } from "../../src/db/Database.ts";
import {
  deliveries,
  initializedEBirdRegions,
  observations,
} from "../../src/db/schema.ts";
import { AlertQueue, AlertQueueLive } from "../../src/dispatch/AlertQueue.ts";
import { HealthStateLive } from "../../src/health/HealthState.ts";
import { Ingest, IngestLive } from "../../src/ingest/Ingest.ts";
import { subscribe } from "../../src/subscriptions/Subscriptions.ts";
import {
  integrationDatabase,
  seedSubscription,
  testConfig,
  waitForBlockedLock,
} from "../support/db.ts";
import { observation } from "../support/ebird.ts";
import { eventually } from "../support/eventually.ts";

const pg = integrationDatabase();

const fetchEBird = vi.fn<(url: URL) => Promise<Response>>();
const snapshot = (...subIds: string[]) =>
  Response.json(subIds.map((subId) => observation(subId)));

async function expectSuppressedHistory(...channels: string[]) {
  const { alertId, channelId, status } = deliveries;
  const history = await pg.db
    .select({ alertId, channelId, status })
    .from(deliveries)
    .orderBy(channelId);
  expect(history).toEqual(
    channels.sort().map((channelId) => ({
      alertId: "verfly:history",
      channelId,
      status: "suppressed",
    })),
  );
}

function makeRuntime() {
  return ManagedRuntime.make(
    Layer.merge(IngestLive, AlertQueueLive).pipe(
      Layer.provideMerge(DatabaseLive),
      Layer.provide([HealthStateLive, EBirdClient.layer]),
      Layer.provide(
        testConfig(pg.pool, {
          EBIRD_BASE_URL: "http://ebird.test",
          EBIRD_TOKEN: "test-api-key",
        }),
      ),
    ),
  );
}

const bootstrap = Ingest.use((ingest) => ingest.bootstrap);
const poll = Ingest.use((ingest) => ingest.poll(Effect.void));

beforeEach(async () => {
  fetchEBird.mockReset();
  vi.stubGlobal("fetch", fetchEBird);
});

afterEach(() => vi.unstubAllGlobals());

it("only advances each row's last_updated when its stored data changes", async () => {
  await using runtime = makeRuntime();
  const row = observation("repeat");
  const stamps = async () =>
    (
      await pg.pool.query(`
    SELECT o.last_updated::text AS observation, l.last_updated::text AS location,
           o.how_many, l.name
    FROM observations o JOIN locations l ON l.id = o.location_id
  `)
    ).rows[0];
  const ingest = async () => {
    fetchEBird.mockResolvedValueOnce(Response.json([row]));
    await runtime.runPromise(poll);
    return stamps();
  };
  await seedSubscription(pg.db);
  await ingest();
  // Make a timestamp refresh observable even on a fast database.
  await pg.pool.query("UPDATE observations SET last_updated = '2000-01-01'");
  await pg.pool.query("UPDATE locations SET last_updated = '2000-01-01'");
  const original = await stamps();
  expect(await ingest()).toEqual(original);
  row.howMany++;
  const changed = await ingest();
  expect(changed.how_many).toBe(row.howMany);
  expect(changed.observation).not.toBe(original.observation);
  expect(changed.location).toBe(original.location);
  row.locName = "Updated hotspot";
  const renamed = await ingest();
  expect(renamed.name).toBe(row.locName);
  expect(renamed.location).not.toBe(original.location);
  expect(renamed.observation).toBe(changed.observation);
});

it("suppresses the first successful snapshot of a newly subscribed state before waking dispatch", async () => {
  {
    await using runtime = makeRuntime();
    let wakeCount = 0;
    const pollAndReadQueue = Effect.gen(function* () {
      const ingest = yield* Ingest;
      const queue = yield* AlertQueue;
      yield* ingest.poll(
        Effect.gen(function* () {
          wakeCount++;
          expect(yield* queue.pendingEBirdAlerts().pipe(Effect.orDie)).toEqual(
            [],
          );
        }),
      );
    });

    await runtime.runPromise(bootstrap);
    await runtime.runPromise(subscribe("statewide", "US-CA"));
    await runtime.runPromise(subscribe("county", "US-CA-085"));
    await runtime.runPromise(subscribe("other-county", "US-CA-001"));
    await seedSubscription(pg.db, {
      active: false,
      channelId: "inactive-state",
      stateCode: "US-OR",
    });

    fetchEBird.mockResolvedValueOnce(new Response(null, { status: 503 }));
    await runtime.runPromise(pollAndReadQueue);
    expect(wakeCount).toBe(0);
    expect(await pg.db.select().from(initializedEBirdRegions)).toEqual([]);

    fetchEBird.mockResolvedValueOnce(snapshot("history"));
    await runtime.runPromise(pollAndReadQueue);
    expect(wakeCount).toBe(1);
    expect(fetchEBird.mock.calls.map(([url]) => url.pathname)).toEqual([
      "/v2/data/obs/US-CA/recent/notable",
      "/v2/data/obs/US-CA/recent/notable",
    ]);
    await expectSuppressedHistory("county", "statewide");
  }

  await using restarted = makeRuntime();
  fetchEBird.mockResolvedValueOnce(
    Response.json([
      observation("history"),
      { subId: "malformed" },
      observation("fresh"),
    ]),
  );
  await restarted.runPromise(poll);
  const pending = await restarted.runPromise(
    AlertQueue.use((queue) => queue.pendingEBirdAlerts()),
  );
  expect(pending.map(({ channelId, subId }) => [channelId, subId])).toEqual([
    ["county", "fresh"],
    ["statewide", "fresh"],
  ]);
});

it("only attempts missing eBird deliveries when establishing a regional baseline", async () => {
  await using runtime = makeRuntime();
  await seedSubscription(pg.db, { channelId: "one" });
  await seedSubscription(pg.db, { channelId: "two" });
  const known = {
    alertId: "verfly:known",
    channelId: "one",
    kind: "ebird",
    status: "sent",
  } as const;
  const seeded = await pg.db
    .insert(deliveries)
    .values([known, { ...known, channelId: "two", kind: "rss" }])
    .returning();
  fetchEBird.mockResolvedValueOnce(snapshot("known", "new"));
  await runtime.runPromise(poll);
  const rows = await pg.db.select().from(deliveries).orderBy(deliveries.id);
  expect(
    rows
      .slice(2)
      .map((r) => [r.alertId, r.channelId, r.kind, r.status])
      .sort(),
  ).toEqual([
    ["verfly:known", "two", "ebird", "suppressed"],
    ["verfly:new", "one", "ebird", "suppressed"],
    ["verfly:new", "two", "ebird", "suppressed"],
  ]);
  expect(rows[0]).toMatchObject(known);
  // Even an INSERT discarded by ON CONFLICT consumes a sequence value.
  const {
    rows: [sequence],
  } = await pg.pool.query("SELECT last_value FROM deliveries_id_seq");
  expect(Number(sequence.last_value)).toBe(
    Math.max(...seeded.map((row) => row.id)) + 3,
  );
});

it("rolls back observations and initialization if suppression fails during a poll", async () => {
  await using runtime = makeRuntime();
  const wake = vi.fn();
  const pollAndWake = Ingest.use((ingest) => ingest.poll(Effect.sync(wake)));
  await runtime.runPromise(subscribe("channel", "US-CA"));
  await pg.db.execute(
    sql`ALTER TABLE deliveries ADD CONSTRAINT reject_region_suppression CHECK (status <> 'suppressed')`,
  );
  try {
    fetchEBird.mockResolvedValueOnce(snapshot("history"));
    await runtime.runPromise(pollAndWake);
    expect(wake).not.toHaveBeenCalled();
    expect(await pg.db.select().from(observations)).toEqual([]);
    expect(await pg.db.select().from(initializedEBirdRegions)).toEqual([]);
  } finally {
    await pg.db.execute(
      sql`ALTER TABLE deliveries DROP CONSTRAINT reject_region_suppression`,
    );
  }

  fetchEBird.mockResolvedValueOnce(snapshot("history"));
  await runtime.runPromise(pollAndWake);
  expect(wake).toHaveBeenCalledOnce();
  expect(await pg.db.select().from(deliveries)).toEqual([
    expect.objectContaining({
      alertId: "verfly:history",
      status: "suppressed",
    }),
  ]);
});

it("reestablishes a suppressed baseline after a failed bootstrap fetch for an initialized state", async () => {
  await using runtime = makeRuntime();
  await runtime.runPromise(subscribe("channel", "US-CA"));
  fetchEBird.mockResolvedValueOnce(snapshot());
  await runtime.runPromise(poll);
  expect(await pg.db.select().from(initializedEBirdRegions)).toEqual([
    { stateCode: "US-CA" },
  ]);

  fetchEBird.mockResolvedValueOnce(new Response(null, { status: 404 }));
  await runtime.runPromise(bootstrap);
  expect(await pg.db.select().from(initializedEBirdRegions)).toEqual([]);

  fetchEBird.mockResolvedValueOnce(snapshot("backlog"));
  await runtime.runPromise(poll);
  expect(await pg.db.select().from(deliveries)).toEqual([
    expect.objectContaining({
      alertId: "verfly:backlog",
      status: "suppressed",
    }),
  ]);
});

it("polls two states at once and leaves observations from a cooldown-skipped state pending", async () => {
  await using runtime = makeRuntime();
  const states = ["US-CA", "US-OR", "US-WA"];
  const regionFromUrl = (url: URL) => {
    const region = url.pathname.split("/")[4];
    if (!region) throw new Error(`Missing eBird region in ${url.pathname}`);
    return region;
  };
  const release = Promise.withResolvers<void>();
  try {
    for (const state of states)
      await runtime.runPromise(subscribe(state, state));
    await runtime.runPromise(
      Effect.gen(function* () {
        yield* TestClock.setTime(Date.now());
        fetchEBird.mockImplementation(async () => snapshot());
        yield* bootstrap;
        fetchEBird.mockClear();
        fetchEBird.mockImplementation(async () => {
          await release.promise;
          return new Response(null, {
            headers: { "Retry-After": "60" },
            status: 429,
          });
        });

        const limitedPoll = yield* Effect.forkChild(poll);
        yield* eventually(() => {
          expect(fetchEBird).toHaveBeenCalledTimes(2);
        });
        release.resolve();
        yield* Fiber.join(limitedPoll);

        const requested = fetchEBird.mock.calls.map(([url]) =>
          regionFromUrl(url),
        );
        expect(requested).toHaveLength(2);
        const skipped = states.filter((state) => !requested.includes(state));
        expect(skipped).toHaveLength(1);

        yield* TestClock.adjust("60 seconds");
        fetchEBird.mockImplementation(async (url) => {
          const region = regionFromUrl(url);
          return Response.json([
            {
              ...observation(region),
              locId: `L-${region}`,
              subnational1Code: region,
              subnational2Code: `${region}-001`,
            },
          ]);
        });
        yield* poll;

        const queue = yield* AlertQueue;
        const pending = yield* queue.pendingEBirdAlerts();
        expect(pending.map(({ subId }) => subId)).toEqual(skipped);
      }).pipe(Effect.provide(TestClock.layer())),
    );
  } finally {
    release.resolve();
  }
});

it("polls two states at once and leaves observations from a cooldown-skipped state pending", async () => {
  const runtime = makeRuntime();
  const states = ["US-CA", "US-OR", "US-WA"];
  const regionFromUrl = (url: URL) => {
    const region = url.pathname.split("/")[4];
    if (!region) throw new Error(`Missing eBird region in ${url.pathname}`);
    return region;
  };
  const release = Promise.withResolvers<void>();
  try {
    for (const state of states)
      await runtime.runPromise(subscribe(state, state));
    await runtime.runPromise(
      Effect.gen(function* () {
        yield* TestClock.setTime(Date.now());
        fetchEBird.mockImplementation(async () => snapshot());
        yield* bootstrap;
        fetchEBird.mockClear();
        fetchEBird.mockImplementation(async () => {
          await release.promise;
          return new Response(null, {
            headers: { "Retry-After": "60" },
            status: 429,
          });
        });

        const limitedPoll = yield* Effect.forkChild(poll);
        yield* Effect.promise(() =>
          vi.waitFor(() => expect(fetchEBird).toHaveBeenCalledTimes(2)),
        );
        release.resolve();
        yield* Fiber.join(limitedPoll);

        const requested = fetchEBird.mock.calls.map(([url]) =>
          regionFromUrl(url),
        );
        expect(requested).toHaveLength(2);
        const skipped = states.filter((state) => !requested.includes(state));
        expect(skipped).toHaveLength(1);

        yield* TestClock.adjust("60 seconds");
        fetchEBird.mockImplementation(async (url) => {
          const region = regionFromUrl(url);
          return Response.json([
            {
              ...observation(region),
              locId: `L-${region}`,
              subnational1Code: region,
              subnational2Code: `${region}-001`,
            },
          ]);
        });
        yield* poll;

        const queue = yield* AlertQueue;
        const pending = yield* queue.pendingEBirdAlerts();
        expect(pending.map(({ subId }) => subId)).toEqual(skipped);
      }).pipe(Effect.provide(TestClock.layer())),
    );
  } finally {
    release.resolve();
    await runtime.dispose();
  }
});

it("suppresses history for a subscription added during first-state persistence", async () => {
  await using runtime = makeRuntime();
  const connection = await pg.pool.connect();
  let polling: Promise<void> | undefined;
  let subscribing: Promise<boolean> | undefined;
  try {
    await runtime.runPromise(subscribe("existing-channel", "US-CA"));
    await connection.query("BEGIN");
    await connection.query("LOCK TABLE deliveries IN SHARE MODE");

    fetchEBird.mockResolvedValueOnce(snapshot("history"));
    polling = runtime.runPromise(poll);
    await waitForBlockedLock(pg.pool, "delivery write");

    subscribing = runtime.runPromise(subscribe("arriving-channel", "US-CA"));
    await waitForBlockedLock(pg.pool, "region");
  } finally {
    try {
      await connection.query("ROLLBACK");
      await Promise.all([polling, subscribing]);
    } finally {
      connection.release();
    }
  }

  await expectSuppressedHistory("existing-channel", "arriving-channel");
});
