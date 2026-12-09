# ScrubJay Discord Bot

ScrubJay is a Discord bot built for the California Birding community, and has since expanded to North Carolina. It polls eBird for notable observations, stores them in Postgres, and posts grouped alerts to Discord channels so birders can act fast without noisy duplicates.

## Overview

- Poll eBird on a 15 minute schedule, normalize observations with Drizzle ORM, and keep location metadata current.
- Group alerts per channel and send Discord embeds with media counts and confirmation status while avoiding repeat deliveries.
- Discord slash commands manage subscriptions and filters. The Effect bot uses dfx for its REST and gateway connections.
- Local mock of the eBird v2 API lets you develop without hitting the production service.

## Repository layout

- `apps/bot` - Effect bot and its Drizzle schema and migration tooling.
- `apps/test-api` - Mock eBird API for local development and tests.
- `packages/typescript-config` - Shared TypeScript config.
- `docker-compose.yaml` - Postgres 17 for local use.

## Prerequisites

- pnpm 12. It installs the Node.js version declared in `package.json`.
- Postgres 17 running locally on `127.0.0.1:5433` (`docker compose up -d postgres`).
- Discord application with a bot token.
- For live eBird data, an eBird API token. The local mock accepts the example token.

## Running the Effect bot locally

From the repository root:

```sh
pnpm install
docker compose up -d postgres
cp apps/bot/.env.example apps/bot/.env
```

Set a token for a **separate development Discord application** in `apps/bot/.env`. ScrubJay registers slash commands globally for the configured application. Remove `DEVELOPMENT_GUILD_ID` from existing local configurations and use the development application’s token.

```sh
pnpm dev
```

`pnpm dev` runs the bot and local test API together and reloads on code changes. The example environment points eBird requests to the test API on port 8080. The bot still connects to Discord using the configured bot token.

If your test API is already running elsewhere, set `EBIRD_BASE_URL` and `EBIRD_TOKEN` in `apps/bot/.env` for that service and run `pnpm dev:bot`. This watches only the bot and its workspace dependencies.

`pnpm start` runs the bot on its own with your configured eBird endpoint. Turbo builds the bot and its dependencies first. The bot and migration command both read `apps/bot/.env`. Exported settings override the file. The health endpoint is `GET /health` on port 3000 by default.

At startup, the bot can recover pending alerts for regions last polled successfully within 30 minutes. Only alerts still within the 15-minute dispatch window are eligible. If a channel has more than five eligible alerts across its subscriptions, the bot suppresses that channel's entire startup batch. New regions and regions with stale or unknown poll times establish a quiet baseline before live delivery resumes. To use live eBird data, remove `EBIRD_BASE_URL` and set `EBIRD_TOKEN` to your eBird token.

### Effect bot migrations

The Effect bot uses the schema in `apps/bot/src/db/schema.ts` and the migration history in `apps/bot/drizzle`. Run `pnpm --filter bot db:generate` after schema changes and `pnpm --filter bot db:check` to check migration history.

Startup applies pending migrations to the database at `DATABASE_URL` before connecting to Discord or starting workers. For local development, the example uses the Postgres service from Docker Compose.

The bot serves `GET /health` and manages channel subscriptions and filters through Discord. Optional telemetry export is documented in [OBSERVABILITY.md](OBSERVABILITY.md).

The Effect bot polls eBird every 15 minutes by default. For one-minute test polls, set `EBIRD_POLL_CRON="* * * * *"` in `apps/bot/.env` and restart the bot. After bootstrap, select the updated [mock eBird snapshot](apps/test-api/README.md#test-checklist-updates) to add a new checklist before the next poll. Each successful regional poll wakes dispatch immediately. See [Effect bot delivery](docs/event-driven-dispatch.md).

## Deploying the Effect bot

Changesets releases publish versioned images to `ghcr.io/drewbxyz/scrubjay-discord`. Supply a production `DATABASE_URL`, `DISCORD_TOKEN`, and `EBIRD_TOKEN` through your deployment environment. The database host must be reachable from the container. Leave `EBIRD_BASE_URL` unset to use live eBird.

Set `DISCORD_SUPPORT_CHANNEL_ID` to a channel ID in your support server. ScrubJay must be a member of that server and have **Create Invite** permission in that channel. Each `/support` request creates a new single-use invite that expires after an hour and replies privately to the requester. The link can still be forwarded. If the setting is unset, blank, or malformed, the bot starts without registering `/support`.

Set `EBIRD_ALLOWED_STATES` to restrict where Discord admins can add subscriptions and which regions the bot polls. For example, `EBIRD_ALLOWED_STATES=US-CA,US-NC` permits statewide and county subscriptions in California and North Carolina. Existing subscriptions outside the list stay saved and ingest skips them. An unset or empty setting permits all region codes accepted by the bot.

For a cutover from Nest, stop the old bot and start one instance of the new image with the existing production database URL. Its database role needs permission to apply migrations. A migration failure exits startup so you can correct the cause and retry. With the variables exported and `IMAGE` set to the released tag:

```sh
docker run -d --name scrubjay-bot --restart unless-stopped \
  -e DATABASE_URL -e DISCORD_TOKEN -e EBIRD_TOKEN -e DISCORD_SUPPORT_CHANNEL_ID \
  -p 127.0.0.1:3000:3000 "$IMAGE"
```

Run one bot instance per database. During upgrades, stop the old instance before starting its replacement. A rolling deployment with two active workers can send the same alert twice. The image runs as a non-root user and checks `GET /health` on `PORT` (default 3000). A successful Discord send followed by a failed delivery record can still result in a repeat alert on retry.

## Testing

Run `pnpm verify` for the same format, lint, type, and workspace unit checks as CI. The unit checks include the mock eBird API contract tests. Run `pnpm test:integration` for the full bot integration suite.

| Behavior | How to verify | Services used |
| --- | --- | --- |
| Scheduled alert delivery | `pnpm build && pnpm --filter bot test:integration effect-workers.spec.ts` runs the [worker integration tests](apps/bot/test/integration/effect-workers.spec.ts), which advance a controlled clock across a cron boundary and check the recorded delivery. | Postgres, a local eBird HTTP fixture, and a fake Discord sender. |
| Compiled bot startup | `pnpm test:e2e` starts the compiled bot as a child process and checks startup suppression, Discord events, and shutdown. | Postgres and local Discord REST, Discord gateway, and eBird fixtures. CI separately smoke-tests the Docker image. |
| Actual Discord delivery | Run `pnpm dev` with a test-bot token and a subscription in a private test channel. Confirm that an observation first returned by the mock eBird API after bootstrap appears in the channel. | Local Postgres and mock eBird API, plus live Discord. |

The automated database suites need no Discord or eBird credentials. They create disposable Postgres databases using Docker and Testcontainers by default. Set `TEST_PG_BASE_URL` to use an existing Postgres server with permission to create and drop test databases. Run `pnpm --filter bot test:cov` to collect coverage from bot unit and integration tests.

## Notes

- Use `/subscription add` in a Discord channel to search by U.S. county or state name, or enter an eBird region code. ScrubJay searches a bundled region catalog for suggestions. Ingest polls each allowed state with an active subscription.
- Use `/filter add`, `/filter remove`, and `/filter list` to manage species filters in the current channel. ScrubJay downloads the [eBird taxonomy](https://science.ebird.org/en/use-ebird-data/the-ebird-taxonomy/) without an API key and refreshes its Postgres cache every 30 days. Autocomplete searches locally and includes eBird-reportable subspecies and subspecies groups. A filter matches the code reported on the observation, so filtering one subspecies still allows alerts for its parent species and sibling subspecies. Existing name filters convert when the name has one current species code. Filters with a confirmed outdated name are dropped, and other unresolved names remain visible and removable.
- Formatting and linting: `pnpm format-and-lint`. Build tasks are coordinated by Turbo.
