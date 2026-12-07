import { createServer } from "node:http";
import { NodeHttpServer } from "@effect/platform-node";
import { EBirdClient } from "@scrubjay/ebird/EBirdClient";
import { eq, sql } from "drizzle-orm";
import { Effect, Fiber, Layer } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { TestClock } from "effect/testing";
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
import {
  integrationDatabase,
  seedDelivery,
  seedLocation,
  seedObservation,
  seedObservationSeries,
  seedSubscription,
  testConfig,
  waitForBlockedLock,
} from "../support/db.ts";
import { observation } from "../support/ebird.ts";
import { eventually } from "../support/eventually.ts";

import { listen } from "../support/listen.ts";

describe("Effect worker startup", () => {
  const pg = integrationDatabase();
  let baseUrl: string;
  const requests: URL[] = [];
  let beforeResponse = (_url: URL): void | Promise<void> => {};
  let responseStatus = 200;
  let respondEmpty = false;
  let snapshot: ReturnType<typeof observation>[] | undefined;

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
          : (snapshot ?? [observation(`poll-${sequence}`)]),
      ),
    );
  });

  const send = vi.fn<typeof AlertSender.Service.send>(() => Effect.void);
  const expectSuppressed = async (count: number) => {
    const rows = await pg.db
      .select({ status: deliveries.status })
      .from(deliveries);
    expect(rows).toHaveLength(count);
    expect(rows.every((row) => row.status === "suppressed")).toBe(true);
    expect(send).not.toHaveBeenCalled();
  };
  const config = (ebirdBaseUrl: string, pollCron?: string) =>
    testConfig(pg.pool, {
      EBIRD_BASE_URL: ebirdBaseUrl,
      ...(pollCron && { EBIRD_POLL_CRON: pollCron }),
      EBIRD_TOKEN: "test-api-key",
    });
  const workerLayer = (ebirdBaseUrl = baseUrl, pollCron?: string) =>
    WorkersLive.pipe(
      Layer.provide([AlertQueueLive, HealthStateLive, EBirdClient.layer]),
      Layer.provide([DatabaseLive, Layer.succeed(AlertSender, { send })]),
      Layer.provide(config(ebirdBaseUrl, pollCron)),
    );

  const runScheduled = (
    offset: number,
    check: Effect.Effect<void, unknown, Workers>,
    cron?: string,
  ) => {
    const quarter = 15 * 60_000;
    const start = Math.floor(Date.now() / quarter) * quarter + offset;
    return Effect.runPromise(
      TestClock.setTime(start).pipe(
        Effect.andThen(check.pipe(Effect.provide(workerLayer(baseUrl, cron)))),
        Effect.provide(TestClock.layer()),
      ),
    );
  };

  beforeAll(async () => {
    baseUrl = `http://127.0.0.1:${await listen(server)}`;
  });

  afterAll(async () => {
    if (server.listening) await server[Symbol.asyncDispose]();
  });

  beforeEach(async () => {
    send.mockClear();
    requests.length = 0;
    beforeResponse = () => {};
    responseStatus = 200;
    respondEmpty = false;
    snapshot = undefined;
    await seedSubscription(pg.db, { countyCode: "*" });
  });

  const runWorkersAt = <A>(
    time: number,
    use: (workers: typeof Workers.Service) => Effect.Effect<A>,
    pollCron = "0 0 1 1 *",
  ) =>
    Effect.runPromise(
      TestClock.setTime(time).pipe(
        Effect.andThen(
          Workers.use(use).pipe(Effect.provide(workerLayer(baseUrl, pollCron))),
        ),
        Effect.provide(TestClock.layer()),
      ),
    );

  it("recovers quick-restart alerts once and suppresses an oversized channel backlog", async () => {
    await seedSubscription(pg.db, {
      channelId: "CH2",
      countyCode: "US-CA-085",
    });
    await runWorkersAt(Date.now() - 40 * 60_000, ({ ingest }) =>
      Effect.gen(function* () {
        snapshot = [observation("poll-1")];
        yield* TestClock.adjust("20 minutes");
        yield* ingest.pipe(Effect.orDie);
      }),
    );

    snapshot = [
      observation("poll-1"),
      observation("recover"),
      ...Array.from({ length: 5 }, (_, i) => ({
        ...observation(`overflow-${i}`),
        locId: "L002",
        subnational2Code: "US-CA-001",
        subnational2Name: "Alameda",
      })),
    ];
    await runWorkersAt(Date.now(), () =>
      Effect.promise(() =>
        vi.waitFor(async () => {
          const rows = await pg.db.select().from(deliveries);
          expect(
            rows.filter(({ channelId }) => channelId === "CH1"),
          ).toHaveLength(7);
          expect(rows.filter(({ status }) => status === "sent")).toEqual([
            expect.objectContaining({
              alertId: "verfly:recover",
              channelId: "CH2",
            }),
          ]);
          expect(send).toHaveBeenCalledTimes(1);
          expect(send.mock.calls[0]?.[0]).toBe("CH2");
          expect(send.mock.calls[0]?.[1].embeds?.[0]?.url).toBe(
            "https://ebird.org/checklist/recover",
          );
        }),
      ),
    );
    await runWorkersAt(Date.now(), ({ ingest }) =>
      Effect.gen(function* () {
        yield* ingest.pipe(Effect.orDie);
        const rows = yield* Effect.promise(() =>
          pg.db.select().from(deliveries),
        );
        expect(rows.filter(({ status }) => status === "sent")).toHaveLength(1);
        expect(send).toHaveBeenCalledTimes(1);
      }),
    );
  });

  it("suppresses the backlog after three days down and sends the next new alert", async () => {
    const restartAt = Math.floor(Date.now() / 60_000) * 60_000 + 59_000;
    await runWorkersAt(restartAt - 3 * 86_400_000, () => Effect.void);
    snapshot = [observation("poll-1"), observation("downtime")];

    await runWorkersAt(
      restartAt,
      () =>
        Effect.gen(function* () {
          const startup = yield* Effect.promise(() =>
            pg.db.select().from(deliveries),
          );
          expect(startup).toEqual(
            expect.arrayContaining([
              expect.objectContaining({
                alertId: "verfly:downtime",
                status: "suppressed",
              }),
            ]),
          );
          expect(send).not.toHaveBeenCalled();

          snapshot?.push(observation("live"));
          yield* TestClock.adjust("1 second");
          yield* Effect.promise(() =>
            vi.waitFor(async () => {
              const rows = await pg.db.select().from(deliveries);
              expect(rows.filter(({ status }) => status === "sent")).toEqual([
                expect.objectContaining({
                  alertId: "verfly:live",
                  channelId: "CH1",
                }),
              ]);
              expect(send).toHaveBeenCalledTimes(1);
            }),
          );
        }),
      "* * * * *",
    );
  });

  it("suppresses the recovery snapshot and dispatches the next observation on the configured cron", async () => {
    await runScheduled(
      30_000,
      Effect.gen(function* () {
        const workers = yield* Workers;
        responseStatus = 503;
        yield* workers.ingest;
        responseStatus = 200;
        yield* workers.ingest;
        yield* TestClock.adjust("29 seconds");
        expect(requests).toHaveLength(3);
        expect(send).not.toHaveBeenCalled();
        yield* TestClock.adjust("1 second");
        yield* eventually(async () => {
          const rows = await pg.db.select().from(deliveries);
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
          const description = send.mock.calls[0]?.[1].embeds?.[0]?.description;
          const link = description?.match(/\[Get directions\]\(([^)]+)\)/)?.[1];
          expect(link).toBeDefined();
          const directions = new URL(link ?? "");
          expect(directions.origin + directions.pathname).toBe(
            "https://www.google.com/maps/dir/",
          );
          expect(directions.searchParams.get("api")).toBe("1");
          const [lat, lng] =
            directions.searchParams.get("destination")?.split(",") ?? [];
          expect(Number(lat)).toBeCloseTo(37.3, 5);
          expect(Number(lng)).toBe(-122);
          expect(requests).toHaveLength(4);
        });
      }),
      "* * * * *",
    );
  });

  it("honors Retry-After across regions and subsequent polls", async () => {
    await seedSubscription(pg.db, { stateCode: "US-OR" });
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
          pg.db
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
          expect(baseline).toMatchObject([
            {
              audioCount: 1,
              howMany: 1,
              photoCount: 2,
              presenceNoted: true,
              speciesCode: "rettro",
              subId: "S100000001",
              videoCount: 1,
            },
            {
              ...noMedia,
              speciesCode: "snoowl1",
              subId: "S100000001",
            },
            {
              ...noMedia,
              speciesCode: "rettro",
              subId: "S100000002",
            },
            {
              ...noMedia,
              howMany: 0,
              presenceNoted: true,
              speciesCode: "grgowl",
              subId: "S100000003",
            },
          ]);
          yield* Effect.promise(() => expectSuppressed(baseline.length));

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
          yield* eventually(async () => {
            const outcomes = await pg.db.select().from(deliveries);
            expect(outcomes).toHaveLength(baseline.length + 1);
            expect(outcomes.filter(({ status }) => status === "sent")).toEqual([
              expect.objectContaining({ alertId: "layalb:S100000005" }),
            ]);
            expect(send).toHaveBeenCalledTimes(1);
          });
        }).pipe(Effect.provide(workerLayer(fixtureUrl, "0 0 1 1 *")));
      }).pipe(Effect.provide(fixture)),
    );
  });

  it("suppresses every startup batch and dispatches a region while the next poll is blocked", async () => {
    await seedSubscription(pg.db, { stateCode: "US-OR" });
    await seedLocation(pg.db);
    await seedObservationSeries(pg.db, 5000, {
      confirmed: true,
      locId: sql`'L001'`,
      presenceNoted: true,
      speciesCode: sql`'filler'`,
      subId: sql`'seed-' || i`,
    });

    await runScheduled(
      -30_000,
      Effect.gen(function* () {
        yield* Workers;
        yield* Effect.promise(() => expectSuppressed(5001));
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
          yield* eventually(async () => {
            expect(polled).toHaveLength(2);
            const rows = await pg.db.select().from(deliveries);
            expect(rows).toHaveLength(5002);
            expect(rows.filter(({ status }) => status === "sent")).toEqual([
              expect.objectContaining({
                channelId: "CH1",
                kind: "ebird",
              }),
            ]);
            expect(send).toHaveBeenCalledExactlyOnceWith(
              "CH1",
              expect.anything(),
            );
          });
        }).pipe(Effect.ensuring(Effect.sync(() => blockedResponse.resolve())));
      }),
    );
  });

  it.each([
    "HTTP failure",
    "persistence failure",
  ] as const)("wakes dispatch only on a successful regional poll with %s", async (outcome) => {
    await runScheduled(
      1_000,
      Effect.gen(function* () {
        const workers = yield* Workers;
        yield* Effect.promise(async () => {
          await seedLocation(pg.db);
          await seedObservation(pg.db);
        });

        if (outcome === "HTTP failure") {
          responseStatus = 404;
        }
        if (outcome === "persistence failure") {
          yield* Effect.promise(() =>
            pg.db.execute(sql`
          ALTER TABLE observations
          ADD CONSTRAINT reject_regional_upsert CHECK (false) NOT VALID
        `),
          );
        }

        yield* workers.ingest.pipe(
          Effect.ensuring(
            outcome === "persistence failure"
              ? Effect.promise(() =>
                  pg.db.execute(sql`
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

        responseStatus = 200;
        respondEmpty = true;
        yield* workers.ingest;
        yield* eventually(async () => {
          const sent = await pg.db
            .select()
            .from(deliveries)
            .where(eq(deliveries.status, "sent"));
          expect(sent).toEqual([
            expect.objectContaining({ alertId: "verfly:S001" }),
          ]);
        });
        expect(
          yield* Effect.promise(() => pg.db.select().from(observations)),
        ).toHaveLength(2);
      }),
    );
  });

  it("fails worker startup when PostgreSQL refuses to record suppression", async () => {
    await pg.db.insert(initializedEBirdRegions).values({ stateCode: "US-CA" });
    await pg.db.execute(sql`
      ALTER TABLE deliveries
      ADD CONSTRAINT reject_startup_suppression CHECK (status <> 'suppressed')
    `);
    const lock = await pg.pool.connect();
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
            waitForBlockedLock(pg.pool, "delivery write"),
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

      expect(await pg.db.select().from(observations)).toHaveLength(1);
      expect(await pg.db.select().from(deliveries)).toHaveLength(0);
      expect(send).not.toHaveBeenCalled();
    } finally {
      await lock.query("ROLLBACK");
      lock.release();
      await pg.db.execute(
        sql`ALTER TABLE deliveries DROP CONSTRAINT reject_startup_suppression`,
      );
    }
  });

  it("prunes aged history and removes orphaned locations", async () => {
    const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);
    await seedLocation(pg.db, { id: "old" });
    await seedLocation(pg.db, { id: "orphan" });
    await seedLocation(pg.db, { id: "recent" });
    await seedObservation(pg.db, {
      createdAt: daysAgo(15),
      locId: "old",
      subId: "old",
    });
    await seedObservation(pg.db, {
      createdAt: daysAgo(13),
      locId: "recent",
      subId: "recent",
    });
    await seedDelivery(pg.db, { alertId: "old", sentAt: daysAgo(31) });
    await seedDelivery(pg.db, { alertId: "null", sentAt: null });
    await seedDelivery(pg.db, { alertId: "recent", sentAt: daysAgo(29) });

    await Effect.runPromise(
      Retention.use((prune) => prune).pipe(
        Effect.provide(RetentionLive),
        Effect.provide(DatabaseLive),
        Effect.provide(config(baseUrl)),
      ),
    );

    expect(
      await pg.db.select({ subId: observations.subId }).from(observations),
    ).toEqual([{ subId: "recent" }]);
    expect(await pg.db.select({ id: locations.id }).from(locations)).toEqual([
      { id: "recent" },
    ]);
    expect(
      await pg.db.select({ alertId: deliveries.alertId }).from(deliveries),
    ).toEqual([{ alertId: "recent" }]);
  });
});
