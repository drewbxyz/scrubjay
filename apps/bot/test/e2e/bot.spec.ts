import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { createServer as createTcpServer } from "node:net";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { expect, it, vi } from "vitest";
import { type WebSocket, WebSocketServer } from "ws";
import { createTestDb, seedSubscription } from "../support/db.ts";
import { observation } from "../support/ebird.ts";

const applicationId = "123456789012345678";
const channelId = "234567890123456789";
const guildId = "345678901234567890";
const token = "fixture-discord-token";
const ebirdToken = "fixture-ebird-token";

it("upgrades the Nest database on startup, suppresses startup observations, handles Discord events, and shuts down", async () => {
  const { db, pool } = await createTestDb({ migrated: false });
  const received: { method?: string; path?: string; body: unknown }[] = [];
  const unexpected: string[] = [];
  const ready = Promise.withResolvers<WebSocket>();
  let gatewayUrl = "";
  let identify: unknown;
  let sequence = 0;
  const dispatch = (socket: WebSocket, type: string, data: unknown) =>
    socket.send(JSON.stringify({ d: data, op: 0, s: ++sequence, t: type }));

  const server = createServer(async (request, response) => {
    const path = request.url;
    const method = request.method;
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString();
    const body: unknown = raw ? JSON.parse(raw) : undefined;
    received.push({ body, method, path });

    let reply: unknown;
    if (
      path === "/v2/data/obs/US-CA/recent/notable?back=7&detail=full" &&
      request.headers["x-ebirdapitoken"] === ebirdToken
    ) {
      reply = [observation("startup")];
    } else if (
      path === "/v2/ref/taxonomy/ebird?fmt=json" &&
      !request.headers["x-ebirdapitoken"]
    ) {
      reply = [
        {
          category: "species",
          comName: "Northern Cardinal",
          sciName: "Cardinalis cardinalis",
          speciesCode: "norcar",
        },
        {
          category: "species",
          comName: "Vermilion Flycatcher",
          sciName: "Pyrocephalus rubinus",
          speciesCode: "verfly",
        },
      ];
    } else if (request.headers.authorization === `Bot ${token}`) {
      switch (`${method} ${path}`) {
        case "GET /api/v10/gateway/bot":
          reply = {
            session_start_limit: {
              max_concurrency: 1,
              remaining: 1000,
              reset_after: 0,
              total: 1000,
            },
            shards: 1,
            url: gatewayUrl,
          };
          break;
        case "GET /api/v10/applications/@me":
          reply = { id: applicationId };
          break;
        case `PUT /api/v10/applications/${applicationId}/guilds/${guildId}/commands`:
          reply = [];
          break;
        case `GET /api/v10/channels/${channelId}/messages/fixture-message`:
          reply = {
            author: { id: applicationId },
            embeds: [
              {
                title: "Vermilion Flycatcher - Santa Clara",
                url: "https://ebird.org/checklist/startup",
              },
            ],
            reactions: [{ count: 3, emoji: { id: null, name: "👎" } }],
          };
          break;
      }
    }
    if (path?.startsWith("/api/v10/interactions/") && method === "POST") {
      reply = {};
    }
    if (
      path?.startsWith(`/api/v10/webhooks/${applicationId}/`) &&
      method === "PATCH"
    ) {
      reply = {};
    }
    if (reply === undefined) {
      unexpected.push(`${method} ${path}`);
      response.writeHead(404, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ code: 0, message: "Unexpected request" }));
      return;
    }
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify(reply));
  });
  const gateway = new WebSocketServer({ path: "/gateway", server });
  gateway.on("connection", (socket) => {
    socket.send(JSON.stringify({ d: { heartbeat_interval: 1_000 }, op: 10 }));
    socket.on("message", (data) => {
      const payload = JSON.parse(data.toString());
      if (payload.op === 2) {
        identify = payload.d;
        dispatch(socket, "READY", {
          resume_gateway_url: gatewayUrl,
          session_id: "fixture-session",
        });
        ready.resolve(socket);
      }
      if (payload.op === 1) socket.send(JSON.stringify({ op: 11 }));
    });
  });

  let child: ReturnType<typeof spawn> | undefined;
  let closed: Promise<unknown[]> | undefined;
  try {
    // The Nest release applied the first seven migrations using the old journal format.
    await pool.query(`
      CREATE SCHEMA drizzle;
      CREATE TABLE drizzle.__drizzle_migrations (id serial PRIMARY KEY, hash text NOT NULL, created_at bigint)
    `);
    const migrations = readMigrationFiles({
      migrationsFolder: fileURLToPath(
        new URL("../../drizzle/", import.meta.url),
      ),
    });
    for (const migration of migrations.slice(0, 7)) {
      for (const statement of migration.sql) await pool.query(statement);
      await pool.query(
        "INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ($1, $2)",
        [migration.hash, migration.folderMillis],
      );
    }
    await pool.query(
      "insert into filtered_species (channel_id, common_name) values ($1, $2)",
      [channelId, "Northern Cardinal"],
    );
    await seedSubscription(db, { channelId, countyCode: "*" });
    await seedSubscription(db, {
      channelId: "existing-pa-channel",
      countyCode: "*",
      stateCode: "US-PA",
    });
    await once(server.listen(0, "127.0.0.1"), "listening");
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Missing fixture address");
    const fixtureUrl = `http://127.0.0.1:${address.port}`;
    gatewayUrl = `ws://127.0.0.1:${address.port}/gateway`;

    const reservation = createTcpServer();
    await once(reservation.listen(0, "127.0.0.1"), "listening");
    const socketAddress = reservation.address();
    await new Promise<void>((resolve, reject) =>
      reservation.close((error) => (error ? reject(error) : resolve())),
    );
    if (!socketAddress || typeof socketAddress === "string")
      throw new Error("Missing health port");
    const healthUrl = `http://127.0.0.1:${socketAddress.port}/health`;

    child = spawn(
      process.execPath,
      ["--enable-source-maps", "../../dist/main.js"],
      {
        cwd: new URL(".", import.meta.url),
        env: {
          DATABASE_URL: pool.options.connectionString,
          DEVELOPMENT_GUILD_ID: guildId,
          DISCORD_API_BASE_URL: `${fixtureUrl}/api/v10`,
          DISCORD_BOT_TOKEN: token,
          DISCORD_GATEWAY_URL: gatewayUrl,
          EBIRD_ALLOWED_STATES: "US-CA, US-NC",
          EBIRD_BASE_URL: fixtureUrl,
          EBIRD_POLL_CRON: "0 0 29 2 *",
          EBIRD_TOKEN: ebirdToken,
          OTEL_LOGS_EXPORTER: "none",
          OTEL_METRICS_EXPORTER: "none",
          OTEL_TRACES_EXPORTER: "none",
          PORT: String(socketAddress.port),
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    closed = once(child, "close");
    const output: string[] = [];
    child.stdout?.on("data", (chunk) => output.push(String(chunk)));
    child.stderr?.on("data", (chunk) => output.push(String(chunk)));

    await vi.waitFor(
      async () => {
        const response = await fetch(healthUrl).catch((cause) => {
          throw new Error(
            output.join("\n") || "Health listener is still starting",
            { cause },
          );
        });
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({
          info: {
            database: { status: "up" },
            dispatch: {
              last24h: { expired: 0, failed: 0, sent: 0, suppressed: 1 },
            },
            ingest: {
              regions: {
                "US-CA": { lastSuccessAt: expect.any(String), stale: false },
              },
              sources: ["US-CA"],
            },
          },
          status: "ok",
        });
      },
      { timeout: 5_000 },
    );

    await vi.waitFor(
      () => {
        expect(received).toContainEqual({
          body: expect.arrayContaining([
            expect.objectContaining({ name: "ping" }),
            expect.objectContaining({
              default_member_permissions: "8",
              name: "subscription",
              options: expect.arrayContaining([
                expect.objectContaining({
                  name: "add",
                  options: [
                    expect.objectContaining({
                      autocomplete: true,
                      name: "region",
                    }),
                  ],
                }),
              ]),
            }),
          ]),
          method: "PUT",
          path: `/api/v10/applications/${applicationId}/guilds/${guildId}/commands`,
        });
        expect(identify, output.join("\n")).toMatchObject({
          intents: 1537,
          token,
        });
      },
      { timeout: 5_000 },
    );
    expect((await fetch(new URL("/missing", healthUrl))).status).toBe(404);
    const socket = await ready.promise;
    const interactionId = (
      (BigInt(Date.now()) - 1_420_070_400_000n) <<
      22n
    ).toString();
    dispatch(socket, "INTERACTION_CREATE", {
      application_id: applicationId,
      channel: { id: channelId, type: 0 },
      data: { name: "ping", type: 1 },
      guild_id: guildId,
      id: interactionId,
      token: "fixture-interaction",
      type: 2,
    });
    dispatch(socket, "MESSAGE_REACTION_ADD", {
      channel_id: channelId,
      emoji: { id: null, name: "👎" },
      member: { user: { bot: false } },
      message_id: "fixture-message",
    });

    await vi.waitFor(
      async () => {
        expect(received).toContainEqual({
          body: {
            data: {
              allowed_mentions: { parse: [] },
              content: expect.stringMatching(/^Pong! Latency: \d+ms$/),
            },
            type: 4,
          },
          method: "POST",
          path: `/api/v10/interactions/${interactionId}/fixture-interaction/callback?with_response=true`,
        });
        expect(
          (
            await pool.query(
              "select channel_id, common_name, species_code from filtered_species order by common_name",
            )
          ).rows,
        ).toEqual([
          {
            channel_id: channelId,
            common_name: "Northern Cardinal",
            species_code: "norcar",
          },
          {
            channel_id: channelId,
            common_name: "Vermilion Flycatcher",
            species_code: "verfly",
          },
        ]);
      },
      { timeout: 5_000 },
    );

    const subscriptionInteraction = (
      type: number,
      token: string,
      value: string,
      permissions = "8",
    ) =>
      dispatch(socket, "INTERACTION_CREATE", {
        application_id: applicationId,
        channel: { id: channelId, type: 0 },
        data: {
          name: "subscription",
          options: [
            {
              name: "add",
              options: [
                {
                  ...(type === 4 ? { focused: true } : {}),
                  name: "region",
                  type: 3,
                  value,
                },
              ],
              type: 1,
            },
          ],
          type: 1,
        },
        guild_id: guildId,
        id: interactionId,
        member: { permissions },
        token,
        type,
      });
    const choicesFor = async (token: string) =>
      vi.waitFor(() => {
        const callback = received.find(
          ({ path }) =>
            path ===
            `/api/v10/interactions/${interactionId}/${token}/callback?with_response=true`,
        );
        expect(callback?.body).toMatchObject({
          data: { choices: expect.any(Array) },
          type: 8,
        });
        return (
          callback?.body as {
            data: { choices: { name: string; value: string }[] };
          }
        ).data.choices;
      });

    subscriptionInteraction(4, "fixture-default-regions", "");
    expect(await choicesFor("fixture-default-regions")).toEqual([
      { name: "California — all counties", value: "US-CA" },
      { name: "North Carolina — all counties", value: "US-NC" },
    ]);
    subscriptionInteraction(4, "fixture-county", "santa clara ca");
    const [county] = await choicesFor("fixture-county");
    expect(county).toEqual({ name: "Santa Clara, CA", value: "US-CA-085" });
    subscriptionInteraction(4, "fixture-state", "north carolina");
    const [state] = await choicesFor("fixture-state");
    expect(state).toEqual({
      name: "North Carolina — all counties",
      value: "US-NC",
    });
    subscriptionInteraction(4, "fixture-broad", "california");
    expect(await choicesFor("fixture-broad")).toHaveLength(25);
    subscriptionInteraction(4, "fixture-outside-allowlist", "allegheny pa");
    expect(await choicesFor("fixture-outside-allowlist")).toEqual([]);
    subscriptionInteraction(4, "fixture-denied", "santa clara ca", "0");
    expect(await choicesFor("fixture-denied")).toEqual([]);
    const ebirdRequests = received
      .flatMap(({ path }) => (path?.startsWith("/v2/") ? [path] : []))
      .sort();
    expect(ebirdRequests).toEqual([
      "/v2/data/obs/US-CA/recent/notable?back=7&detail=full",
      "/v2/ref/taxonomy/ebird?fmt=json",
    ]);

    subscriptionInteraction(2, "fixture-add-county", county?.value ?? "");
    subscriptionInteraction(2, "fixture-add-state", state?.value ?? "");
    subscriptionInteraction(2, "fixture-add-code", " us-nc-109 ");
    subscriptionInteraction(2, "fixture-add-blocked", " us-pa-003 ");
    await vi.waitFor(async () => {
      for (const [token, content] of [
        [
          "fixture-add-code",
          "Subscribed to eBird observations for Lincoln, NC (US-NC-109).",
        ],
        [
          "fixture-add-state",
          "Subscribed to eBird observations for North Carolina — all counties (US-NC).",
        ],
      ]) {
        expect(received).toContainEqual({
          body: expect.objectContaining({ content }),
          method: "PATCH",
          path: `/api/v10/webhooks/${applicationId}/${token}/messages/@original`,
        });
      }
      expect(received).toContainEqual({
        body: expect.objectContaining({
          content:
            "Subscriptions in US-PA are disabled on this ScrubJay deployment.",
        }),
        method: "PATCH",
        path: `/api/v10/webhooks/${applicationId}/fixture-add-blocked/messages/@original`,
      });
      expect(
        (
          await pool.query(
            "SELECT state_code, county_code FROM channel_ebird_subscriptions WHERE channel_id = $1 AND active ORDER BY state_code, county_code",
            [channelId],
          )
        ).rows,
      ).toEqual([
        { county_code: "*", state_code: "US-CA" },
        { county_code: "US-CA-085", state_code: "US-CA" },
        { county_code: "*", state_code: "US-NC" },
        { county_code: "US-NC-109", state_code: "US-NC" },
      ]);
    });

    const journal = await pool.query(
      "SELECT name FROM drizzle.__drizzle_migrations ORDER BY id",
    );
    expect(journal.rows.map(({ name }) => name)).toEqual(
      migrations.map((migration) => migration.name),
    );
    expect(unexpected).toEqual([]);
    expect(child.kill("SIGTERM")).toBe(true);
    await vi.waitFor(
      () => {
        // Effect NodeRuntime reports an external interruption as exit code 130.
        expect(child?.exitCode, output.join("\n")).toBe(130);
        expect(gateway.clients.size).toBe(0);
      },
      { timeout: 5_000 },
    );
    await expect(closed).resolves.toEqual([130, null]);
  } finally {
    if (child?.exitCode === null && child.signalCode === null)
      child.kill("SIGKILL");
    await closed;
    for (const socket of gateway.clients) socket.terminate();
    gateway.close();
    if (server.listening) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    await pool.end();
  }
});

it("exits on a migration failure before contacting Discord or eBird", async () => {
  const { pool } = await createTestDb({ migrated: false });
  const requests: string[] = [];
  const server = createServer((request, response) => {
    requests.push(request.url ?? "");
    response.writeHead(503).end();
  });
  try {
    await pool.query(
      "CREATE TABLE initialized_ebird_regions (state_code text PRIMARY KEY)",
    );
    await once(server.listen(0, "127.0.0.1"), "listening");
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Missing fixture address");
    const fixtureUrl = `http://127.0.0.1:${address.port}`;
    await expect(
      promisify(execFile)(process.execPath, ["../../dist/main.js"], {
        cwd: new URL(".", import.meta.url),
        env: {
          DATABASE_URL: pool.options.connectionString,
          DISCORD_API_BASE_URL: fixtureUrl,
          DISCORD_BOT_TOKEN: token,
          EBIRD_BASE_URL: fixtureUrl,
          EBIRD_TOKEN: ebirdToken,
          PORT: "0",
        },
        timeout: 10_000,
      }),
    ).rejects.toMatchObject({
      code: 1,
      stdout: expect.stringContaining("initialized_ebird_regions"),
    });
    expect(requests).toEqual([]);
  } finally {
    server.close();
    await pool.end();
  }
});
