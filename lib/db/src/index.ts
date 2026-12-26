import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

type Database = NodePgDatabase<typeof schema>;

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error(
    "DATABASE_URL must be set. Did you forget to provision a database?",
  );
}

/** "embedded:<folder>" keeps the data in a folder, without a database server. */
export const isEmbedded = url.startsWith("embedded:");

async function openEmbedded(folder: string) {
  const { PGlite } = await import("@electric-sql/pglite");
  const pglite = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const client = await PGlite.create(folder);
  const embedded = pglite.drizzle(client, { schema });
  await migrate(embedded, {
    migrationsFolder: process.env.MIGRATIONS_DIR ?? "lib/db/migrations",
  });
  return {
    // Both drivers offer the same queries; only their raw results differ.
    db: embedded as unknown as Database,
    closeDb: () => client.close(),
  };
}

function connect(connectionString: string) {
  const pool = new pg.Pool({ connectionString });
  return { db: drizzle(pool, { schema }), closeDb: () => pool.end() };
}

export const { db, closeDb } = isEmbedded
  ? await openEmbedded(url.slice("embedded:".length))
  : connect(url);

export * from "./schema";
