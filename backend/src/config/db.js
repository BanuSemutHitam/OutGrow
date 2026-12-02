const crypto = require('crypto');
const { Pool } = require('pg');

let pgPool = null;

const initDb = async () => {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.error('[DB] FATAL: DATABASE_URL tidak ditemukan di backend/.env');
    console.error('[DB] Aplikasi mewajibkan koneksi Supabase / PostgreSQL.');
    process.exit(1);
  }

  try {
    pgPool = new Pool({
      connectionString,
      ssl: connectionString.includes('localhost') ? false : { rejectUnauthorized: false }
    });

    const client = await pgPool.connect();
    client.release();
    console.log('[DB] Connected to PostgreSQL / Supabase successfully.');
    await initPostgresTables();
  } catch (err) {
    console.error('[DB] FATAL: Gagal koneksi ke Supabase / PostgreSQL:', err.message);
    if (err.message.includes('ENOTFOUND')) {
      console.error('[DB] Host tidak ditemukan. Gunakan connection pooler Supabase (IPv4 compatible), bukan direct connection.');
    }
    process.exit(1);
  }
};

const initPostgresTables = async () => {
  const schema = `
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    );

    -- Migration helper if table previously had email column
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'users' AND column_name = 'username'
      ) THEN
        ALTER TABLE users ADD COLUMN username TEXT;
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'users' AND column_name = 'email'
        ) THEN
          UPDATE users SET username = LOWER(SPLIT_PART(email, '@', 1)) WHERE username IS NULL;
          ALTER TABLE users ALTER COLUMN email DROP NOT NULL;
        END IF;
        ALTER TABLE users ALTER COLUMN username SET NOT NULL;
        CREATE UNIQUE INDEX IF NOT EXISTS users_username_idx ON users (LOWER(username));
      END IF;
    END $$;

    CREATE TABLE IF NOT EXISTS splits (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      is_archived BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    );

    ALTER TABLE splits ALTER COLUMN user_id DROP NOT NULL;
    ALTER TABLE splits ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE;
    CREATE UNIQUE INDEX IF NOT EXISTS splits_global_unique_name ON splits (LOWER(TRIM(name))) WHERE user_id IS NULL;

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      split_id TEXT NOT NULL REFERENCES splits(id) ON DELETE CASCADE,
      user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      is_archived BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    );

    ALTER TABLE sessions ALTER COLUMN user_id DROP NOT NULL;
    ALTER TABLE sessions ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE;

    CREATE TABLE IF NOT EXISTS exercises (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      muscle_group TEXT NOT NULL DEFAULT 'Lainnya',
      is_archived BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    );

    ALTER TABLE exercises ALTER COLUMN user_id DROP NOT NULL;
    ALTER TABLE exercises ADD COLUMN IF NOT EXISTS muscle_group TEXT NOT NULL DEFAULT 'Lainnya';
    ALTER TABLE exercises ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE;
    DROP INDEX IF EXISTS exercises_user_norm_idx;
    CREATE UNIQUE INDEX IF NOT EXISTS exercises_global_unique_name
      ON exercises (LOWER(TRIM(name))) WHERE user_id IS NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS exercises_user_active_unique_name
      ON exercises (user_id, LOWER(TRIM(name))) WHERE user_id IS NOT NULL AND is_archived = FALSE;

    CREATE TABLE IF NOT EXISTS workouts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      split_id TEXT REFERENCES splits(id) ON DELETE RESTRICT,
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE RESTRICT,
      split_name_snapshot TEXT NOT NULL DEFAULT '',
      session_name_snapshot TEXT NOT NULL DEFAULT '',
      date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'completed',
      started_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
      completed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    );

    ALTER TABLE workouts ADD COLUMN IF NOT EXISTS split_id TEXT REFERENCES splits(id) ON DELETE RESTRICT;
    ALTER TABLE workouts ADD COLUMN IF NOT EXISTS split_name_snapshot TEXT NOT NULL DEFAULT '';
    ALTER TABLE workouts ADD COLUMN IF NOT EXISTS session_name_snapshot TEXT NOT NULL DEFAULT '';
    ALTER TABLE workouts ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'completed';
    ALTER TABLE workouts ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP;
    ALTER TABLE workouts ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;
    ALTER TABLE workouts ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP;

    CREATE TABLE IF NOT EXISTS workout_exercises (
      id TEXT PRIMARY KEY,
      workout_id TEXT NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
      exercise_id TEXT NOT NULL REFERENCES exercises(id) ON DELETE RESTRICT,
      exercise_name_snapshot TEXT NOT NULL DEFAULT '',
      exercise_order INTEGER NOT NULL DEFAULT 0
    );

    ALTER TABLE workout_exercises ADD COLUMN IF NOT EXISTS exercise_name_snapshot TEXT NOT NULL DEFAULT '';
    ALTER TABLE workout_exercises ADD COLUMN IF NOT EXISTS exercise_order INTEGER NOT NULL DEFAULT 0;

    CREATE TABLE IF NOT EXISTS workout_sets (
      id TEXT PRIMARY KEY,
      workout_exercise_id TEXT NOT NULL REFERENCES workout_exercises(id) ON DELETE CASCADE,
      set_number INTEGER NOT NULL,
      weight NUMERIC(6,2) NOT NULL,
      reps INTEGER NOT NULL,
      is_completed BOOLEAN NOT NULL DEFAULT TRUE
    );

    ALTER TABLE workout_sets ADD COLUMN IF NOT EXISTS is_completed BOOLEAN NOT NULL DEFAULT TRUE;

    CREATE INDEX IF NOT EXISTS idx_workouts_user_date ON workouts(user_id, date DESC);
    CREATE INDEX IF NOT EXISTS idx_we_exercise_workout ON workout_exercises(exercise_id, workout_id);
  `;
  await pgPool.query(schema);
};

const query = async (sqlText, params = []) => {
  const res = await pgPool.query(sqlText, params);
  return res.rows;
};

const getClient = async () => {
  const client = await pgPool.connect();
  return {
    query: (text, params) => client.query(text, params),
    release: () => client.release()
  };
};

const generateId = () => crypto.randomUUID();

module.exports = {
  initDb,
  query,
  getClient,
  generateId,
  getMode: () => 'postgres'
};
