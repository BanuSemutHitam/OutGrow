-- ============================================================
-- OUTGROW - GYM PERFORMANCE TRACKING SYSTEM DATABASE SCHEMA
-- PostgreSQL / Supabase
-- ============================================================

-- USERS
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS users_username_normalized
  ON users (LOWER(TRIM(username)));

-- SPLITS (user_id NULL = Global Default, user_id NOT NULL = Custom User)
CREATE TABLE IF NOT EXISTS splits (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS splits_global_unique_name
  ON splits (LOWER(TRIM(name))) WHERE user_id IS NULL;

-- SESSIONS (user_id NULL = Global Default, user_id NOT NULL = Custom User)
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  split_id TEXT NOT NULL REFERENCES splits(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- EXERCISES (user_id NULL = Global Default, user_id NOT NULL = Custom User)
CREATE TABLE IF NOT EXISTS exercises (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  muscle_group TEXT NOT NULL DEFAULT 'Lainnya',
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS exercises_global_unique_name
  ON exercises (LOWER(TRIM(name))) WHERE user_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS exercises_user_active_unique_name
  ON exercises (user_id, LOWER(TRIM(name))) WHERE user_id IS NOT NULL AND is_archived = FALSE;

-- WORKOUTS (actual performed workout on a date)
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

-- WORKOUT_EXERCISES (actual exercises performed in a workout)
CREATE TABLE IF NOT EXISTS workout_exercises (
  id TEXT PRIMARY KEY,
  workout_id TEXT NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
  exercise_id TEXT NOT NULL REFERENCES exercises(id) ON DELETE RESTRICT,
  exercise_name_snapshot TEXT NOT NULL DEFAULT '',
  exercise_order INTEGER NOT NULL DEFAULT 0
);

-- WORKOUT_SETS (weight x reps)
CREATE TABLE IF NOT EXISTS workout_sets (
  id TEXT PRIMARY KEY,
  workout_exercise_id TEXT NOT NULL REFERENCES workout_exercises(id) ON DELETE CASCADE,
  set_number INTEGER NOT NULL,
  weight NUMERIC(6,2) NOT NULL CHECK (weight >= 0),
  reps INTEGER NOT NULL CHECK (reps >= 1),
  is_completed BOOLEAN NOT NULL DEFAULT TRUE
);

-- INDEXES
CREATE INDEX IF NOT EXISTS idx_splits_user ON splits(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_split ON sessions(split_id);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_exercises_user ON exercises(user_id);
CREATE INDEX IF NOT EXISTS idx_workouts_user_date ON workouts(user_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_workouts_session ON workouts(session_id);
CREATE INDEX IF NOT EXISTS idx_we_workout ON workout_exercises(workout_id);
CREATE INDEX IF NOT EXISTS idx_we_exercise_workout ON workout_exercises(exercise_id, workout_id);
CREATE INDEX IF NOT EXISTS idx_ws_we ON workout_sets(workout_exercise_id);
