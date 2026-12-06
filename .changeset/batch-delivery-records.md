---
"bot": patch
---

Skip alerts that reach the 15-minute age limit without writing an expired delivery. Remove the historical expiry scan from dispatch.

Batch successful delivery records across channels and release Discord send slots while PostgreSQL commits the outcomes.
