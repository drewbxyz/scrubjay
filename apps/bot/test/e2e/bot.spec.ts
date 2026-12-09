import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { promisify } from "node:util";
import { expect, it, vi } from "vitest";
import { createTestDb } from "../support/db.ts";
import { listen } from "../support/listen.ts";
import {
  channelId,
  ebirdToken,
  originalReplyPath,
  startBot,
  supportChannelId,
  supportInvitePath,
  supportReplyPath,
  token,
} from "./bot.fixture.ts";

it("upgrades the Nest database, serves health, registers commands, and shuts down", async () => {
  const bot = await startBot();
  const { child, closed, healthUrl, output, pool, migrations } = bot;
  await vi.waitFor(
    async () => {
      const response = await fetch(healthUrl);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        info: {
          database: { status: "up" },
          dispatch: { last24h: { suppressed: 1 } },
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

  expect(bot.registeredCommands()).toEqual(
    expect.arrayContaining([expect.objectContaining({ name: "subscription" })]),
  );
  expect(bot.registeredCommands()).not.toContainEqual(
    expect.objectContaining({ name: "support" }),
  );
  expect(bot.identify(), output.join("\n")).toMatchObject({
    intents: 1537,
    token,
  });
  expect((await fetch(new URL("/missing", healthUrl))).status).toBe(404);
  const journal = await pool.query(
    "SELECT name FROM drizzle.__drizzle_migrations ORDER BY id",
  );
  expect(journal.rows.map(({ name }) => name)).toEqual(
    migrations.map((migration) => migration.name),
  );
  expect(
    bot.received
      .flatMap(({ path }) => (path?.startsWith("/v2/") ? [path] : []))
      .sort(),
  ).toEqual([
    "/v2/data/obs/US-CA/recent/notable?back=7&detail=full",
    "/v2/ref/taxonomy/ebird?fmt=json",
  ]);
  expect(child.kill("SIGTERM")).toBe(true);
  await vi.waitFor(
    () => {
      // Effect NodeRuntime reports an external interruption as exit code 130.
      expect(child?.exitCode, output.join("\n")).toBe(130);
      expect(bot.connections()).toBe(0);
    },
    { timeout: 5_000 },
  );
  await expect(closed).resolves.toEqual([130, null]);
});

it("routes gateway interactions to Discord replies and reactions to stored filters", async () => {
  const bot = await startBot();
  const { received, pool } = bot;
  const callback = await bot.command("ping");
  await bot.command("subscription", [{ name: "list", type: 1 }]);
  await bot.emit("MESSAGE_REACTION_ADD", {
    channel_id: channelId,
    emoji: { id: null, name: "👎" },
    member: { user: { bot: false } },
    message_id: "fixture-message",
  });

  await vi.waitFor(
    async () => {
      expect(received).toContainEqual(
        expect.objectContaining({ method: "PATCH", path: originalReplyPath }),
      );
      expect(received).toContainEqual({
        body: {
          data: {
            allowed_mentions: { parse: [] },
            content: expect.stringMatching(/^Pong! Latency: \d+ms$/),
          },
          type: 4,
        },
        method: "POST",
        path: callback,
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
    const fixtureUrl = `http://127.0.0.1:${await listen(server)}`;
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

it.each([
  [false, "Join Birding \\*Help\\* Desk: <https://discord.gg/fixture-support>"],
  [true, "Something went wrong running that command."],
])("defers /support privately and handles invite permission denial (%s)", async (deny, content) => {
  const bot = await startBot(supportChannelId, deny);
  expect(bot.registeredCommands()).toContainEqual(
    expect.objectContaining({ name: "support", type: 1 }),
  );
  const callback = await bot.command("support", undefined, "0");
  await vi.waitFor(() => {
    const supportRequests = bot.received.filter(
      ({ path }) =>
        path === callback ||
        path === supportInvitePath ||
        path === supportReplyPath,
    );
    expect(supportRequests).toEqual([
      {
        body: { data: { flags: 64 }, type: 5 },
        method: "POST",
        path: callback,
      },
      {
        body: { max_age: 3600, max_uses: 1, unique: true },
        method: "POST",
        path: supportInvitePath,
      },
      {
        body: expect.objectContaining({
          allowed_mentions: { parse: [] },
          content,
        }),
        method: "PATCH",
        path: supportReplyPath,
      },
    ]);
  });
});

it.each([
  undefined,
  " ",
  "https://example.com/invite",
])("does not register /support without a valid channel ID (%s)", async (target) => {
  const bot = await startBot(target);
  expect(bot.registeredCommands()).not.toContainEqual(
    expect.objectContaining({ name: "support" }),
  );
});

it("keeps dispatch responsive while retrying global registration", async () => {
  const bot = await startBot(supportChannelId, false, {
    blockRegistration: true,
  });
  await vi.waitFor(() => {
    expect(bot.output.join("")).toContain(
      "Discord command sync failed; retrying",
    );
  });
  expect(bot.registeredCommands()).toBeUndefined();
  const callback = await bot.command("ping");
  await vi.waitFor(() => {
    expect(bot.received).toContainEqual(
      expect.objectContaining({
        body: expect.objectContaining({
          data: expect.objectContaining({
            content: expect.stringMatching(/^Pong! Latency:/),
          }),
        }),
        method: "POST",
        path: callback,
      }),
    );
  });
  expect(bot.registeredCommands()).toBeUndefined();
  bot.allowRegistration();
  await vi.waitFor(
    () => {
      expect(bot.registeredCommands()).toContainEqual(
        expect.objectContaining({ name: "support" }),
      );
    },
    { timeout: 5_000 },
  );
  expect(bot.registrationAttempts.length).toBeGreaterThanOrEqual(2);
  expect(
    bot.registrationAttempts.every(
      (attempt) =>
        JSON.stringify(attempt) === JSON.stringify(bot.registeredCommands()),
    ),
  ).toBe(true);
});

it("does not create an invite if Discord rejects the private acknowledgment", async () => {
  const bot = await startBot(supportChannelId, false, {
    rejectSupportAck: true,
  });
  const failedCallback = await bot.command("support", undefined, "0");
  await vi.waitFor(() => {
    expect(bot.received.some(({ path }) => path === failedCallback)).toBe(true);
    const output = bot.output.join("");
    expect(output).toContain("Failed to process Discord interaction");
    expect(output).not.toContain("Fixture acknowledgement failed");
  });
  expect(bot.received.some(({ path }) => path === supportInvitePath)).toBe(
    false,
  );
  const ping = await bot.command("ping");
  await vi.waitFor(() => {
    expect(bot.received.some(({ path }) => path === ping)).toBe(true);
  });
});

it("ignores an unmatched component without logging interaction data", async () => {
  const bot = await startBot();
  const token = "fixture-unmatched-component-token";
  const component = "fixture-unmatched-component-id";
  await bot.emit("INTERACTION_CREATE", {
    application_id: "123456789012345678",
    channel: { id: channelId, type: 0 },
    data: { component_type: 2, custom_id: component },
    id: "234567890123456789",
    token,
    type: 3,
  });
  const ping = await bot.command("ping");
  await vi.waitFor(() => {
    expect(bot.received.some(({ path }) => path === ping)).toBe(true);
  });
  expect(bot.received.some(({ path }) => path?.includes(token))).toBe(false);
  const output = bot.output.join("");
  expect(output).not.toContain(token);
  expect(output).not.toContain(component);
});
