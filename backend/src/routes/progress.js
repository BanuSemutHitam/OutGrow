const express = require('express');
const { query } = require('../config/db');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.get('/exercises/:id/progress', authenticate, async (req, res) => {
  try {
    const rows = await query(
      `SELECT w.date, ws.weight, ws.reps, ws.set_number
       FROM workout_sets ws
       JOIN workout_exercises we ON ws.workout_exercise_id = we.id
       JOIN workouts w ON we.workout_id = w.id
       WHERE we.exercise_id = $1 AND w.user_id = $2 AND w.status = 'completed' AND ws.is_completed = TRUE
       ORDER BY w.date ASC, ws.set_number ASC`,
      [req.params.id, req.userId]
    );

    const dailyMaxMap = new Map();
    let pr = 0;
    for (const row of rows) {
      const weight = Number(row.weight);
      if (weight > pr) pr = weight;
      const current = dailyMaxMap.get(row.date);
      if (current === undefined || weight > current) {
        dailyMaxMap.set(row.date, weight);
      }
    }

    const chartHistory = Array.from(dailyMaxMap.entries()).map(([date, maxWeight]) => ({
      date,
      maxWeight
    }));

    res.json({ history: rows, chartHistory, pr });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/prs', authenticate, async (req, res) => {
  try {
    const rows = await query(
      `SELECT we.exercise_id AS id,
              COALESCE(e.name, MAX(we.exercise_name_snapshot)) AS name,
              MAX(CAST(ws.weight AS NUMERIC(6,2))) AS pr
       FROM workout_sets ws
       JOIN workout_exercises we ON ws.workout_exercise_id = we.id
       JOIN workouts w ON we.workout_id = w.id
       LEFT JOIN exercises e ON we.exercise_id = e.id
       WHERE w.user_id = $1 AND w.status = 'completed' AND ws.is_completed = TRUE
       GROUP BY we.exercise_id, e.name
       ORDER BY name ASC`,
      [req.userId]
    );
    res.json(rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/stats', authenticate, async (req, res) => {
  try {
    const totalWorkouts = await query(
      "SELECT COUNT(*) AS count FROM workouts WHERE user_id = $1 AND status = 'completed'",
      [req.userId]
    );
    const totalExercises = await query(
      'SELECT COUNT(*) AS count FROM exercises WHERE (user_id IS NULL OR user_id = $1) AND is_archived = FALSE',
      [req.userId]
    );
    const totalSplits = await query(
      'SELECT COUNT(*) AS count FROM splits WHERE (user_id IS NULL OR user_id = $1) AND is_archived = FALSE',
      [req.userId]
    );
    const recentWorkouts = await query(
      `SELECT w.id, w.date,
              COALESCE(s.name, w.session_name_snapshot) AS session_name,
              COALESCE(sp.name, w.split_name_snapshot) AS split_name
       FROM workouts w
       LEFT JOIN sessions s ON w.session_id = s.id
       LEFT JOIN splits sp ON COALESCE(w.split_id, s.split_id) = sp.id
       WHERE w.user_id = $1 AND w.status = 'completed'
       ORDER BY w.date DESC, w.created_at DESC
       LIMIT 5`,
      [req.userId]
    );
    res.json({
      totalWorkouts: totalWorkouts[0]?.count || 0,
      totalExercises: totalExercises[0]?.count || 0,
      totalSplits: totalSplits[0]?.count || 0,
      recentWorkouts
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
