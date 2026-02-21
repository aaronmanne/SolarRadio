import pg from 'pg';

const { Pool } = pg;

function buildConfigFromEnv() {
  if (process.env.DATABASE_URL) {
    return {
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.PGSSL === 'true' || process.env.PGSSLMODE === 'require' ? { rejectUnauthorized: false } : undefined,
    };
  }
  return {
    host: process.env.PGHOST || 'localhost',
    port: process.env.PGPORT ? Number(process.env.PGPORT) : 5432,
    user: process.env.PGUSER,
    password: process.env.PGPASSWORD,
    database: process.env.PGDATABASE,
    ssl: process.env.PGSSL === 'true' || process.env.PGSSLMODE === 'require' ? { rejectUnauthorized: false } : undefined,
  };
}

let pool;

export function getPool() {
  if (pool) return pool;
  if (!process.env.DATABASE_URL && !process.env.PGHOST && !process.env.PGDATABASE) {
    return null;
  }
  pool = new Pool(buildConfigFromEnv());
  pool.on('error', (err) => {
    console.error('[pg] unexpected error', err);
  });
  return pool;
}

export async function withPool(fn) {
  const p = getPool();
  if (!p) return null;
  return fn(p);
}

export default getPool;
