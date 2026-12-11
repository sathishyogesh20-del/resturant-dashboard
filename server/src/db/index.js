import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import pg from 'pg';
import { env } from '../config/env.js';
import { seedDishes } from './seedData.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Return COUNT(*) (bigint) and NUMERIC as JS numbers instead of strings
pg.types.setTypeParser(20, (v) => parseInt(v, 10));
pg.types.setTypeParser(1700, (v) => parseFloat(v));

if (!env.databaseUrl) {
  console.error(
    '[DB] DATABASE_URL is not set. Add your PostgreSQL connection string to the environment ' +
      '(Render -> Environment, or the local .env file).'
  );
  process.exit(1);
}

const isLocalDb = /@(localhost|127\.0\.0\.1)(:|\/)/.test(env.databaseUrl);

export const pool = new pg.Pool({
  connectionString: env.databaseUrl,
  ssl: isLocalDb ? false : { rejectUnauthorized: false },
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 15_000,
});

pool.on('error', (err) => {
  console.error('[DB] idle client error:', err.message);
});

/**
 * Run `fn(client)` inside a transaction. Commits on success, rolls back on error.
 * Use the `client` passed to fn for every query that belongs to the transaction.
 */
export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore rollback failure
    }
    throw err;
  } finally {
    client.release();
  }
}

const INIT_LOCK_ID = 727_272;

/**
 * Create tables (if missing) and insert starter data (only once, ever).
 * Existing data is NEVER deleted or reset.
 */
export async function initDatabase() {
  const client = await pool.connect();
  try {
    // Prevents two instances starting at the same moment from racing
    await client.query('SELECT pg_advisory_lock($1)', [INIT_LOCK_ID]);
    try {
      const schema = fs.readFileSync(path.resolve(__dirname, 'schema.sql'), 'utf8');
      await client.query(schema);
      await seedInitialData(client);
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [INIT_LOCK_ID]);
    }
  } finally {
    client.release();
  }
}

async function seedInitialData(client) {
  // 10 tables + default settings (idempotent)
  await client.query(
    `INSERT INTO tables (number, status)
     SELECT n, 'available' FROM generate_series(1, 10) AS n
     ON CONFLICT (number) DO NOTHING`
  );
  await client.query(
    `INSERT INTO settings (id, restaurant_name, tax_percent, currency)
     VALUES (1, 'Saffron & Hearth Bistro', 5, '$')
     ON CONFLICT (id) DO NOTHING`
  );

  // Starter menu: only on the very first start. If the admin later deletes
  // every dish on purpose, they are NOT re-added on the next restart.
  const { rows: flag } = await client.query("SELECT value FROM app_meta WHERE key = 'menu_seeded'");
  if (flag.length === 0) {
    const { rows: countRows } = await client.query('SELECT COUNT(*) AS count FROM menu_items');
    if (countRows[0].count === 0) {
      const now = new Date().toISOString();
      for (const dish of seedDishes) {
        await client.query(
          `INSERT INTO menu_items
             (name, description, category, price, image, prep_minutes, available, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, 1, $7, $7)`,
          [dish.name, dish.description, dish.category, dish.price, dish.image, dish.prep_minutes, now]
        );
      }
    }
    await client.query("INSERT INTO app_meta (key, value) VALUES ('menu_seeded', 'yes') ON CONFLICT (key) DO NOTHING");
  }
}
