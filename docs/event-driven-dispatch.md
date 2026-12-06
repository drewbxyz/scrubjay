# Event-driven alert delivery

## Recommendation

Keep one dispatcher, the Postgres pending-alert query, and the existing capacity-one Effect queue. Wake the worker when a committed change can make an observation eligible. Use a deadline for retries and expiry. On an idle, healthy system the worker can wait without querying Postgres every minute. This is a proposed follow-up to the transport port.

Today the worker already wakes at the end of an ingest pass. The recovery fiber also wakes it 1,440 times per day even if there are no subscriptions. Each empty pass queries both pending alerts and expired alerts. Effect PubSub would help if several independent live consumers needed the same event. There is currently one dispatch consumer, and several wake-ups can be satisfied by one read. A process-local replay buffer also disappears at restart. [Current worker](../apps/bot/src/dispatch/DispatchWorker.ts) · [Ingest and bootstrap](../apps/bot/src/Workers.ts)

## Using Effect PubSub

If a second consumer needs the same invalidation (for example, a live pending-alert view), allocate one `PubSub.sliding<void>(1)` in a scoped shared layer. Give writers a publish-only operation. Subscribe dispatch once, after startup suppression, then reconcile before waiting for the next change. Keep exactly one subscriber authorized to send to Discord. A second subscriber can refresh its own view independently. A slow subscriber on a bounded hub can backpressure writers; sliding is appropriate here because every wake triggers a fresh database read. [Effect v4 PubSub guide](https://effect.website/docs/v4/concurrency/pubsub)

A local probe on Effect 4.2 published once before subscribing, attached two consumers, then published two rapid changes. The default subscription saw no pre-subscription event. Each consumer received the latest change; the earlier buffered change had been displaced. Sending a separate alert payload for each bird through that hub would lose alerts. A single wake signal safely coalesces them. Replay can help late subscribers in the same runtime, but Postgres must still cover restarts. For the current single consumer, the existing dropping queue provides the coalescing behavior already.

## What should wake dispatch?

| Change | Worker behavior |
| --- | --- |
| A region finishes committing observation and location upserts | Wake after the region commits. Slow or failing later regions should not delay dispatch for the first one. |
| A channel removes a species filter or reactivates a subscription | Wake after commit. Either change can make an existing observation eligible without another eBird fetch. |
| A channel creates a subscription | Insert and backfill in one transaction. A wake after that transaction is harmless. Sending from the subscription-created event itself would bypass suppression. |
| A pass fills the 5,000-row limit | Continue draining while there is progress. Keep the existing ordering. If transient failures occupy an entire page, page past those attempted keys within the pass so other channels get a turn. |
| A send fails transiently, a sent message's ledger write fails, or the database read fails | Arm a retry even if no new input arrives. Start with the current one-minute retry interval, capped at the earliest expiry among unresolved alerts. Re-read eligibility before sending. |
| An unresolved alert reaches its 15-minute cutoff | Wake and record expiry using the existing sweep. Preserve the seven-day scan floor and the strict boundary on observation creation time. |

Give one scoped worker ownership of the earliest deadline. A commit can wake it early. A wake during an active pass stays queued, and a burst coalesces. Preserve a pending retry deadline across unrelated wake-ups. When a pass returns empty with no unresolved work, cancel its retry timer. Database failures need their own retry because a failed read gives the worker no information about which alerts are pending.

Start with a less frequent reconciliation pass during rollout (for example, five minutes). It closes the gap between commit and an in-process wake, catches uninstrumented writers, and records expiry for previously unseen rows. Track wake reason, oldest pending age, retry delay, and expired count before lengthening that interval. A five-minute reconciliation can still miss an observation that becomes eligible just before expiry; every eligibility-changing write needs a prompt wake. Keep bootstrap's restart policy: suppress historical alerts before allowing any send. Discord delivery remains at-least-once when a send succeeds and the ledger write fails.

## When to use PostgreSQL notifications

If HTTP, ingest, or other writers run in different processes, emit a constant wake signal on a PostgreSQL channel inside the writing transaction. A statement trigger is an option for writers outside the application. Keep observations and delivery state in the existing tables. A listener reserves a connection, commits its registration, then queries pending state. On disconnect it must re-register and scan again. During a full bot restart this scan belongs behind the bootstrap gate. Two active listeners can both send, so the deployment still needs a single dispatcher. [PostgreSQL NOTIFY](https://www.postgresql.org/docs/17/sql-notify.html) · [PostgreSQL LISTEN and startup ordering](https://www.postgresql.org/docs/17/sql-listen.html)

I tested the installed Effect 4.2 driver and Drizzle adapter against disposable PostgreSQL 17. Two identical notifications issued with `tx.execute` in one committed transaction arrived once. The same SQL in a rolled-back transaction produced no notification. Calling `PgClient.notify` inside the transaction callback **did** deliver after rollback because the helper acquired its own connection. A late listener missed a pre-registration notification and recovered the committed row by querying the table. For transactional publication, use this statement on the same Drizzle transaction handle as the data change:

```ts
yield* tx.execute(sql`select pg_notify('scrubjay_dispatch', '')`)
```

If the product later needs durable retry times, retry counts, or multiple dispatch replicas, those requirements justify persistent work records with leases and due times. They would also require a decision about replay versus the current restart-suppression policy. PubSub or LISTEN alone supplies neither leasing nor durable delivery.

## Acceptance before removing the minute scan

Use the controlled clock and real Postgres worker tests to verify an idle hour produces no retry scans, a failed send retries without new ingest, expiry occurs at the cutoff, a committed unfilter wakes delivery, a rollback produces no delivery, a full page of failing alerts does not starve other channels, and concurrent wake-ups never overlap sends. For a database listener, force a disconnect during a commit and verify a single recovery scan finds the missed work. Keep `lastTickAt` truthful and update dashboards that currently interpret a quiet dispatcher as a dead one.
