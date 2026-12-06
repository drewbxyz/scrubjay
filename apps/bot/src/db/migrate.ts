import { fileURLToPath } from "node:url";
import { NodeRuntime } from "@effect/platform-node";
import { migrate } from "drizzle-orm/effect-postgres/migrator";
import { Effect } from "effect";
import { Database, DatabaseLive } from "./Database.ts";

const migrationsFolder = fileURLToPath(
  new URL("../../drizzle/", import.meta.url),
);

export const migrateDatabase = Database.use((db) =>
  migrate(db, { migrationsFolder }),
);

if (import.meta.main) {
  NodeRuntime.runMain(migrateDatabase.pipe(Effect.provide(DatabaseLive)));
}
