# ScrubJay Discord Bot

ScrubJay is a Discord bot built for the California Birding community, and has since expanded to North Carolina. It polls eBird for notable observations, stores them in Postgres, and posts grouped alerts to Discord channels so birders can act fast without noisy duplicates.

## Overview

- Poll eBird on a 15 minute schedule, normalize observations with Drizzle ORM, and keep location metadata current.
- Group alerts per channel and send Discord embeds with media counts and confirmation status while avoiding repeat deliveries.
- Necord and discord.js power slash commands and reactions; a `ping` command is included for basic health checks.
- Local mock of the eBird v2 API lets you develop without hitting the production service.

## Repository layout

- `apps/scrubjay-discord` - Discord bot service (NestJS, Necord, Drizzle, discord.js).
- `apps/bot` - Effect bot and its Drizzle schema and migration tooling.
- `apps/test-api` - Mock eBird API for local development and tests.
- `packages/typescript-config` - Shared TypeScript config.
- `docker-compose.yaml` - Postgres 17 for local use.

## Prerequisites

- Node.js 26.12.1 (see `.nvmrc`) and pnpm 12.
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

Set a development bot token in `apps/bot/.env`. Set `DEVELOPMENT_GUILD_ID` to register slash commands in your test server. Without it, commands are registered globally for that Discord application. The example points to the local mock eBird server. Start it in a second terminal with `pnpm --filter test-api dev`.

```sh
pnpm --filter bot db:migrate
pnpm start --filter bot
```

`pnpm start` also starts the Effect bot. Turbo builds the bot and its dependencies first. The bot and migration command both read `apps/bot/.env`. Exported settings override the file. The health endpoint is `GET /health` on port 3000 by default.

The bot ingests and suppresses historical alerts before starting dispatch. To use live eBird data, remove `EBIRD_BASE_URL` and set `EBIRD_TOKEN` to your eBird token.

### Effect bot migrations

The Effect bot uses the schema in `apps/bot/src/db/schema.ts` and the migration history in `apps/bot/drizzle`. Run `pnpm --filter bot db:generate` after schema changes and `pnpm --filter bot db:check` to check migration history.

Point `DATABASE_URL` at the Effect bot’s own database. For local development, the example uses the Postgres service from Docker Compose.

The legacy Nest bot can be started separately with `pnpm --filter scrubjay-discord dev`. Both bots serve `GET /health` and manage channel subscriptions and filters through Discord. Optional telemetry export is documented in [OBSERVABILITY.md](OBSERVABILITY.md).

The Effect bot polls eBird every 15 minutes. After each successful regional poll it wakes dispatch immediately. See [Effect bot delivery](docs/event-driven-dispatch.md).

## Notes

- Alert subscriptions live in the `channel_ebird_subscriptions` table; add your channels there before expecting dispatches.
- Formatting and linting: `pnpm format-and-lint`. Build tasks are coordinated by Turbo.
