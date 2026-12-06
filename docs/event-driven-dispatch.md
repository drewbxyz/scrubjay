# Effect bot delivery

The Effect bot polls eBird every 15 minutes. After a region's fetch and database upsert succeed, ingest offers one wake-up to a capacity-one Effect queue. Dispatch can start sending while ingest fetches the next region. A successful poll with zero observations also wakes dispatch so it can recheck existing rows. A failed fetch or database write skips that region's wake-up. [Ingest](../apps/bot/src/ingest/Ingest.ts) · [Worker startup and scheduling](../apps/bot/src/Workers.ts)

One dispatcher reads pending alerts from Postgres, applies current subscription and filter state, and records delivery outcomes. While a pass is active, the queue retains one wake-up. One follow-up read covers all regions that committed during the pass. A subscription or filter edit takes effect on the next dispatch pass. Startup ingest is separate: it suppresses historical alerts before the dispatcher starts.

When a state gains its first active subscription, the first successful poll establishes its baseline. The observations and their suppressed delivery records commit together. If eBird is unavailable for a region during startup, the bot continues serving commands and polling other regions. The recovering region establishes a fresh baseline before subsequent polls can send alerts.

An idle dispatcher waits on the queue. Transient Discord failures and database failures schedule another attempt, including when no new polls succeed. Alerts that reach the 15-minute send cutoff are eligible for expiry. If Discord accepts a message and its ledger write fails, a retry can send a duplicate. The dispatch health timestamp records the last actual pass and can stay unchanged while the worker is idle. [Dispatch worker](../apps/bot/src/dispatch/DispatchWorker.ts)
