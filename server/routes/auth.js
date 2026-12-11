// /api/auth - register, login, logout, current user
const express = require('express');
const { db, tx } = require('../db');
const config = require('../config');
const { fail, str, EMAIL_RE } = require('../http');
const { hashPassword, verifyPassword, DUMMY_HASH } = require('../security');
const { startSession, endSession, loginBlocked, recordFailure, clearFailures } = require('../auth');

const router = express.Router();

router.post('/register', (req, res) => {
  const body = req.body || {};
  const name = str(body.name, 100, 'Name');
  const email = str(body.email, 200, 'Email').toLowerCase();
  const password = typeof body.password === 'string' ? body.password : '';

  if (!name) fail(400, 'Please enter your full name.');
  if (!EMAIL_RE.test(email)) fail(400, 'Please enter a valid email address.');
  if (password.length < 6) fail(400, 'Password must be at least 6 characters.');
  if (password.length > 200) fail(400, 'Password is too long.');
  if (db.prepare('SELECT 1 FROM students WHERE email = ?').get(email)) {
    fail(409, 'Email already registered. Please login.');
  }

  const passwordHash = hashPassword(password);
  tx(() => {
    const user = db
      .prepare("INSERT INTO students (email, password_hash, role, name) VALUES (?, ?, 'student', ?)")
      .run(email, passwordHash, name);
    const app = db
      .prepare('INSERT INTO applications (user_id, batch) VALUES (?, ?)')
      .run(user.lastInsertRowid, config.BATCH);
    db.prepare("UPDATE applications SET code = printf('ADM-%s-%04d', batch, id) WHERE id = ?")
      .run(app.lastInsertRowid);
  });

  res.status(201).json({ ok: true });
});

router.post('/login', (req, res) => {
  const body = req.body || {};
  const email = str(body.email, 200, 'Email').toLowerCase();
  const password = typeof body.password === 'string' ? body.password : '';
  if (!email || !password) fail(400, 'Please fill in email and password.');

  const key = `${req.ip}|${email}`;
  if (loginBlocked(key)) fail(429, 'Too many failed attempts. Please try again in 15 minutes.');

  const user = db.prepare('SELECT id, email, name, role, password_hash FROM students WHERE email = ?').get(email);
  const ok = verifyPassword(password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !ok) {
    recordFailure(key);
    fail(401, 'Wrong email or password. Please try again.');
  }

  clearFailures(key);
  startSession(res, user.id);
  res.json({ user: { id: user.id, email: user.email, name: user.name, role: user.role } });
});

router.post('/logout', (req, res) => {
  endSession(req, res);
  res.json({ ok: true });
});

// Returns { user: null } instead of 401, so the login page can check quietly.
router.get('/me', (req, res) => {
  res.json({ user: req.user || null });
});

module.exports = router;
