// Postgres connection (DATABASE_URL). The tables are created by `npm run db:migrate`.
require('./env');
const { Pool } = require('pg');

let pool;

function getPool() {
  if (!pool) {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 3,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 10000,
    });
    pool.on('error', (err) => console.error(`Database connection error: ${err.message}`));
  }
  return pool;
}

const query = (text, params) => getPool().query(text, params);

// Runs fn(client) inside a transaction and returns its result.
async function transaction(fn) {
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

async function close() {
  if (pool) await pool.end();
  pool = null;
}

const hasDatabase = () => Boolean(process.env.DATABASE_URL);

module.exports = { query, transaction, close, hasDatabase };
