const express = require('express');
const { query, getClient, generateId } = require('../config/db');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

const validateSplitAndSession = async (userId, split_id, session_id) => {
  const splitRows = await query(
    'SELECT id, name FROM splits WHERE id = $1 AND (user_id IS NULL OR user_id = $2) AND is_archived = FALSE',
    [split_id, userId]
  );
  if (!splitRows.length) {
    return { status: 404, message: 'Split tidak ditemukan atau tidak dapat diakses' };
  }

  const sessionRows = await query(
    'SELECT id, split_id, name FROM sessions WHERE id = $1 AND (user_id IS NULL OR user_id = $2) AND is_archived = FALSE',
    [session_id, userId]
  );
  if (!sessionRows.length || sessionRows[0].split_id !== split_id) {
    return { status: 400, message: 'Session tidak valid atau tidak termasuk dalam Split yang dipilih' };
  }

  return { split: splitRows[0], session: sessionRows[0] };
};

const validateAndResolveWorkout = async (userId, body, { allowEmpty = false } = {}) => {
  const { date, split_id, session_id, exercises = [] } = body;
  if (!date || !split_id || !session_id) {
    return { status: 400, message: 'Tanggal, split, dan session wajib diisi' };
  }
  if (!allowEmpty && (!Array.isArray(exercises) || exercises.length === 0)) {
    return { status: 400, message: 'Tambahkan minimal satu latihan' };
  }

  const ctx = await validateSplitAndSession(userId, split_id, session_id);
  if (ctx.status) return ctx;

  const resolvedExercises = [];
  for (const ex of exercises) {
    if (!ex.exercise_id) continue;
    const exRows = await query(
      'SELECT id, name FROM exercises WHERE id = $1 AND (user_id IS NULL OR user_id = $2) AND is_archived = FALSE',
      [ex.exercise_id, userId]
    );
    if (!exRows.length) {
      return { status: 404, message: 'Salah satu latihan tidak ditemukan atau tidak dapat diakses' };
    }

    const rawSets = Array.isArray(ex.sets) ? ex.sets : [];
    const validatedSets = [];
    for (let i = 0; i < rawSets.length; i++) {
      const s = rawSets[i];
      const isCompleted = s.is_completed !== false;
      if (!allowEmpty && !isCompleted) continue;

      const weight = Number(s.weight === '' || s.weight === undefined ? 0 : s.weight);
      const reps = Number(s.reps === '' || s.reps === undefined ? 0 : s.reps);
      if (!allowEmpty && (Number.isNaN(weight) || weight < 0 || !Number.isInteger(reps) || reps < 1)) {
        return { status: 400, message: `Beban minimal 0 kg dan reps minimal 1 pada ${exRows[0].name}` };
      }
      validatedSets.push({
        set_number: validatedSets.length + 1,
        weight: Number.isNaN(weight) ? 0 : weight,
        reps: Number.isNaN(reps) ? 0 : reps,
        is_completed: isCompleted
      });
    }

    if (!allowEmpty && validatedSets.length === 0) continue;
    resolvedExercises.push({
      exercise_id: exRows[0].id,
      exercise_name: exRows[0].name,
      sets: validatedSets
    });
  }

  if (!allowEmpty && resolvedExercises.length === 0) {
    return { status: 400, message: 'Selesaikan minimal satu set (centang ✓) sebelum menyimpan latihan' };
  }

  return {
    date,
    split: ctx.split,
    session: ctx.session,
    exercises: resolvedExercises
  };
};

// GET active (in_progress) workout for the authenticated user
router.get('/active', authenticate, async (req, res) => {
  try {
    const activeRows = await query(
      `SELECT w.*, COALESCE(w.split_id, s.split_id) AS resolved_split_id,
              COALESCE(s.name, w.session_name_snapshot) AS session_name,
              COALESCE(sp.name, w.split_name_snapshot) AS split_name
       FROM workouts w
       LEFT JOIN sessions s ON w.session_id = s.id
       LEFT JOIN splits sp ON COALESCE(w.split_id, s.split_id) = sp.id
       WHERE w.user_id = $1 AND w.status = 'in_progress'
       ORDER BY w.updated_at DESC
       LIMIT 1`,
      [req.userId]
    );
    if (!activeRows.length) return res.json(null);

    const w = activeRows[0];
    const exercises = await query(
      `SELECT we.id AS we_id, we.exercise_id, we.exercise_order,
              COALESCE(e.name, we.exercise_name_snapshot) AS exercise_name
       FROM workout_exercises we
       LEFT JOIN exercises e ON we.exercise_id = e.id
       WHERE we.workout_id = $1
       ORDER BY we.exercise_order ASC, we.id ASC`,
      [w.id]
    );
    for (const ex of exercises) {
      ex.sets = await query(
        'SELECT * FROM workout_sets WHERE workout_exercise_id = $1 ORDER BY set_number ASC',
        [ex.we_id]
      );
    }

    res.json({ ...w, split_id: w.resolved_split_id, exercises });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// PUT autosave active workout (creates or updates in_progress workout)
router.put('/active', authenticate, async (req, res) => {
  try {
    const resolved = await validateAndResolveWorkout(req.userId, req.body, { allowEmpty: true });
    if (resolved.status) return res.status(resolved.status).json({ message: resolved.message });

    const existing = await query(
      "SELECT id FROM workouts WHERE user_id = $1 AND status = 'in_progress' ORDER BY updated_at DESC LIMIT 1",
      [req.userId]
    );
    const workoutId = existing.length ? existing[0].id : generateId();

    const client = await getClient();
    try {
      await client.query('BEGIN');
      if (existing.length) {
        await client.query(
          `UPDATE workouts
           SET split_id = $1, session_id = $2, split_name_snapshot = $3, session_name_snapshot = $4, date = $5, updated_at = CURRENT_TIMESTAMP
           WHERE id = $6 AND user_id = $7`,
          [resolved.split.id, resolved.session.id, resolved.split.name, resolved.session.name, resolved.date, workoutId, req.userId]
        );
        await client.query('DELETE FROM workout_exercises WHERE workout_id = $1', [workoutId]);
      } else {
        await client.query(
          `INSERT INTO workouts (id, user_id, split_id, session_id, split_name_snapshot, session_name_snapshot, date, status, started_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'in_progress', CURRENT_TIMESTAMP)`,
          [workoutId, req.userId, resolved.split.id, resolved.session.id, resolved.split.name, resolved.session.name, resolved.date]
        );
      }

      for (let i = 0; i < resolved.exercises.length; i++) {
        const ex = resolved.exercises[i];
        const weId = generateId();
        await client.query(
          `INSERT INTO workout_exercises (id, workout_id, exercise_id, exercise_name_snapshot, exercise_order)
           VALUES ($1, $2, $3, $4, $5)`,
          [weId, workoutId, ex.exercise_id, ex.exercise_name, i]
        );
        for (const set of ex.sets) {
          await client.query(
            'INSERT INTO workout_sets (id, workout_exercise_id, set_number, weight, reps, is_completed) VALUES ($1, $2, $3, $4, $5, $6)',
            [generateId(), weId, set.set_number, set.weight, set.reps, set.is_completed]
          );
        }
      }
      await client.query('COMMIT');
      res.json({ id: workoutId, status: 'in_progress' });
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch (_) {}
      throw err;
    } finally {
      client.release();
    }
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// DELETE discard active workout
router.delete('/active', authenticate, async (req, res) => {
  try {
    await query("DELETE FROM workouts WHERE user_id = $1 AND status = 'in_progress'", [req.userId]);
    res.json({ message: 'Latihan aktif dibatalkan' });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// GET all completed workouts of authenticated user
router.get('/', authenticate, async (req, res) => {
  try {
    const rows = await query(
      `SELECT w.id, w.date, w.split_id, w.session_id, w.started_at, w.completed_at, w.created_at, w.updated_at,
              COALESCE(s.name, w.session_name_snapshot) AS session_name,
              COALESCE(sp.name, w.split_name_snapshot) AS split_name
       FROM workouts w
       LEFT JOIN sessions s ON w.session_id = s.id
       LEFT JOIN splits sp ON COALESCE(w.split_id, s.split_id) = sp.id
       WHERE w.user_id = $1 AND w.status = 'completed'
       ORDER BY w.date DESC, w.created_at DESC`,
      [req.userId]
    );
    res.json(rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST complete & save workout (promotes active workout if present, or creates new completed workout)
router.post('/', authenticate, async (req, res) => {
  try {
    const resolved = await validateAndResolveWorkout(req.userId, req.body, { allowEmpty: false });
    if (resolved.status) return res.status(resolved.status).json({ message: resolved.message });

    // Check previous PRs before saving so summary can report new PRs
    const newPrs = [];
    for (const ex of resolved.exercises) {
      const maxInSession = ex.sets.reduce((m, s) => Math.max(m, s.weight), 0);
      const prevRows = await query(
        `SELECT COALESCE(MAX(CAST(ws.weight AS NUMERIC(6,2))), 0) AS prev_pr
         FROM workout_sets ws
         JOIN workout_exercises we ON ws.workout_exercise_id = we.id
         JOIN workouts w ON we.workout_id = w.id
         WHERE w.user_id = $1 AND w.status = 'completed' AND ws.is_completed = TRUE AND we.exercise_id = $2`,
        [req.userId, ex.exercise_id]
      );
      const prevPr = Number(prevRows[0]?.prev_pr || 0);
      if (maxInSession > 0 && maxInSession > prevPr) {
        newPrs.push({ exercise_id: ex.exercise_id, name: ex.exercise_name, weight: maxInSession, previousPr: prevPr });
      }
    }

    const activeRows = req.body.is_manual_report
      ? []
      : await query(
          "SELECT id FROM workouts WHERE user_id = $1 AND status = 'in_progress' ORDER BY updated_at DESC LIMIT 1",
          [req.userId]
        );
    const workoutId = activeRows.length ? activeRows[0].id : generateId();

    const client = await getClient();
    try {
      await client.query('BEGIN');
      if (activeRows.length) {
        await client.query(
          `UPDATE workouts
           SET split_id = $1, session_id = $2, split_name_snapshot = $3, session_name_snapshot = $4, date = $5,
               status = 'completed', completed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
           WHERE id = $6 AND user_id = $7`,
          [resolved.split.id, resolved.session.id, resolved.split.name, resolved.session.name, resolved.date, workoutId, req.userId]
        );
        await client.query('DELETE FROM workout_exercises WHERE workout_id = $1', [workoutId]);
      } else {
        await client.query(
          `INSERT INTO workouts (id, user_id, split_id, session_id, split_name_snapshot, session_name_snapshot, date, status, started_at, completed_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'completed', COALESCE($8::timestamptz, CURRENT_TIMESTAMP), CURRENT_TIMESTAMP)`,
          [workoutId, req.userId, resolved.split.id, resolved.session.id, resolved.split.name, resolved.session.name, resolved.date, req.body.started_at || null]
        );
      }

      for (let i = 0; i < resolved.exercises.length; i++) {
        const ex = resolved.exercises[i];
        const weId = generateId();
        await client.query(
          `INSERT INTO workout_exercises (id, workout_id, exercise_id, exercise_name_snapshot, exercise_order)
           VALUES ($1, $2, $3, $4, $5)`,
          [weId, workoutId, ex.exercise_id, ex.exercise_name, i]
        );
        for (const set of ex.sets) {
          await client.query(
            'INSERT INTO workout_sets (id, workout_exercise_id, set_number, weight, reps, is_completed) VALUES ($1, $2, $3, $4, $5, TRUE)',
            [generateId(), weId, set.set_number, set.weight, set.reps]
          );
        }
      }
      await client.query('COMMIT');
      res.status(201).json({ id: workoutId, message: 'Latihan berhasil disimpan', newPrs });
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch (_) {}
      throw err;
    } finally {
      client.release();
    }
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// GET single workout detail
router.get('/:id', authenticate, async (req, res) => {
  try {
    const workoutRows = await query(
      `SELECT w.*, COALESCE(w.split_id, s.split_id) AS resolved_split_id,
              COALESCE(s.name, w.session_name_snapshot) AS session_name,
              COALESCE(sp.name, w.split_name_snapshot) AS split_name
       FROM workouts w
       LEFT JOIN sessions s ON w.session_id = s.id
       LEFT JOIN splits sp ON COALESCE(w.split_id, s.split_id) = sp.id
       WHERE w.id = $1 AND w.user_id = $2`,
      [req.params.id, req.userId]
    );
    if (!workoutRows.length) return res.status(404).json({ message: 'Latihan tidak ditemukan' });

    const exercises = await query(
      `SELECT we.id AS we_id, we.exercise_id, we.exercise_order,
              COALESCE(e.name, we.exercise_name_snapshot) AS exercise_name
       FROM workout_exercises we
       LEFT JOIN exercises e ON we.exercise_id = e.id
       WHERE we.workout_id = $1
       ORDER BY we.exercise_order ASC, we.id ASC`,
      [req.params.id]
    );
    for (const exercise of exercises) {
      exercise.sets = await query(
        'SELECT * FROM workout_sets WHERE workout_exercise_id = $1 ORDER BY set_number ASC',
        [exercise.we_id]
      );
    }
    res.json({ ...workoutRows[0], split_id: workoutRows[0].resolved_split_id, exercises });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// PUT update existing completed workout inside transaction
router.put('/:id', authenticate, async (req, res) => {
  try {
    const existing = await query('SELECT id FROM workouts WHERE id = $1 AND user_id = $2', [req.params.id, req.userId]);
    if (!existing.length) return res.status(404).json({ message: 'Latihan tidak ditemukan' });

    const resolved = await validateAndResolveWorkout(req.userId, req.body, { allowEmpty: false });
    if (resolved.status) return res.status(resolved.status).json({ message: resolved.message });

    const client = await getClient();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE workouts
         SET split_id = $1, session_id = $2, split_name_snapshot = $3, session_name_snapshot = $4, date = $5,
             status = 'completed', updated_at = CURRENT_TIMESTAMP
         WHERE id = $6 AND user_id = $7`,
        [resolved.split.id, resolved.session.id, resolved.split.name, resolved.session.name, resolved.date, req.params.id, req.userId]
      );

      await client.query('DELETE FROM workout_exercises WHERE workout_id = $1', [req.params.id]);

      for (let i = 0; i < resolved.exercises.length; i++) {
        const ex = resolved.exercises[i];
        const weId = generateId();
        await client.query(
          `INSERT INTO workout_exercises (id, workout_id, exercise_id, exercise_name_snapshot, exercise_order)
           VALUES ($1, $2, $3, $4, $5)`,
          [weId, req.params.id, ex.exercise_id, ex.exercise_name, i]
        );
        for (const set of ex.sets) {
          await client.query(
            'INSERT INTO workout_sets (id, workout_exercise_id, set_number, weight, reps, is_completed) VALUES ($1, $2, $3, $4, $5, TRUE)',
            [generateId(), weId, set.set_number, set.weight, set.reps]
          );
        }
      }
      await client.query('COMMIT');
      res.json({ id: req.params.id, message: 'Latihan berhasil diperbarui' });
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch (_) {}
      throw err;
    } finally {
      client.release();
    }
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// DELETE workout
router.delete('/:id', authenticate, async (req, res) => {
  try {
    await query('DELETE FROM workouts WHERE id = $1 AND user_id = $2', [req.params.id, req.userId]);
    res.json({ message: 'Workout deleted' });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
