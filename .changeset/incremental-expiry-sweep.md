---
"bot": patch
---

Resume dispatch expiry checks from the last successful sweep. Revisit older observations when late data or changes to alert eligibility require it.

Batch successful delivery records across channels and release Discord send slots while PostgreSQL commits the outcomes.
