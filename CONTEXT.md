# ScrubJay

A Discord bot that alerts birding channels to notable eBird observations. Ingest
and dispatch run in the same bot process so each successful regional poll can
wake dispatch through an in-process queue. PostgreSQL owns delivery state.

## Code ownership

Follow the [Effect Discord bot](https://github.com/Effect-TS/discord-bot/tree/main/packages/discord-bot/src) as the architectural reference. Model domain capabilities such as `AlertQueue` as Effect services. Their live layers acquire infrastructure dependencies, and callers request the domain service. Pure transformations can stay ordinary functions.

- `packages/discord` owns the Discord REST API and gateway connections.
- `packages/ebird` owns eBird wire schemas and the HTTP client.
- `apps/bot` owns what to do with malformed eBird rows in [Ingest.ts](apps/bot/src/ingest/Ingest.ts) and how alerts appear in Discord in [EBirdAlertFormatter.ts](apps/bot/src/dispatch/EBirdAlertFormatter.ts).
- `packages/shared` owns shared OpenTelemetry setup in [Otel.ts](packages/shared/src/Otel.ts).

## Language

**Observation**:
One species sighting on one eBird checklist, as ingested (deduped per species×checklist, media counts tallied).
_Avoid_: sighting, report (a "report" is what eBird returns, pre-dedup)

**Subscription**:
A channel's standing request for alerts in a region (state + county, or `*` for the whole state).
_Avoid_: source, feed

**Alert**:
An observation × channel pair that should be (or was) announced in Discord. Identity is `speciesCode:subId` per channel.
_Avoid_: notification, message

**AlertQueue**:
The dispatch module that selects pending alerts with their confirmation status and records delivery outcomes.
_Avoid_: dispatcher repository, deliveries service

**Pending**:
An alert that matches an active subscription, is not species-filtered for that channel, and has no delivery row yet.
_Avoid_: undelivered (delivery is only one of the three conditions)

**Delivery**:
The record of an alert's delivery outcome (`sent`, `suppressed`, or `failed`). Historical records can also have status `expired`. Unique per (kind, alertId, channelId).
_Avoid_: sent log

**Filter**:
A channel-level taxon exclusion keyed by the exact eBird species code, including codes for reportable subspecies and subspecies groups. Administrators can manage filters with slash commands, and 👎 votes on an alert can add a filter. A legacy filter with an unresolved common name continues to match that exact name.
_Avoid_: block, mute

**Recently confirmed**:
A species×location with a valid **and** reviewed observation within the last 7 days; shown green instead of yellow.
_Avoid_: verified

**Ingest**:
The pipeline that pulls eBird data into Postgres on a schedule. Never talks to Discord.

**Dispatch**:
The pipeline that turns pending alerts into Discord embeds and records deliveries. Never talks to eBird.

**Bootstrap**:
Startup pass that polls the regions in active subscriptions. A successful poll within the preceding 30 minutes lets a region recover alerts still within the dispatch window. Bootstrap suppresses other pending alerts and suppresses the entire recovery batch for any channel with more than five eligible alerts.

## Relationships

- A **Subscription** belongs to one Discord channel; a channel may hold many.
- An **Observation** becomes a **Pending** **Alert** for every channel whose **Subscription** matches, minus **Filter** hits and existing **Deliveries**.
- Dispatch uses **AlertQueue** to select pending alerts and record their outcomes. Ingest and subscription setup can record suppressions when establishing a baseline.
- **Bootstrap** must finish before **Dispatch** starts.

## Example dialogue

> **Dev:** "A user says their channel never got the Vermilion Flycatcher alert."
> **Domain expert:** "Ask the **AlertQueue** why it wasn't **pending**: no matching **Subscription** for that county, a **Filter** on that common name, or a **Delivery** already recorded — possibly by **Bootstrap** if the bot restarted after the observation was ingested."

## Flagged ambiguities

- Use **Region** for an eBird area to poll. Ingest derives its list of state codes
  from active subscriptions.
- Use **Delivery** for the database record and "sent" for the Discord side effect.
  A Discord send can be repeated if recording its outcome fails.
