import pg from 'pg';

const { Pool } = pg;
let pool;

function connectionString() {
  return process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.NEON_DATABASE_URL || '';
}

export function getPool() {
  if (pool) return pool;
  const cs = connectionString();
  if (!cs) throw new Error('DATABASE_URL is not set');
  const local = /localhost|127\.0\.0\.1|host=\/tmp/.test(cs);
  pool = new Pool({
    connectionString: cs,
    ssl: local ? false : { rejectUnauthorized: true },
    max: 3,
    idleTimeoutMillis: 10_000,
  });
  return pool;
}

export async function query(text, params = []) {
  const res = await getPool().query(text, params);
  return res.rows;
}

export async function one(text, params = []) {
  const rows = await query(text, params);
  return rows[0] || null;
}

export async function getSetting(key) {
  const row = await one('SELECT value FROM settings WHERE key = $1', [key]);
  return row ? row.value : null;
}

export async function setSetting(key, value) {
  await query(
    'INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value',
    [key, value],
  );
}

export async function deleteSetting(key) {
  await query('DELETE FROM settings WHERE key = $1', [key]);
}
