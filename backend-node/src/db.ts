import pg, { type PoolClient, type QueryResult, type QueryResultRow } from 'pg';
import { resolvePostgresConnection } from './config.js';

const { Pool } = pg;

let poolInstance: pg.Pool | null = null;

export function getPool(): pg.Pool {
  if (!poolInstance) {
    const { connectionString, ssl } = resolvePostgresConnection();
    const isServerless = process.env.VERCEL === '1';
    poolInstance = new Pool({
      connectionString,
      ssl,
      max: Number(process.env.PG_POOL_MAX || (isServerless ? 4 : 8)),
      idleTimeoutMillis: isServerless ? 15_000 : 30_000,
      connectionTimeoutMillis: 20_000,
      allowExitOnIdle: isServerless,
    });
  }
  return poolInstance;
}

export async function closePool(): Promise<void> {
  if (poolInstance) {
    const pool = poolInstance;
    poolInstance = null;
    await pool.end().catch(() => {});
  }
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
): Promise<QueryResult<T>> {
  return getPool().query<T>(text, params);
}

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export type DbExecutor = {
  query: <T extends QueryResultRow = QueryResultRow>(text: string, params?: unknown[]) => Promise<QueryResult<T>>;
};
