import { fileURLToPath } from "node:url";
import { NodeRuntime } from "@effect/platform-node";
import { migrate } from "drizzle-orm/effect-postgres/migrator";
import { Effect } from "effect";
import { Database, DatabaseLive } from "./Database.ts";

const migrationsFolder = fileURLToPath(
  new URL("../../drizzle/", import.meta.url),
);

NodeRuntime.runMain(
  Database.use((database) => migrate(database, { migrationsFolder })).pipe(
    Effect.provide(DatabaseLive),
  ),
);
