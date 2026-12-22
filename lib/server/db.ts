import { readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { requireDatabaseUrl } from "./env";

const globalDb = globalThis as typeof globalThis & {
  tapPool?: pg.Pool;
  tapMigrated?: Promise<void>;
};

export function pool(): pg.Pool {
  if (!globalDb.tapPool) {
    globalDb.tapPool = new pg.Pool({
      connectionString: requireDatabaseUrl(),
      max: 8,
    });
  }
  return globalDb.tapPool;
}

export async function query<T extends pg.QueryResultRow>(
  text: string,
  values: unknown[] = [],
): Promise<pg.QueryResult<T>> {
  await migrate();
  return pool().query<T>(text, values);
}

export async function withTransaction<T>(
  fn: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  await migrate();
  const client = await pool().connect();
  try {
    await client.query("begin");
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

export function migrate(): Promise<void> {
  if (!globalDb.tapMigrated) {
    globalDb.tapMigrated = applyMigration().catch((error) => {
      globalDb.tapMigrated = undefined;
      throw error;
    });
  }
  return globalDb.tapMigrated;
}

async function applyMigration(): Promise<void> {
  const sql = await readFile(
    path.join(process.cwd(), "supabase/migrations/001_tap_mvp.sql"),
    "utf8",
  );
  const client = await pool().connect();
  try {
    await client.query("select pg_advisory_lock(87421001)");
    await client.query(sql);
  } finally {
    await client.query("select pg_advisory_unlock(87421001)");
    client.release();
  }
}
