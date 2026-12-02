const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');

const dbPath = path.resolve(__dirname, '../backend/src/config/db.js');
const authMiddlewarePath = path.resolve(__dirname, '../backend/src/middleware/auth.js');
const seedPath = path.resolve(__dirname, '../backend/src/utils/seedGlobalDefaults.js');
const splitsRoutePath = path.resolve(__dirname, '../backend/src/routes/splits.js');
const exercisesRoutePath = path.resolve(__dirname, '../backend/src/routes/exercises.js');
const workoutsRoutePath = path.resolve(__dirname, '../backend/src/routes/workouts.js');
const progressRoutePath = path.resolve(__dirname, '../backend/src/routes/progress.js');

const state = {
  splits: [],
  sessions: [],
  exercises: [],
  workouts: [],
  workoutExercises: [],
  workoutSets: [],
  nextId: 1
};

const norm = (s) => s.trim().toLowerCase().replace(/\s+/g, ' ');

const runSql = async (sql, params = []) => {
  if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };

  // SPLITS
  if (sql.includes('FROM splits WHERE user_id IS NULL')) {
    return { rows: state.splits.filter((s) => s.user_id === null) };
  }
  if (sql.includes('FROM splits') && sql.includes('WHERE (user_id IS NULL OR user_id = $1) AND is_archived = FALSE') && !sql.includes('LOWER(TRIM(name))')) {
    return {
      rows: state.splits
        .filter((s) => (s.user_id === null || s.user_id === params[0]) && !s.is_archived)
        .map((s) => ({ ...s, is_default: s.user_id === null }))
    };
  }
  if (sql.includes('FROM splits') && sql.includes('LOWER(TRIM(name)) = $2')) {
    return {
      rows: state.splits.filter(
        (s) => (s.user_id === null || s.user_id === params[0]) && !s.is_archived && norm(s.name) === params[1]
      )
    };
  }
  if (sql.startsWith('INSERT INTO splits')) {
    const row = sql.includes('VALUES ($1, NULL')
      ? { id: params[0], user_id: null, name: params[1], description: params[2], is_archived: false }
      : { id: params[0], user_id: params[1], name: params[2], description: params[3], is_archived: false };
    state.splits.push(row);
    return { rows: [row] };
  }
  if (sql.startsWith('SELECT id, user_id FROM splits WHERE id = $1')) {
    return { rows: state.splits.filter((s) => s.id === params[0] && !s.is_archived) };
  }
  if (sql.startsWith('SELECT id, name FROM splits WHERE id = $1')) {
    return { rows: state.splits.filter((s) => s.id === params[0] && (s.user_id === null || s.user_id === params[1]) && !s.is_archived) };
  }
  if (sql.includes('FROM splits WHERE id = $1')) {
    return { rows: state.splits.filter((s) => s.id === params[0]).map((s) => ({ ...s, is_default: s.user_id === null })) };
  }

  // SESSIONS
  if (sql.includes('SELECT name FROM sessions WHERE split_id = $1 AND user_id IS NULL')) {
    return { rows: state.sessions.filter((s) => s.split_id === params[0] && s.user_id === null) };
  }
  if (sql.startsWith('INSERT INTO sessions')) {
    const row = sql.includes('VALUES ($1, $2, NULL')
      ? { id: params[0], split_id: params[1], user_id: null, name: params[2], is_archived: false }
      : { id: params[0], split_id: params[1], user_id: params[2], name: params[3], is_archived: false };
    state.sessions.push(row);
    return { rows: [row] };
  }
  if (sql.startsWith('SELECT id, split_id, name FROM sessions WHERE id = $1')) {
    return { rows: state.sessions.filter((s) => s.id === params[0] && (s.user_id === null || s.user_id === params[1]) && !s.is_archived) };
  }

  // EXERCISES
  if (sql.includes('SELECT id, name, muscle_group FROM exercises WHERE user_id IS NULL')) {
    return { rows: state.exercises.filter((e) => e.user_id === null) };
  }
  if (sql.includes('SELECT name FROM exercises WHERE user_id IS NULL')) {
    return { rows: state.exercises.filter((e) => e.user_id === null) };
  }
  if (sql.includes('FROM exercises') && sql.includes('LOWER(TRIM(name)) = $2')) {
    return {
      rows: state.exercises.filter(
        (e) => (e.user_id === null || e.user_id === params[0]) && !e.is_archived && norm(e.name) === params[1]
      )
    };
  }
  if (sql.startsWith('INSERT INTO exercises')) {
    const row = sql.includes('VALUES ($1, NULL')
      ? { id: params[0], user_id: null, name: params[1], muscle_group: params[2] || 'Lainnya', is_archived: false }
      : { id: params[0], user_id: params[1], name: params[2], muscle_group: params[3] || 'Lainnya', is_archived: false };
    state.exercises.push(row);
    return { rows: [row] };
  }
  if (sql.startsWith('SELECT id, user_id FROM exercises WHERE id = $1')) {
    return { rows: state.exercises.filter((e) => e.id === params[0] && !e.is_archived) };
  }
  if (sql.startsWith('SELECT id, name FROM exercises WHERE id = $1')) {
    return { rows: state.exercises.filter((e) => e.id === params[0] && (e.user_id === null || e.user_id === params[1]) && !e.is_archived) };
  }
  if (sql.includes('FROM exercises') && sql.includes('WHERE (user_id IS NULL OR user_id = $1) AND is_archived = FALSE')) {
    return {
      rows: state.exercises
        .filter((e) => (e.user_id === null || e.user_id === params[0]) && !e.is_archived)
        .map((e) => ({ ...e, is_default: e.user_id === null }))
    };
  }
  if (sql.includes('FROM exercises WHERE id = $1')) {
    return { rows: state.exercises.filter((e) => e.id === params[0]).map((e) => ({ ...e, is_default: e.user_id === null })) };
  }
  if (sql.startsWith('SELECT id FROM workout_exercises WHERE exercise_id = $1')) {
    return { rows: state.workoutExercises.filter((we) => we.exercise_id === params[0]) };
  }
  if (sql.startsWith('UPDATE exercises SET is_archived = TRUE')) {
    state.exercises.forEach((e) => { if (e.id === params[0] && e.user_id === params[1]) e.is_archived = true; });
    return { rows: [] };
  }
  if (sql.startsWith('DELETE FROM exercises WHERE id = $1')) {
    state.exercises = state.exercises.filter((e) => !(e.id === params[0] && e.user_id === params[1]));
    return { rows: [] };
  }

  // WORKOUTS
  if (sql.includes("FROM workouts WHERE user_id = $1 AND status = 'in_progress'")) {
    return { rows: state.workouts.filter((w) => w.user_id === params[0] && w.status === 'in_progress') };
  }
  if (sql.includes('COALESCE(MAX(CAST(ws.weight')) {
    const [userId, exId] = params;
    let max = 0;
    for (const ws of state.workoutSets) {
      if (!ws.is_completed) continue;
      const we = state.workoutExercises.find((x) => x.id === ws.workout_exercise_id);
      const w = we ? state.workouts.find((y) => y.id === we.workout_id) : null;
      if (w && w.user_id === userId && w.status === 'completed' && we.exercise_id === exId) {
        max = Math.max(max, Number(ws.weight));
      }
    }
    return { rows: [{ prev_pr: max }] };
  }
  if (sql.startsWith('INSERT INTO workouts')) {
    const [id, user_id, split_id, session_id, split_name_snapshot, session_name_snapshot, date] = params;
    const status = sql.includes("'in_progress'") ? 'in_progress' : 'completed';
    state.workouts.push({ id, user_id, split_id, session_id, split_name_snapshot, session_name_snapshot, date, status });
    return { rows: [] };
  }
  if (sql.startsWith('SELECT id FROM workouts WHERE id = $1 AND user_id = $2')) {
    return { rows: state.workouts.filter((w) => w.id === params[0] && w.user_id === params[1]) };
  }
  if (sql.startsWith('UPDATE workouts')) {
    const [split_id, session_id, split_name_snapshot, session_name_snapshot, date, id, user_id] = params;
    const status = sql.includes("status = 'completed'") ? 'completed' : undefined;
    state.workouts.forEach((w) => {
      if (w.id === id && w.user_id === user_id) {
        Object.assign(w, { split_id, session_id, split_name_snapshot, session_name_snapshot, date });
        if (status) w.status = status;
      }
    });
    return { rows: [] };
  }
  if (sql.startsWith('DELETE FROM workout_exercises WHERE workout_id = $1')) {
    const removedIds = new Set(state.workoutExercises.filter((we) => we.workout_id === params[0]).map((we) => we.id));
    state.workoutExercises = state.workoutExercises.filter((we) => we.workout_id !== params[0]);
    state.workoutSets = state.workoutSets.filter((ws) => !removedIds.has(ws.workout_exercise_id));
    return { rows: [] };
  }
  if (sql.startsWith('INSERT INTO workout_exercises')) {
    const [id, workout_id, exercise_id, exercise_name_snapshot, exercise_order] = params;
    state.workoutExercises.push({ id, workout_id, exercise_id, exercise_name_snapshot, exercise_order });
    return { rows: [] };
  }
  if (sql.startsWith('INSERT INTO workout_sets')) {
    const [id, workout_exercise_id, set_number, weight, reps, is_completed = true] = params;
    state.workoutSets.push({ id, workout_exercise_id, set_number, weight, reps, is_completed });
    return { rows: [] };
  }
  if (sql.startsWith('DELETE FROM workouts WHERE id = $1 AND user_id = $2')) {
    const removedWe = new Set(state.workoutExercises.filter((we) => we.workout_id === params[0]).map((we) => we.id));
    state.workouts = state.workouts.filter((w) => !(w.id === params[0] && w.user_id === params[1]));
    state.workoutExercises = state.workoutExercises.filter((we) => we.workout_id !== params[0]);
    state.workoutSets = state.workoutSets.filter((ws) => !removedWe.has(ws.workout_exercise_id));
    return { rows: [] };
  }

  // PROGRESS
  if (sql.includes('FROM workout_sets ws') && sql.includes('WHERE we.exercise_id = $1 AND w.user_id = $2')) {
    const [exId, userId] = params;
    const rows = state.workoutSets
      .map((ws) => {
        if (!ws.is_completed) return null;
        const we = state.workoutExercises.find((x) => x.id === ws.workout_exercise_id);
        const w = we ? state.workouts.find((y) => y.id === we.workout_id) : null;
        if (!we || !w || we.exercise_id !== exId || w.user_id !== userId || w.status !== 'completed') return null;
        return { date: w.date, weight: ws.weight, reps: ws.reps, set_number: ws.set_number };
      })
      .filter(Boolean)
      .sort((a, b) => a.date.localeCompare(b.date) || a.set_number - b.set_number);
    return { rows };
  }

  throw new Error(`Query test tidak didukung: ${sql}`);
};

const dbMock = {
  generateId: () => `id-${state.nextId++}`,
  query: async (sql, params) => (await runSql(sql, params)).rows,
  getClient: async () => ({
    query: runSql,
    release: () => {}
  })
};

require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: dbMock };
require.cache[authMiddlewarePath] = {
  id: authMiddlewarePath,
  filename: authMiddlewarePath,
  loaded: true,
  exports: { authenticate: (req, res, next) => next(), signToken: (id) => `token-${id}` }
};

delete require.cache[seedPath];
delete require.cache[splitsRoutePath];
delete require.cache[exercisesRoutePath];
delete require.cache[workoutsRoutePath];
delete require.cache[progressRoutePath];

const { seedGlobalDefaults } = require(seedPath);
const splitsRouter = require(splitsRoutePath);
const exercisesRouter = require(exercisesRoutePath);
const workoutsRouter = require(workoutsRoutePath);
const progressRouter = require(progressRoutePath);

const getHandler = (router, method, routePath) => {
  const layer = router.stack.find((l) => l.route?.path === routePath && l.route.methods[method]);
  return layer.route.stack[layer.route.stack.length - 1].handle;
};

const response = () => {
  const result = { statusCode: 200, body: undefined };
  result.status = (code) => { result.statusCode = code; return result; };
  result.json = (body) => { result.body = body; return result; };
  return result;
};

test.beforeEach(async () => {
  state.splits = [];
  state.sessions = [];
  state.exercises = [];
  state.workouts = [];
  state.workoutExercises = [];
  state.workoutSets = [];
  state.nextId = 1;
  await seedGlobalDefaults();
});

test('seedGlobalDefaults seeds 4 splits, 9 sessions (no A/B), and 23 exercises idempotently', async () => {
  assert.equal(state.splits.length, 4);
  assert.equal(state.sessions.length, 9);
  assert.equal(state.exercises.length, 23);
  assert.equal(state.splits.every((s) => s.user_id === null), true);
  assert.equal(state.sessions.some((s) => s.name.includes('Push A')), false);

  await seedGlobalDefaults();
  assert.equal(state.splits.length, 4);
  assert.equal(state.sessions.length, 9);
  assert.equal(state.exercises.length, 23);
});

test('global defaults cannot be edited/deleted by users, while custom exercises soft-delete if used in history', async () => {
  const globalSplitId = state.splits[0].id;
  const editGlobalRes = response();
  await getHandler(splitsRouter, 'put', '/:id')({ userId: 'u1', params: { id: globalSplitId }, body: { name: 'Hacked' } }, editGlobalRes);
  assert.equal(editGlobalRes.statusCode, 403);

  // User u1 creates custom exercise
  const createExRes = response();
  await getHandler(exercisesRouter, 'post', '/')({ userId: 'u1', body: { name: 'Cable Fly' } }, createExRes);
  assert.equal(createExRes.statusCode, 201);
  const customExId = createExRes.body.id;

  // User u2 cannot see or delete u1's custom exercise
  const u2ListRes = response();
  await getHandler(exercisesRouter, 'get', '/')({ userId: 'u2' }, u2ListRes);
  assert.equal(u2ListRes.body.some((e) => e.id === customExId), false);

  // User u1 logs a workout using Push session + custom exercise (no muscle restriction)
  const pplSplit = state.splits.find((s) => s.name === 'Push Pull Legs');
  const pushSession = state.sessions.find((s) => s.split_id === pplSplit.id && s.name === 'Push');
  const logRes = response();
  await getHandler(workoutsRouter, 'post', '/')({
    userId: 'u1',
    body: {
      date: '2026-12-02',
      split_id: pplSplit.id,
      session_id: pushSession.id,
      exercises: [{ exercise_id: customExId, sets: [{ weight: 20, reps: 12 }] }]
    }
  }, logRes);
  assert.equal(logRes.statusCode, 201);

  // Deleting custom exercise archives it instead of destroying workout history
  const delExRes = response();
  await getHandler(exercisesRouter, 'delete', '/:id')({ userId: 'u1', params: { id: customExId } }, delExRes);
  assert.equal(delExRes.statusCode, 200);
  assert.equal(delExRes.body.archived, true);
  assert.equal(state.workoutExercises.length, 1);
  assert.equal(state.workoutExercises[0].exercise_name_snapshot, 'Cable Fly');
});

test('workout validation rejects mismatched split/session, and edit/delete updates progress & PR consistently', async () => {
  const pplSplit = state.splits.find((s) => s.name === 'Push Pull Legs');
  const arnoldSplit = state.splits.find((s) => s.name === 'Arnold Split');
  const chestBackSession = state.sessions.find((s) => s.split_id === arnoldSplit.id && s.name === 'Chest & Back');
  const pushSession = state.sessions.find((s) => s.split_id === pplSplit.id && s.name === 'Push');
  const squatEx = state.exercises.find((e) => e.name === 'Squat');

  // Mismatched split & session rejected
  const badRes = response();
  await getHandler(workoutsRouter, 'post', '/')({
    userId: 'u1',
    body: {
      date: '2026-12-01',
      split_id: pplSplit.id,
      session_id: chestBackSession.id,
      exercises: [{ exercise_id: squatEx.id, sets: [{ weight: 100, reps: 5 }] }]
    }
  }, badRes);
  assert.equal(badRes.statusCode, 400);

  // Valid workout logged (Squat inside Push session is allowed!)
  const w1 = response();
  await getHandler(workoutsRouter, 'post', '/')({
    userId: 'u1',
    body: {
      date: '2026-12-01',
      split_id: pplSplit.id,
      session_id: pushSession.id,
      exercises: [{ exercise_id: squatEx.id, sets: [{ weight: 80, reps: 8 }, { weight: 100, reps: 5 }] }]
    }
  }, w1);
  assert.equal(w1.statusCode, 201);

  const prog1 = response();
  await getHandler(progressRouter, 'get', '/exercises/:id/progress')({ userId: 'u1', params: { id: squatEx.id } }, prog1);
  assert.equal(prog1.body.pr, 100);
  assert.deepEqual(prog1.body.chartHistory, [{ date: '2026-12-01', maxWeight: 100 }]);

  // Edit workout to 120 kg -> PR & chartHistory update
  const editRes = response();
  await getHandler(workoutsRouter, 'put', '/:id')({
    userId: 'u1',
    params: { id: w1.body.id },
    body: {
      date: '2026-12-01',
      split_id: pplSplit.id,
      session_id: pushSession.id,
      exercises: [{ exercise_id: squatEx.id, sets: [{ weight: 120, reps: 3 }] }]
    }
  }, editRes);
  assert.equal(editRes.statusCode, 200);

  const prog2 = response();
  await getHandler(progressRouter, 'get', '/exercises/:id/progress')({ userId: 'u1', params: { id: squatEx.id } }, prog2);
  assert.equal(prog2.body.pr, 120);

  // Delete workout -> PR resets to 0
  const delRes = response();
  await getHandler(workoutsRouter, 'delete', '/:id')({ userId: 'u1', params: { id: w1.body.id } }, delRes);
  assert.equal(delRes.statusCode, 200);

  const prog3 = response();
  await getHandler(progressRouter, 'get', '/exercises/:id/progress')({ userId: 'u1', params: { id: squatEx.id } }, prog3);
  assert.equal(prog3.body.pr, 0);
  assert.equal(prog3.body.chartHistory.length, 0);
});
