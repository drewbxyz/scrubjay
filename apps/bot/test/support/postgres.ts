import { fileURLToPath } from "node:url";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import type { TestProject } from "vitest/node";
import { dbUri } from "./db.ts";

export async function setup(project: TestProject) {
  const externalUrl = process.env.TEST_PG_BASE_URL;
  const container = externalUrl
    ? undefined
    : await new PostgreSqlContainer("postgres:17").start();
  const baseUrl = externalUrl ?? container?.getConnectionUri();
  if (!baseUrl) throw new Error("No Postgres connection URL");

  const template = `scrubjay_${process.pid}_${project.name}`;
  const admin = new Pool({ connectionString: baseUrl });
  const cleanup = async () => {
    try {
      const { rows } = await admin.query<{ datname: string }>(
        "select datname from pg_database where datname = $1 or starts_with(datname, $1 || '_')",
        [template],
      );
      for (const { datname } of rows) {
        await admin.query(
          `DROP DATABASE "${datname.replaceAll('"', '""')}" WITH (FORCE)`,
        );
      }
    } finally {
      await admin.end();
      await container?.stop();
    }
  };

  try {
    await admin.query(`CREATE DATABASE "${template}"`);
    const pool = new Pool({ connectionString: dbUri(baseUrl, template) });
    try {
      const result = await migrate(drizzle({ client: pool }), {
        migrationsFolder: fileURLToPath(
          new URL("../../drizzle", import.meta.url),
        ),
      });
      if (result) throw new Error(JSON.stringify(result));
    } finally {
      await pool.end();
    }
    project.provide("postgres", { baseUrl, template });
    return cleanup;
  } catch (error) {
    await cleanup();
    throw error;
  }
}
