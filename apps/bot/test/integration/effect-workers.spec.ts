import { once } from "node:events";
import { createServer } from "node:http";
import { NodeHttpServer } from "@effect/platform-node";
import { EBirdClient } from "@scrubjay/ebird/EBirdClient";
import { eq, sql } from "drizzle-orm";
import { ConfigProvider, Effect, Fiber, Layer } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { TestClock } from "effect/testing";
import type { Pool } from "pg";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { AppLive, routerConfig } from "../../../test-api/src/app.ts";
import { DatabaseLive } from "../../src/db/Database.js";
import {
  deliveries,
  initializedEBirdRegions,
  locations,
  observations,
} from "../../src/db/schema.ts";
import { AlertQueueLive } from "../../src/dispatch/AlertQueue.js";
import { AlertSender } from "../../src/dispatch/AlertSender.js";
import { HealthStateLive } from "../../src/health/HealthState.js";
import { Retention, RetentionLive } from "../../src/Retention.js";
import { Workers, WorkersLive } from "../../src/Workers.js";
import type { TestDb } from "../support/db.ts";
import {
  createTestDb,
  seedDelivery,
  seedLocation,
  seedObservation,
  seedSubscription,
  truncateAll,
} from "../support/db.ts";
import { observation } from "../support/ebird.ts";

describe("Effect worker startup", () => {
  let db: TestDb;
  let pool: Pool;
  let baseUrl: string;
  const requests: URL[] = [];
  let beforeResponse = (_url: URL): void | Promise<void> => {};
  let responseStatus = 200;
  let respondEmpty = false;

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", baseUrl);
    requests.push(new URL(url));
    const sequence = requests.length;
    await beforeResponse(url);
    const status =
      request.headers["x-ebirdapitoken"] !== "test-api-key"
        ? 401
        : !/^\/v2\/data\/obs\/US-(CA|OR)\/recent\/notable$/.test(url.pathname)
          ? 404
          : responseStatus;
    if (status === 429) response.setHeader("Retry-After", "120");
    response.writeHead(status, { "Content-Type": "application/json" });
    response.end(
      JSON.stringify(
        respondEmpty || url.pathname.includes("/US-OR/")
          ? []
          : [observation(`poll-${sequence}`)],
      ),
    );
  });

  const send = vi.fn(() => Effect.void);
  const config = (ebirdBaseUrl: string, pollCron?: string) =>
    ConfigProvider.layer(
      ConfigProvider.fromUnknown({
        DATABASE_URL: pool.options.connectionString,
        EBIRD_BASE_URL: ebirdBaseUrl,
        ...(pollCron && { EBIRD_POLL_CRON: pollCron }),
        EBIRD_TOKEN: "test-api-key",
      }),
    );
  const workerLayer = (ebirdBaseUrl = baseUrl, pollCron?: string) =>
    WorkersLive.pipe(
      Layer.provide([AlertQueueLive, HealthStateLive, EBirdClient.layer]),
      Layer.provide([DatabaseLive, Layer.succeed(AlertSender, { send })]),
      Layer.provide(config(ebirdBaseUrl, pollCron)),
    );

  beforeAll(async () => {
    ({ db, pool } = await createTestDb());
    await once(server.listen(0, "127.0.0.1"), "listening");
    const address = server.address();
    if (address === null || typeof address === "string") {
      throw new Error("Test eBird API did not open a TCP listener");
    }
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await Promise.all([
      pool?.end(),
      server.listening &&
        new Promise<void>((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve())),
        ),
    ]);
  });

  beforeEach(async () => {
    send.mockClear();
    requests.length = 0;
    beforeResponse = () => {};
    responseStatus = 200;
    respondEmpty = false;
    await truncateAll(db);
    await seedSubscription(db, { countyCode: "*" });
  });

  it("suppresses the first recovery snapshot and sends the following observation", async () => {
    await Effect.runPromise(
      Effect.gen(function* () {
        const workers = yield* Workers;
        responseStatus = 503;
        yield* workers.ingest;
        responseStatus = 200;
        yield* workers.ingest;
        yield* workers.ingest;
        yield* Effect.promise(() =>
          vi.waitFor(async () => {
            const rows = await db.select().from(deliveries);
            expect(rows).toEqual(
              expect.arrayContaining([
                expect.objectContaining({
                  alertId: "verfly:poll-3",
                  status: "suppressed",
                }),
                expect.objectContaining({
                  alertId: "verfly:poll-4",
                  status: "sent",
                }),
              ]),
            );
            expect(send).toHaveBeenCalledTimes(1);
            expect(requests).toHaveLength(4);
          }),
        );
      }).pipe(Effect.provide(workerLayer(baseUrl, "0 0 1 1 *"))),
    );
  });

  it("honors Retry-After across regions and subsequent polls", async () => {
    await seedSubscription(db, { stateCode: "US-OR" });
    responseStatus = 429;
    await Effect.runPromise(
      Effect.gen(function* () {
        const workers = yield* Workers;
        expect(requests).toHaveLength(1);
        responseStatus = 200;
        yield* TestClock.adjust("119 seconds");
        yield* workers.ingest;
        expect(requests).toHaveLength(1);
        yield* TestClock.adjust("1 second");
        yield* workers.ingest;
        expect(requests).toHaveLength(3);
        expect(send).not.toHaveBeenCalled();
      }).pipe(
        Effect.provide(workerLayer(baseUrl, "0 0 1 1 *")),
        Effect.provide(TestClock.layer()),
      ),
    );
  });

  it("ingests checklist media, replays snapshots, and alerts for a new checklist", async () => {
    const fixture = HttpRouter.serve(AppLive, {
      disableLogger: true,
      routerConfig,
    }).pipe(
      Layer.provideMerge(
        NodeHttpServer.layer(createServer, {
          host: "127.0.0.1",
          port: 0,
        }),
      ),
    );

    await Effect.runPromise(
      Effect.gen(function* () {
        const { address } = yield* HttpServer.HttpServer;
        const fixtureUrl = HttpServer.formatAddress(address);
        const readRows = () =>
          db
            .select()
            .from(observations)
            .orderBy(observations.subId, observations.speciesCode);
        const selectSnapshot = (snapshot: string) =>
          Effect.promise(async () => {
            const response = await fetch(
              `${fixtureUrl}/__test/snapshot/${snapshot}`,
              {
                headers: { "X-eBirdApiToken": "test-api-key" },
                method: "POST",
              },
            );
            expect(response.status).toBe(200);
            await response.text();
          });
        yield* Effect.gen(function* () {
          const workers = yield* Workers;
          const baseline = yield* Effect.promise(readRows);
          const noMedia = { audioCount: 0, photoCount: 0, videoCount: 0 };
          expect(baseline).toEqual([
            expect.objectContaining({
              audioCount: 1,
              howMany: 1,
              photoCount: 2,
              presenceNoted: true,
              speciesCode: "rettro",
              subId: "S100000001",
              videoCount: 1,
            }),
            expect.objectContaining({
              ...noMedia,
              speciesCode: "snoowl1",
              subId: "S100000001",
            }),
            expect.objectContaining({
              ...noMedia,
              speciesCode: "rettro",
              subId: "S100000002",
            }),
            expect.objectContaining({
              ...noMedia,
              howMany: 0,
              presenceNoted: true,
              speciesCode: "grgowl",
              subId: "S100000003",
            }),
          ]);
          const ledger = yield* Effect.promise(() =>
            db.select().from(deliveries),
          );
          expect(ledger).toHaveLength(baseline.length);
          expect(ledger.every(({ status }) => status === "suppressed")).toBe(
            true,
          );
          expect(send).not.toHaveBeenCalled();

          yield* workers.ingest;
          expect(yield* Effect.promise(readRows)).toEqual(baseline);

          yield* selectSnapshot("updated");
          yield* workers.ingest;
          const updated = yield* Effect.promise(readRows);
          expect(updated).toHaveLength(baseline.length + 1);
          expect(updated[0]).toMatchObject({
            audioCount: 1,
            photoCount: 3,
            videoCount: 1,
          });
          expect(updated.at(-1)).toMatchObject({
            ...noMedia,
            speciesCode: "layalb",
            subId: "S100000005",
            videoCount: 1,
          });

          yield* selectSnapshot("malformed");
          yield* workers.ingest;
          expect(yield* Effect.promise(readRows)).toEqual(updated);
          yield* Effect.promise(() =>
            vi.waitFor(async () => {
              const outcomes = await db.select().from(deliveries);
              expect(outcomes).toHaveLength(baseline.length + 1);
              expect(
                outcomes.filter(({ status }) => status === "sent"),
              ).toEqual([
                expect.objectContaining({ alertId: "layalb:S100000005" }),
              ]);
              expect(send).toHaveBeenCalledTimes(1);
            }),
          );
        }).pipe(Effect.provide(workerLayer(fixtureUrl, "0 0 1 1 *")));
      }).pipe(Effect.provide(fixture)),
    );
  });

  it("dispatches at the next minute when EBIRD_POLL_CRON is overridden", async () => {
    const quarter = 15 * 60_000;
    const lastQuarter = Math.floor(Date.now() / quarter) * quarter;
    await Effect.runPromise(
      TestClock.setTime(lastQuarter + 30_000).pipe(
        Effect.andThen(
          Effect.gen(function* () {
            yield* Workers;
            yield* TestClock.adjust("29 seconds");
            expect(requests).toHaveLength(1);
            expect(send).not.toHaveBeenCalled();
            yield* TestClock.adjust("1 second");
            yield* Effect.promise(() =>
              vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1)),
            );
          }).pipe(Effect.provide(workerLayer(baseUrl, "* * * * *"))),
        ),
        Effect.provide(TestClock.layer()),
      ),
    );
  });

  it("suppresses every startup batch and dispatches a region while the next poll is blocked", async () => {
    await seedSubscription(db, { stateCode: "US-OR" });
    await seedLocation(db);
    await db.execute(sql`
      INSERT INTO observations (
        species_code, sub_id, location_id, common_name, scientific_name,
        observation_date, observation_reviewed, observation_valid,
        has_comments, presence_noted, how_many
      )
      SELECT 'filler', 'seed-' || i, 'L001', 'Vermilion Flycatcher',
        'Pyrocephalus rubinus', CURRENT_TIMESTAMP, true, true, false, true, 1
      FROM generate_series(1, 5000) AS i
    `);

    const quarterHour = 15 * 60_000;
    const lastQuarter = Math.floor(Date.now() / quarterHour) * quarterHour;
    await Effect.runPromise(
      TestClock.setTime(lastQuarter - 30_000).pipe(
        Effect.andThen(
          Effect.gen(function* () {
            yield* Workers;
            const startup = yield* Effect.promise(() =>
              db.select().from(deliveries),
            );
            expect(startup).toHaveLength(5001);
            expect(startup.every(({ status }) => status === "suppressed")).toBe(
              true,
            );
            expect(send).not.toHaveBeenCalled();
            expect(
              requests.map(({ pathname, search }) => pathname + search),
            ).toEqual(
              expect.arrayContaining([
                "/v2/data/obs/US-CA/recent/notable?back=7&detail=full",
                "/v2/data/obs/US-OR/recent/notable?back=7&detail=full",
              ]),
            );

            const blockedResponse = Promise.withResolvers<void>();
            const polled: string[] = [];
            beforeResponse = (url) => {
              polled.push(url.pathname);
              if (polled.length === 2) return blockedResponse.promise;
              // Use the California fixture for the first scheduled request
              // regardless of PostgreSQL's order for the distinct regions.
              url.pathname = "/v2/data/obs/US-CA/recent/notable";
            };
            yield* Effect.gen(function* () {
              yield* TestClock.adjust("30 seconds");
              yield* Effect.promise(() =>
                vi.waitFor(async () => {
                  expect(polled).toHaveLength(2);
                  const rows = await db.select().from(deliveries);
                  expect(rows).toHaveLength(5002);
                  expect(
                    rows.filter(({ status }) => status === "sent"),
                  ).toEqual([
                    expect.objectContaining({
                      channelId: "CH1",
                      kind: "ebird",
                    }),
                  ]);
                  expect(send).toHaveBeenCalledExactlyOnceWith(
                    "CH1",
                    expect.anything(),
                  );
                }),
              );
            }).pipe(
              Effect.ensuring(Effect.sync(() => blockedResponse.resolve())),
            );
          }).pipe(Effect.provide(workerLayer())),
        ),
        Effect.provide(TestClock.layer()),
      ),
    );
  });

  it.each([
    "HTTP failure",
    "persistence failure",
    "empty response",
  ] as const)("wakes dispatch only on a successful regional poll with %s", async (outcome) => {
    const quarterHour = 15 * 60_000;
    const lastQuarter = Math.floor(Date.now() / quarterHour) * quarterHour;
    await Effect.runPromise(
      TestClock.setTime(lastQuarter + 1_000).pipe(
        Effect.andThen(
          Effect.gen(function* () {
            const workers = yield* Workers;
            yield* Effect.promise(async () => {
              await seedLocation(db);
              await seedObservation(db);
            });

            if (outcome === "HTTP failure") {
              beforeResponse = (url) => {
                url.pathname =
                  "/v2/data/obs/invalid-fixture-region/recent/notable";
              };
            }
            if (outcome === "persistence failure") {
              yield* Effect.promise(() =>
                db.execute(sql`
                ALTER TABLE observations
                ADD CONSTRAINT reject_regional_upsert CHECK (false) NOT VALID
              `),
              );
            }

            if (outcome !== "empty response") {
              yield* workers.ingest.pipe(
                Effect.ensuring(
                  outcome === "persistence failure"
                    ? Effect.promise(() =>
                        db.execute(sql`
                      ALTER TABLE observations DROP CONSTRAINT reject_regional_upsert
                    `),
                      )
                    : Effect.void,
                ),
              );
              yield* TestClock.adjust("1 minute");
              // Give any unintended wake time to reach the sender.
              yield* Effect.promise(
                () => new Promise((resolve) => setTimeout(resolve, 200)),
              );
              expect(send).not.toHaveBeenCalled();
            }

            beforeResponse = () => {};
            respondEmpty = true;
            yield* workers.ingest;
            yield* Effect.promise(() =>
              vi.waitFor(async () => {
                const sent = await db
                  .select()
                  .from(deliveries)
                  .where(eq(deliveries.status, "sent"));
                expect(sent).toEqual([
                  expect.objectContaining({ alertId: "verfly:S001" }),
                ]);
              }),
            );
            expect(
              yield* Effect.promise(() => db.select().from(observations)),
            ).toHaveLength(2);
          }).pipe(Effect.provide(workerLayer())),
        ),
        Effect.provide(TestClock.layer()),
      ),
    );
  });

  it("fails worker startup when PostgreSQL refuses to record suppression", async () => {
    await db.insert(initializedEBirdRegions).values({ stateCode: "US-CA" });
    await db.execute(sql`
      ALTER TABLE deliveries
      ADD CONSTRAINT reject_startup_suppression CHECK (status <> 'suppressed')
    `);
    const lock = await pool.connect();
    try {
      await lock.query("BEGIN");
      await lock.query("LOCK TABLE deliveries IN SHARE MODE");
      await Effect.runPromise(
        Effect.gen(function* () {
          yield* TestClock.setTime(Date.now());
          const startup = yield* Effect.service(Workers).pipe(
            Effect.provide(workerLayer()),
            Effect.forkChild,
          );
          // Block the suppression write while allowing dispatch reads.
          yield* Effect.promise(() =>
            vi.waitFor(async () => {
              const pendingWrite = await pool.query(
                `SELECT 1 FROM pg_locks
                 WHERE database = (SELECT oid FROM pg_database WHERE datname = current_database())
                 AND relation = 'deliveries'::regclass
                 AND mode = 'RowExclusiveLock' AND NOT granted`,
              );
              expect(pendingWrite.rowCount).toBe(1);
            }),
          );
          // Bootstrap must finish before the next scheduled poll can wake dispatch.
          const pollsDuringBootstrap = requests.length;
          yield* TestClock.adjust("15 minutes");
          expect(requests).toHaveLength(pollsDuringBootstrap);
          expect(send).not.toHaveBeenCalled();
          yield* Effect.promise(() => lock.query("ROLLBACK"));

          const startupResult = yield* Effect.result(Fiber.join(startup));
          expect(startupResult).toMatchObject({
            _tag: "Failure",
            failure: {
              message: expect.stringMatching(
                /reject_startup_suppression|insert into/i,
              ),
            },
          });
        }).pipe(Effect.provide(TestClock.layer())),
      );

      expect(await db.select().from(observations)).toHaveLength(1);
      expect(await db.select().from(deliveries)).toHaveLength(0);
      expect(send).not.toHaveBeenCalled();
    } finally {
      await lock.query("ROLLBACK");
      lock.release();
      await db.execute(
        sql`ALTER TABLE deliveries DROP CONSTRAINT reject_startup_suppression`,
      );
    }
  });

  it("prunes aged history and removes orphaned locations", async () => {
    const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);
    await seedLocation(db, { id: "old" });
    await seedLocation(db, { id: "orphan" });
    await seedLocation(db, { id: "recent" });
    await seedObservation(db, {
      createdAt: daysAgo(15),
      locId: "old",
      subId: "old",
    });
    await seedObservation(db, {
      createdAt: daysAgo(13),
      locId: "recent",
      subId: "recent",
    });
    await seedDelivery(db, { alertId: "old", sentAt: daysAgo(31) });
    await seedDelivery(db, { alertId: "null", sentAt: null });
    await seedDelivery(db, { alertId: "recent", sentAt: daysAgo(29) });

    await Effect.runPromise(
      Effect.service(Retention).pipe(
        Effect.flatten,
        Effect.provide(
          RetentionLive.pipe(
            Layer.provide(DatabaseLive),
            Layer.provide(config(baseUrl)),
          ),
        ),
      ),
    );

    expect(
      await db.select({ subId: observations.subId }).from(observations),
    ).toEqual([{ subId: "recent" }]);
    expect(await db.select({ id: locations.id }).from(locations)).toEqual([
      { id: "recent" },
    ]);
    expect(
      await db.select({ alertId: deliveries.alertId }).from(deliveries),
    ).toEqual([{ alertId: "recent" }]);
  });
});
