const express = require('express');
const { query, generateId } = require('../config/db');
const { authenticate } = require('../middleware/auth');
const { normalizeName } = require('../utils/seedGlobalDefaults');

const router = express.Router();

// GET all accessible exercises (Global Default + User Custom)
router.get('/', authenticate, async (req, res) => {
  try {
    const rows = await query(
      `SELECT id, user_id, name, muscle_group, (user_id IS NULL) AS is_default, created_at
       FROM exercises
       WHERE (user_id IS NULL OR user_id = $1) AND is_archived = FALSE
       ORDER BY (user_id IS NULL) DESC, name ASC`,
      [req.userId]
    );
    res.json(rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// GET last completed performance sets for an exercise (for "Prev" column in Active Workout)
router.get('/:id/last-performance', authenticate, async (req, res) => {
  try {
    const lastWorkout = await query(
      `SELECT w.id, w.date
       FROM workouts w
       JOIN workout_exercises we ON we.workout_id = w.id
       WHERE w.user_id = $1 AND w.status = 'completed' AND we.exercise_id = $2
       ORDER BY w.date DESC, w.created_at DESC
       LIMIT 1`,
      [req.userId, req.params.id]
    );
    if (!lastWorkout.length) return res.json({ date: null, sets: [] });

    const sets = await query(
      `SELECT ws.set_number, ws.weight, ws.reps
       FROM workout_sets ws
       JOIN workout_exercises we ON ws.workout_exercise_id = we.id
       WHERE we.workout_id = $1 AND we.exercise_id = $2 AND ws.is_completed = TRUE
       ORDER BY ws.set_number ASC`,
      [lastWorkout[0].id, req.params.id]
    );
    res.json({ date: lastWorkout[0].date, sets });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST create custom exercise
router.post('/', authenticate, async (req, res) => {
  const { name, muscle_group } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ message: 'Nama latihan wajib diisi' });
  try {
    const normalized = normalizeName(name);
    const existing = await query(
      `SELECT id FROM exercises
       WHERE (user_id IS NULL OR user_id = $1) AND is_archived = FALSE AND LOWER(TRIM(name)) = $2`,
      [req.userId, normalized]
    );
    if (existing.length > 0) {
      return res.status(400).json({ message: 'Latihan dengan nama tersebut sudah ada' });
    }

    const id = generateId();
    const muscleGroup = (muscle_group || 'Lainnya').trim() || 'Lainnya';
    await query(
      'INSERT INTO exercises (id, user_id, name, muscle_group, is_archived) VALUES ($1, $2, $3, $4, FALSE)',
      [id, req.userId, name.trim(), muscleGroup]
    );
    const rows = await query(
      'SELECT id, user_id, name, muscle_group, (user_id IS NULL) AS is_default, created_at FROM exercises WHERE id = $1',
      [id]
    );
    res.status(201).json(rows[0]);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// PUT custom exercise
router.put('/:id', authenticate, async (req, res) => {
  const { name, muscle_group } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ message: 'Nama latihan wajib diisi' });
  try {
    const target = await query('SELECT id, user_id, muscle_group FROM exercises WHERE id = $1 AND is_archived = FALSE', [req.params.id]);
    if (!target.length) return res.status(404).json({ message: 'Latihan tidak ditemukan' });
    if (target[0].user_id === null) return res.status(403).json({ message: 'Latihan default tidak dapat diubah' });
    if (target[0].user_id !== req.userId) return res.status(404).json({ message: 'Latihan tidak ditemukan' });

    const normalized = normalizeName(name);
    const duplicate = await query(
      `SELECT id FROM exercises
       WHERE id <> $1 AND (user_id IS NULL OR user_id = $2) AND is_archived = FALSE AND LOWER(TRIM(name)) = $3`,
      [req.params.id, req.userId, normalized]
    );
    if (duplicate.length > 0) {
      return res.status(400).json({ message: 'Latihan dengan nama tersebut sudah ada' });
    }

    const nextMuscle = (muscle_group || target[0].muscle_group || 'Lainnya').trim();
    await query(
      'UPDATE exercises SET name = $1, muscle_group = $2 WHERE id = $3 AND user_id = $4',
      [name.trim(), nextMuscle, req.params.id, req.userId]
    );
    const rows = await query(
      'SELECT id, user_id, name, muscle_group, (user_id IS NULL) AS is_default, created_at FROM exercises WHERE id = $1',
      [req.params.id]
    );
    res.json(rows[0]);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// DELETE custom exercise (soft-delete if referenced by workout history)
router.delete('/:id', authenticate, async (req, res) => {
  try {
    const target = await query('SELECT id, user_id FROM exercises WHERE id = $1 AND is_archived = FALSE', [req.params.id]);
    if (!target.length) return res.status(404).json({ message: 'Latihan tidak ditemukan' });
    if (target[0].user_id === null) return res.status(403).json({ message: 'Latihan default tidak dapat dihapus' });
    if (target[0].user_id !== req.userId) return res.status(404).json({ message: 'Latihan tidak ditemukan' });

    const usedInHistory = await query('SELECT id FROM workout_exercises WHERE exercise_id = $1 LIMIT 1', [req.params.id]);
    if (usedInHistory.length > 0) {
      await query('UPDATE exercises SET is_archived = TRUE WHERE id = $1 AND user_id = $2', [req.params.id, req.userId]);
      return res.json({ message: 'Latihan diarsipkan untuk menjaga integritas riwayat latihan', archived: true });
    }

    await query('DELETE FROM exercises WHERE id = $1 AND user_id = $2', [req.params.id, req.userId]);
    res.json({ message: 'Latihan dihapus', archived: false });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
