# bot

## 0.5.0

### Minor Changes

- 2b1fea3: Add a /support command that replies privately with a new single-use Discord invite that expires after one hour. Configure the destination with `DISCORD_SUPPORT_CHANNEL_ID`.

### Patch Changes

- b96096b: Compose Discord commands as feature-local Effect layers and register them globally for the configured application. Local development now uses a separate Discord application.
- cdfb65a: Add a Get directions link to eBird alerts for public locations.
- 4786c81: Recover pending eBird alerts after short restarts. Channels with more than five recoverable alerts skip the startup batch, and regions with stale or unknown poll history resume alerts after establishing a fresh baseline.

## 0.4.3

### Patch Changes

- 5473be0: Poll up to two eBird states concurrently during scheduled ingest. Keep new alerts eligible for dispatch when a state's request was deferred by the eBird rate-limit cooldown.
- b822d5a: Export the last successful ingest timestamp for each active eBird region, including a distinct value for regions awaiting their first successful ingest.
- 101d9a6: Record eBird response timing and observation counts in ingest traces, and group decoding, transformation, database row preparation, and the transaction by region.

## 0.4.2

### Patch Changes

- 18f4f1c: Poll up to two eBird states concurrently during scheduled ingest. Keep new alerts eligible for dispatch when a state's request was deferred by the eBird rate-limit cooldown.

## 0.4.1

### Patch Changes

- 7be3f71: Skip alerts that reach the 15-minute age limit without writing an expired delivery. Remove the historical expiry scan from dispatch.

  Batch successful delivery records across channels and release Discord send slots while PostgreSQL commits the outcomes.

- 9e49056: Show the eBird region code in parentheses after the region name in subscription confirmations.
- 703eecb: Show up to 25 eligible statewide suggestions before an admin types into the region field of `/subscription add`.
- e49d164: Add channel filter management in Discord with eBird species-code filtering and locally cached taxonomy autocomplete, including reportable subspecies and subspecies groups. Migrate existing name filters when the species code can be determined and discard confirmed outdated names.
- 9995c8f: Autocomplete county names, state names, and eBird region codes in `/subscription remove`. Suggestions come from the current channel's active subscriptions, including regions outside the deployment's polling allowlist.
- 7483975: Group `/subscription list` entries by state and show county names, clearer page ranges, and readable labels in the removal menu.
- 913bd87: Autocomplete U.S. county and state names in `/subscription add` from a bundled eBird region catalog. Manual region codes still work, and confirmations show the region name when it is in the catalog.

  Deployments can set `EBIRD_ALLOWED_STATES` to restrict subscription suggestions, new subscriptions, and eBird polling to specific states or provinces.

- 7be3f71: Preserve observation and location last-updated timestamps when a poll returns identical values.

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
