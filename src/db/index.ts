import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export function isTransientIdleDisconnect(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; message?: unknown };
  const code = typeof e.code === 'string' ? e.code : '';
  const message = typeof e.message === 'string' ? e.message : '';
  return (
    code === 'ECONNRESET' ||
    code === 'EPIPE' ||
    code === 'ETIMEDOUT' ||
    code === '57P01' ||
    code === '57P02' ||
    code === '57P03' ||
    message.includes('Connection terminated') ||
    message.includes('terminating connection due to administrator command') ||
    message.includes('server closed the connection unexpectedly')
  );
}

export const createPool = () => {
  if (!global._postgresPool) {
    const useSsl =
      process.env.SQL_SSL === 'true' ||
      process.env.PGSSLMODE === 'require' ||
      process.env.PGSSLMODE === 'verify-full';

    global._postgresPool = new Pool({
      host: process.env.SQL_HOST,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: 10,
      idleTimeoutMillis: 5000,
      connectionTimeoutMillis: 15000,
      statement_timeout: 15000,
      allowExitOnIdle: true,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
      ...(useSsl ? { ssl: { rejectUnauthorized: process.env.SQL_SSL_REJECT_UNAUTHORIZED !== 'false' } } : {}),
    });

    global._postgresPool.on('error', (err) => {
      // Scale-to-zero Cloud SQL instances and Auth Proxy cleanly drop idle sockets;
      // pg.Pool automatically evicts the dead client and opens a fresh connection on the next query.
      if (isTransientIdleDisconnect(err)) {
        return;
      }
      const message = err instanceof Error ? err.message : String(err);
      console.warn('Idle SQL pool client reset:', message);
    });
  }
  return global._postgresPool;
};

const pool = createPool();

export const db = drizzle(pool, { schema });
