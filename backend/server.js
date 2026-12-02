const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const express = require('express');
const cors = require('cors');
const { initDb } = require('./src/config/db');
const { seedGlobalDefaults } = require('./src/utils/seedGlobalDefaults');

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors({
  origin: process.env.FRONTEND_URL || true,
  credentials: true
}));
app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'outgrow-backend', port: PORT });
});

app.use('/api/auth', require('./src/routes/auth'));
app.use('/api/users', require('./src/routes/users'));
app.use('/api/splits', require('./src/routes/splits'));
app.use('/api/sessions', require('./src/routes/sessions'));
app.use('/api/exercises', require('./src/routes/exercises'));
app.use('/api/workouts', require('./src/routes/workouts'));
app.use('/api', require('./src/routes/progress'));

const start = async () => {
  await initDb();
  await seedGlobalDefaults();
  app.listen(PORT, () => console.log(`Backend API running on http://localhost:${PORT}`));
};

start();
