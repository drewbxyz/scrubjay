# bot

## 0.4.0

### Minor Changes

- b49d73c: Continue the `scrubjay-discord` image version series from 0.3.0 and keep the internal Discord package private.

## 1.1.0

### Minor Changes

- 17326ed: Replace the Nest bot with the Effect bot. Each successful regional eBird poll now wakes Discord delivery immediately. Startup suppresses historical observations, and transient delivery failures retry automatically. Polls run every 15 minutes by default. Set `EBIRD_POLL_CRON` to override the schedule.

  Deploy the bot from `ghcr.io/drewbxyz/scrubjay-discord`. The management HTTP API has been removed. Discord slash commands manage subscriptions, and `GET /health` remains available for monitoring.

  For local development, `pnpm dev` runs the bot with the mock eBird API. Use `pnpm dev:bot` with a separately hosted API. Both apps now share the eBird observation schema and build or type-check with TypeScript 7.

### Patch Changes

- aa0d60c: Document optional Discord, filter, health server, logging, and telemetry settings and their defaults in the bot's environment example.
- b28b23f: Add `pnpm verify` to run the same formatting, lint, type, and unit checks as CI. Document where bot behavior lives and how to verify scheduled delivery, process startup, and live Discord delivery.
- 913f682: Suppress alerts first discovered on the first successful poll after a regional ingest failure. Honor eBird rate limits across regions, enforce Discord retry delays across ingest wakes, and stop sending queued alerts to a channel as soon as Discord reports it is gone.
- 9f82280: Apply pending database migrations on startup before connecting to Discord or starting workers. To upgrade, stop the old bot and start the new image with its existing `DATABASE_URL`. A migration failure exits startup so the deployment can be retried.
- 2766df0: Use pnpm to pin Node.js for local development and GitHub Actions.
