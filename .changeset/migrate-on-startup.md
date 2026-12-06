---
"bot": patch
---

Apply pending database migrations on startup before connecting to Discord or starting workers. To upgrade, stop the old bot and start the new image with its existing `DATABASE_URL`. A migration failure exits startup so the deployment can be retried.
