const { query, generateId } = require('../config/db');

const GLOBAL_SPLITS = [
  {
    name: 'Push Pull Legs',
    description: 'Pembagian latihan berdasarkan pola gerak dorong, tarik, dan kaki.',
    sessions: ['Push', 'Pull', 'Legs']
  },
  {
    name: 'Arnold Split',
    description: 'Pembagian latihan klasik: Dada & Punggung, Bahu & Lengan, serta Kaki.',
    sessions: ['Chest & Back', 'Shoulders & Arms', 'Legs']
  },
  {
    name: 'Upper Lower',
    description: 'Pembagian latihan tubuh bagian atas dan tubuh bagian bawah.',
    sessions: ['Upper Body', 'Lower Body']
  },
  {
    name: 'Full Body',
    description: 'Latihan seluruh tubuh dalam satu sesi.',
    sessions: ['Full Body']
  }
];

const GLOBAL_EXERCISES = [
  { name: 'Bench Press', muscle_group: 'Dada' },
  { name: 'Incline Dumbbell Press', muscle_group: 'Dada' },
  { name: 'Chest Fly', muscle_group: 'Dada' },
  { name: 'Push Up', muscle_group: 'Dada' },
  { name: 'Pull Up', muscle_group: 'Punggung' },
  { name: 'Lat Pulldown', muscle_group: 'Punggung' },
  { name: 'Barbell Row', muscle_group: 'Punggung' },
  { name: 'Seated Cable Row', muscle_group: 'Punggung' },
  { name: 'Overhead Press', muscle_group: 'Bahu' },
  { name: 'Lateral Raise', muscle_group: 'Bahu' },
  { name: 'Face Pull', muscle_group: 'Bahu' },
  { name: 'Bicep Curl', muscle_group: 'Lengan' },
  { name: 'Hammer Curl', muscle_group: 'Lengan' },
  { name: 'Tricep Pushdown', muscle_group: 'Lengan' },
  { name: 'Overhead Tricep Extension', muscle_group: 'Lengan' },
  { name: 'Squat', muscle_group: 'Kaki' },
  { name: 'Leg Press', muscle_group: 'Kaki' },
  { name: 'Romanian Deadlift', muscle_group: 'Kaki' },
  { name: 'Deadlift', muscle_group: 'Punggung' },
  { name: 'Leg Extension', muscle_group: 'Kaki' },
  { name: 'Leg Curl', muscle_group: 'Kaki' },
  { name: 'Calf Raise', muscle_group: 'Kaki' },
  { name: 'Plank', muscle_group: 'Core' }
];

const normalizeName = (name) => name.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Seeds global default splits, sessions, and exercises (user_id IS NULL) idempotently.
 */
const seedGlobalDefaults = async () => {
  const existingSplits = await query('SELECT id, name FROM splits WHERE user_id IS NULL');
  const splitMap = new Map(existingSplits.map((s) => [normalizeName(s.name), s.id]));

  for (const tpl of GLOBAL_SPLITS) {
    let splitId = splitMap.get(normalizeName(tpl.name));
    if (!splitId) {
      splitId = generateId();
      await query(
        'INSERT INTO splits (id, user_id, name, description, is_archived) VALUES ($1, NULL, $2, $3, FALSE)',
        [splitId, tpl.name, tpl.description]
      );
      splitMap.set(normalizeName(tpl.name), splitId);
    }

    const existingSessions = await query(
      'SELECT name FROM sessions WHERE split_id = $1 AND user_id IS NULL',
      [splitId]
    );
    const sessionNames = new Set(existingSessions.map((s) => normalizeName(s.name)));

    for (const sessionName of tpl.sessions) {
      if (!sessionNames.has(normalizeName(sessionName))) {
        await query(
          'INSERT INTO sessions (id, split_id, user_id, name, is_archived) VALUES ($1, $2, NULL, $3, FALSE)',
          [generateId(), splitId, sessionName]
        );
      }
    }
  }

  const existingExercises = await query('SELECT id, name, muscle_group FROM exercises WHERE user_id IS NULL');
  const exerciseMap = new Map(existingExercises.map((e) => [normalizeName(e.name), e]));

  for (const ex of GLOBAL_EXERCISES) {
    const existing = exerciseMap.get(normalizeName(ex.name));
    if (!existing) {
      await query(
        'INSERT INTO exercises (id, user_id, name, muscle_group, is_archived) VALUES ($1, NULL, $2, $3, FALSE)',
        [generateId(), ex.name, ex.muscle_group]
      );
    } else if (!existing.muscle_group || existing.muscle_group === 'Lainnya') {
      await query(
        'UPDATE exercises SET muscle_group = $1 WHERE id = $2',
        [ex.muscle_group, existing.id]
      );
    }
  }
};

module.exports = {
  GLOBAL_SPLITS,
  GLOBAL_EXERCISES,
  normalizeName,
  seedGlobalDefaults
};
