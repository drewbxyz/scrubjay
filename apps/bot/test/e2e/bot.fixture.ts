import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { createServer as createTcpServer } from "node:net";
import { fileURLToPath } from "node:url";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { expect, onTestFinished, vi } from "vitest";
import { type WebSocket, WebSocketServer } from "ws";
import { createTestDb, seedSubscription } from "../support/db.ts";
import { observation } from "../support/ebird.ts";

import { listen } from "../support/listen.ts";

const applicationId = "123456789012345678";
export const channelId = "234567890123456789";
export const originalReplyPath = `/api/v10/webhooks/${applicationId}/subscription/messages/@original`;
const guildId = "345678901234567890";
export const token = "fixture-discord-token";
export const ebirdToken = "fixture-ebird-token";

export const supportChannelId = "456789012345678901";
export const supportInvitePath = `/api/v10/channels/${supportChannelId}/invites`;
export const supportReplyPath = `/api/v10/webhooks/${applicationId}/support/messages/@original`;

export async function startBot(
  supportTarget?: string,
  denyInvite = false,
  options?: { blockRegistration?: boolean; rejectSupportAck?: boolean },
) {
  const registrationPath = `/api/v10/applications/${applicationId}/commands`;
  const { db, pool } = await createTestDb({ migrated: false });
  const received: { method?: string; path?: string; body: unknown }[] = [];
  const unexpected: string[] = [];
  const ready = Promise.withResolvers<WebSocket>();
  let gatewayUrl = "";
  let identify: unknown;
  let sequence = 0;
  let registrationBlocked = options?.blockRegistration ?? false;
  let registered: unknown;
  const registrationAttempts: unknown[] = [];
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
        case `POST ${supportInvitePath}`:
          if (denyInvite) {
            response.writeHead(403, { "Content-Type": "application/json" });
            response.end(
              JSON.stringify({ code: 50013, message: "Missing Permissions" }),
            );
            return;
          }
          reply = {
            code: "fixture-support",
            guild: { name: "Birding *Help* Desk" },
            type: 0,
          };
          break;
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
        case `PUT ${registrationPath}`:
          registrationAttempts.push(body);
          if (registrationBlocked) {
            response.writeHead(403, { "Content-Type": "application/json" });
            response.end(
              JSON.stringify({
                code: 50013,
                message: "Registration temporarily blocked in fixture",
              }),
            );
            return;
          }
          registered = body;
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
      if (
        options?.rejectSupportAck &&
        path.endsWith("/support/callback?with_response=true")
      ) {
        response.writeHead(403, { "Content-Type": "application/json" });
        response.end(
          JSON.stringify({
            code: 50013,
            message: "Fixture acknowledgement failed",
          }),
        );
        return;
      }
      reply = {};
    }
    if (
      method === "PATCH" &&
      (path === originalReplyPath || path === supportReplyPath)
    )
      reply = {};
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
  onTestFinished(async () => {
    if (child?.exitCode === null && child.signalCode === null)
      child.kill("SIGKILL");
    await closed;
    for (const socket of gateway.clients) socket.terminate();
    gateway.close();
    if (server.listening) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    await pool.end();
    expect(unexpected).toEqual([]);
  });

  // The Nest release applied the first seven migrations using the old journal format.
  await pool.query(`
      CREATE SCHEMA drizzle;
      CREATE TABLE drizzle.__drizzle_migrations (id serial PRIMARY KEY, hash text NOT NULL, created_at bigint)
    `);
  const migrations = readMigrationFiles({
    migrationsFolder: fileURLToPath(new URL("../../drizzle/", import.meta.url)),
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
  const fixturePort = await listen(server);
  const fixtureUrl = `http://127.0.0.1:${fixturePort}`;
  gatewayUrl = `ws://127.0.0.1:${fixturePort}/gateway`;

  const reservation = createTcpServer();
  const healthPort = await listen(reservation);
  await new Promise<void>((resolve, reject) =>
    reservation.close((error) => (error ? reject(error) : resolve())),
  );
  const healthUrl = `http://127.0.0.1:${healthPort}/health`;

  child = spawn(
    process.execPath,
    ["--enable-source-maps", "../../dist/main.js"],
    {
      cwd: new URL(".", import.meta.url),
      env: {
        DATABASE_URL: pool.options.connectionString,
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
        PORT: String(healthPort),
        ...(supportTarget === undefined
          ? {}
          : { DISCORD_SUPPORT_CHANNEL_ID: supportTarget }),
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  closed = once(child, "close");
  const output: string[] = [];
  child.stdout?.on("data", (chunk) => output.push(String(chunk)));
  child.stderr?.on("data", (chunk) => output.push(String(chunk)));

  const emit = async (event: string, data: unknown) =>
    dispatch(await ready.promise, event, data);
  const command = async (
    name: string,
    options?: { name: string; type: number }[],
    permissions = "8",
  ) => {
    const id = ((BigInt(Date.now()) - 1_420_070_400_000n) << 22n).toString();
    await emit("INTERACTION_CREATE", {
      application_id: applicationId,
      channel: { id: channelId, type: 0 },
      data: { name, options, type: 1 },
      guild_id: guildId,
      id,
      member: { permissions },
      token: name,
      type: 2,
    });
    return `/api/v10/interactions/${id}/${name}/callback?with_response=true`;
  };
  const bot = {
    allowRegistration: () => {
      registrationBlocked = false;
    },
    child,
    closed,
    command,
    connections: () => gateway.clients.size,
    emit,
    healthUrl,
    identify: () => identify,
    migrations,
    output,
    pool,
    received,
    registeredCommands: () => registered,
    registrationAttempts,
  };
  await vi.waitFor(
    async () => {
      const response = await fetch(healthUrl);
      expect(response.status, output.join("\n")).toBe(200);
      await response.arrayBuffer();
      if (!options?.blockRegistration)
        expect(bot.registeredCommands(), output.join("\n")).toBeDefined();
    },
    { timeout: 5_000 },
  );
  return bot;
}
