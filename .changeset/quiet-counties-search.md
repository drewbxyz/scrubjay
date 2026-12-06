---
"bot": patch
---

Autocomplete U.S. county and state names in `/subscription add` from a bundled eBird region catalog. Manual region codes still work, and confirmations show the region name when it is in the catalog.

Deployments can set `EBIRD_ALLOWED_STATES` to restrict subscription suggestions, new subscriptions, and eBird polling to specific states or provinces.
