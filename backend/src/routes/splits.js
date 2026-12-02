const express = require('express');
const { query, generateId } = require('../config/db');
const { authenticate } = require('../middleware/auth');
const { normalizeName } = require('../utils/seedGlobalDefaults');

const router = express.Router();

// GET all accessible splits (Global Default + User Custom)
router.get('/', authenticate, async (req, res) => {
  try {
    const rows = await query(
      `SELECT id, user_id, name, description, (user_id IS NULL) AS is_default, created_at
       FROM splits
       WHERE (user_id IS NULL OR user_id = $1) AND is_archived = FALSE
       ORDER BY (user_id IS NULL) DESC, name ASC`,
      [req.userId]
    );
    res.json(rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST new custom split
router.post('/', authenticate, async (req, res) => {
  const { name, description } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ message: 'Nama split wajib diisi' });
  try {
    const normalized = normalizeName(name);
    const existing = await query(
      `SELECT id FROM splits
       WHERE (user_id IS NULL OR user_id = $1) AND is_archived = FALSE AND LOWER(TRIM(name)) = $2`,
      [req.userId, normalized]
    );
    if (existing.length > 0) {
      return res.status(400).json({ message: 'Split dengan nama tersebut sudah ada' });
    }

    const id = generateId();
    await query(
      'INSERT INTO splits (id, user_id, name, description, is_archived) VALUES ($1, $2, $3, $4, FALSE)',
      [id, req.userId, name.trim(), (description || '').trim()]
    );
    const rows = await query(
      'SELECT id, user_id, name, description, (user_id IS NULL) AS is_default, created_at FROM splits WHERE id = $1',
      [id]
    );
    res.status(201).json(rows[0]);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// PUT custom split
router.put('/:id', authenticate, async (req, res) => {
  const { name, description } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ message: 'Nama split wajib diisi' });
  try {
    const target = await query('SELECT id, user_id FROM splits WHERE id = $1 AND is_archived = FALSE', [req.params.id]);
    if (!target.length) return res.status(404).json({ message: 'Split tidak ditemukan' });
    if (target[0].user_id === null) return res.status(403).json({ message: 'Split default tidak dapat diubah' });
    if (target[0].user_id !== req.userId) return res.status(404).json({ message: 'Split tidak ditemukan' });

    const normalized = normalizeName(name);
    const duplicate = await query(
      `SELECT id FROM splits
       WHERE id <> $1 AND (user_id IS NULL OR user_id = $2) AND is_archived = FALSE AND LOWER(TRIM(name)) = $3`,
      [req.params.id, req.userId, normalized]
    );
    if (duplicate.length > 0) {
      return res.status(400).json({ message: 'Split dengan nama tersebut sudah ada' });
    }

    await query(
      'UPDATE splits SET name = $1, description = $2 WHERE id = $3 AND user_id = $4',
      [name.trim(), (description || '').trim(), req.params.id, req.userId]
    );
    const rows = await query(
      'SELECT id, user_id, name, description, (user_id IS NULL) AS is_default, created_at FROM splits WHERE id = $1',
      [req.params.id]
    );
    res.json(rows[0]);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// DELETE custom split (soft-delete if referenced by workout history)
router.delete('/:id', authenticate, async (req, res) => {
  try {
    const target = await query('SELECT id, user_id FROM splits WHERE id = $1 AND is_archived = FALSE', [req.params.id]);
    if (!target.length) return res.status(404).json({ message: 'Split tidak ditemukan' });
    if (target[0].user_id === null) return res.status(403).json({ message: 'Split default tidak dapat dihapus' });
    if (target[0].user_id !== req.userId) return res.status(404).json({ message: 'Split tidak ditemukan' });

    const usedInWorkouts = await query(
      `SELECT w.id FROM workouts w
       LEFT JOIN sessions s ON w.session_id = s.id
       WHERE w.split_id = $1 OR s.split_id = $1
       LIMIT 1`,
      [req.params.id]
    );

    if (usedInWorkouts.length > 0) {
      await query('UPDATE splits SET is_archived = TRUE WHERE id = $1 AND user_id = $2', [req.params.id, req.userId]);
      await query('UPDATE sessions SET is_archived = TRUE WHERE split_id = $1 AND user_id = $2', [req.params.id, req.userId]);
      return res.json({ message: 'Split diarsipkan untuk menjaga integritas riwayat latihan', archived: true });
    }

    await query('DELETE FROM splits WHERE id = $1 AND user_id = $2', [req.params.id, req.userId]);
    res.json({ message: 'Split dihapus', archived: false });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// GET sessions of an accessible split
router.get('/:splitId/sessions', authenticate, async (req, res) => {
  try {
    const splitRows = await query(
      'SELECT id FROM splits WHERE id = $1 AND (user_id IS NULL OR user_id = $2) AND is_archived = FALSE',
      [req.params.splitId, req.userId]
    );
    if (!splitRows.length) return res.status(404).json({ message: 'Split tidak ditemukan' });

    const rows = await query(
      `SELECT id, split_id, user_id, name, (user_id IS NULL) AS is_default, created_at
       FROM sessions
       WHERE split_id = $1 AND (user_id IS NULL OR user_id = $2) AND is_archived = FALSE
       ORDER BY (user_id IS NULL) DESC, name ASC`,
      [req.params.splitId, req.userId]
    );
    res.json(rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST custom session into a split (default or custom)
router.post('/:splitId/sessions', authenticate, async (req, res) => {
  const { name } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ message: 'Nama session wajib diisi' });
  try {
    const splitRows = await query(
      'SELECT id FROM splits WHERE id = $1 AND (user_id IS NULL OR user_id = $2) AND is_archived = FALSE',
      [req.params.splitId, req.userId]
    );
    if (!splitRows.length) return res.status(404).json({ message: 'Split tidak ditemukan' });

    const normalized = normalizeName(name);
    const existing = await query(
      `SELECT id FROM sessions
       WHERE split_id = $1 AND (user_id IS NULL OR user_id = $2) AND is_archived = FALSE AND LOWER(TRIM(name)) = $3`,
      [req.params.splitId, req.userId, normalized]
    );
    if (existing.length > 0) {
      return res.status(400).json({ message: 'Session dengan nama tersebut sudah ada di split ini' });
    }

    const id = generateId();
    await query(
      'INSERT INTO sessions (id, split_id, user_id, name, is_archived) VALUES ($1, $2, $3, $4, FALSE)',
      [id, req.params.splitId, req.userId, name.trim()]
    );
    const rows = await query(
      'SELECT id, split_id, user_id, name, (user_id IS NULL) AS is_default, created_at FROM sessions WHERE id = $1',
      [id]
    );
    res.status(201).json(rows[0]);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
