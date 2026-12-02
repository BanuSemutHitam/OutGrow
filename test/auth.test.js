const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');

const dbPath = path.resolve(__dirname, '../backend/src/config/db.js');
const authMiddlewarePath = path.resolve(__dirname, '../backend/src/middleware/auth.js');
const authRoutePath = path.resolve(__dirname, '../backend/src/routes/auth.js');

const users = [];
let nextId = 1;

const dbMock = {
  generateId: () => `user-${nextId++}`,
  query: async (sql, params) => {
    if (sql.startsWith('SELECT id FROM users WHERE LOWER(username)')) {
      return users.filter((user) => user.username.toLowerCase() === params[0]);
    }

    if (sql.startsWith('INSERT INTO users')) {
      const [id, username, passwordHash, name] = params;
      users.push({ id, username, password_hash: passwordHash, name });
      return [];
    }

    if (sql.startsWith('SELECT * FROM users WHERE LOWER(username)')) {
      return users.filter((user) => user.username.toLowerCase() === params[0]);
    }

    throw new Error(`Query test tidak didukung: ${sql}`);
  }
};

require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: dbMock };
require.cache[authMiddlewarePath] = {
  id: authMiddlewarePath,
  filename: authMiddlewarePath,
  loaded: true,
  exports: { authenticate: () => {}, signToken: (id) => `token-${id}` }
};
delete require.cache[authRoutePath];
const router = require(authRoutePath);

const handler = (route) => router.stack.find((layer) => layer.route?.path === route).route.stack[0].handle;
const register = handler('/register');
const login = handler('/login');

const response = () => {
  const result = { statusCode: 200, body: undefined };
  result.status = (statusCode) => {
    result.statusCode = statusCode;
    return result;
  };
  result.json = (body) => {
    result.body = body;
    return result;
  };
  return result;
};

test.beforeEach(() => {
  users.length = 0;
  nextId = 1;
});

test('register creates user with normalized username and hashed password', async () => {
  const res = response();

  await register({ body: { username: '  GymBro  ', password: 'rahasia123' } }, res);

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.user.username, 'gymbro');
  assert.equal(res.body.token, 'token-user-1');
  assert.equal(users.length, 1);
  assert.equal(users[0].username, 'gymbro');
  assert.notEqual(users[0].password_hash, 'rahasia123');
});

test('register rejects duplicate username without case sensitivity', async () => {
  await register({ body: { username: 'GymBro', password: 'rahasia123' } }, response());
  const res = response();

  await register({ body: { username: 'gymbro', password: 'lainnya123' } }, res);

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.message, 'Username sudah dipakai');
});

test('login accepts valid username and password', async () => {
  await register({ body: { username: 'GymBro', password: 'rahasia123' } }, response());
  const res = response();

  await login({ body: { username: 'GYMBRO', password: 'rahasia123' } }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.user.username, 'gymbro');
  assert.equal(res.body.token, 'token-user-1');
});

test('login rejects wrong password', async () => {
  await register({ body: { username: 'GymBro', password: 'rahasia123' } }, response());
  const res = response();

  await login({ body: { username: 'GymBro', password: 'salah-password' } }, res);

  assert.equal(res.statusCode, 401);
  assert.equal(res.body.message, 'Kata sandi salah');
});

test('register rejects username shorter than three characters', async () => {
  const res = response();

  await register({ body: { username: 'ab', password: 'rahasia123' } }, res);

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.message, 'Username minimal 3 karakter');
});

test('login rejects unknown username', async () => {
  const res = response();

  await login({ body: { username: 'tidakada', password: 'rahasia123' } }, res);

  assert.equal(res.statusCode, 404);
  assert.equal(res.body.message, 'Pengguna tidak ditemukan');
});

test('register and login require both fields', async () => {
  const registerRes = response();
  await register({ body: { username: 'gymbro' } }, registerRes);
  assert.equal(registerRes.statusCode, 400);

  const loginRes = response();
  await login({ body: { password: 'rahasia123' } }, loginRes);
  assert.equal(loginRes.statusCode, 400);
});
