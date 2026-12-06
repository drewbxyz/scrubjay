---
"bot": minor
---

Replace the Nest bot with the Effect bot. Each successful regional eBird poll now wakes Discord delivery immediately. Startup suppresses historical observations, and transient delivery failures retry automatically. Polls run every 15 minutes by default. Set `EBIRD_POLL_CRON` to override the schedule.

Deploy the bot from `ghcr.io/drewbxyz/scrubjay-discord` and run `node dist/db/migrate.js` from the same image before starting it. The management HTTP API has been removed. Discord slash commands manage subscriptions, and `GET /health` remains available for monitoring.

For local development, `pnpm dev` runs the bot with the mock eBird API. Use `pnpm dev:bot` with a separately hosted API. Both apps now share the eBird observation schema and build or type-check with TypeScript 7.
