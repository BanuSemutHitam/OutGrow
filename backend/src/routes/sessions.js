const express = require('express');
const { query } = require('../config/db');
const { authenticate } = require('../middleware/auth');
const { normalizeName } = require('../utils/seedGlobalDefaults');

const router = express.Router();

// GET all accessible sessions (Global Default + User Custom)
router.get('/', authenticate, async (req, res) => {
  try {
    const rows = await query(
      `SELECT s.id, s.split_id, s.user_id, s.name, (s.user_id IS NULL) AS is_default, sp.name AS split_name
       FROM sessions s
       JOIN splits sp ON s.split_id = sp.id
       WHERE (s.user_id IS NULL OR s.user_id = $1)
         AND s.is_archived = FALSE
         AND sp.is_archived = FALSE
       ORDER BY sp.name ASC, (s.user_id IS NULL) DESC, s.name ASC`,
      [req.userId]
    );
    res.json(rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// PUT custom session
router.put('/:id', authenticate, async (req, res) => {
  const { name } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ message: 'Nama session wajib diisi' });
  try {
    const target = await query('SELECT id, split_id, user_id FROM sessions WHERE id = $1 AND is_archived = FALSE', [req.params.id]);
    if (!target.length) return res.status(404).json({ message: 'Session tidak ditemukan' });
    if (target[0].user_id === null) return res.status(403).json({ message: 'Session default tidak dapat diubah' });
    if (target[0].user_id !== req.userId) return res.status(404).json({ message: 'Session tidak ditemukan' });

    const normalized = normalizeName(name);
    const duplicate = await query(
      `SELECT id FROM sessions
       WHERE id <> $1 AND split_id = $2 AND (user_id IS NULL OR user_id = $3) AND is_archived = FALSE AND LOWER(TRIM(name)) = $4`,
      [req.params.id, target[0].split_id, req.userId, normalized]
    );
    if (duplicate.length > 0) {
      return res.status(400).json({ message: 'Session dengan nama tersebut sudah ada di split ini' });
    }

    await query('UPDATE sessions SET name = $1 WHERE id = $2 AND user_id = $3', [name.trim(), req.params.id, req.userId]);
    const rows = await query(
      'SELECT id, split_id, user_id, name, (user_id IS NULL) AS is_default, created_at FROM sessions WHERE id = $1',
      [req.params.id]
    );
    res.json(rows[0]);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// DELETE custom session (soft-delete if used in workout history)
router.delete('/:id', authenticate, async (req, res) => {
  try {
    const target = await query('SELECT id, user_id FROM sessions WHERE id = $1 AND is_archived = FALSE', [req.params.id]);
    if (!target.length) return res.status(404).json({ message: 'Session tidak ditemukan' });
    if (target[0].user_id === null) return res.status(403).json({ message: 'Session default tidak dapat dihapus' });
    if (target[0].user_id !== req.userId) return res.status(404).json({ message: 'Session tidak ditemukan' });

    const usedInWorkouts = await query('SELECT id FROM workouts WHERE session_id = $1 LIMIT 1', [req.params.id]);
    if (usedInWorkouts.length > 0) {
      await query('UPDATE sessions SET is_archived = TRUE WHERE id = $1 AND user_id = $2', [req.params.id, req.userId]);
      return res.json({ message: 'Session diarsipkan untuk menjaga integritas riwayat latihan', archived: true });
    }

    await query('DELETE FROM sessions WHERE id = $1 AND user_id = $2', [req.params.id, req.userId]);
    res.json({ message: 'Session dihapus', archived: false });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
