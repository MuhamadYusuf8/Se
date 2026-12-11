// Cookie-based sessions and role checks.
const { db } = require('./db');
const config = require('./config');
const { HttpError } = require('./http');
const { newToken, hashToken } = require('./security');

const COOKIE = 'sid';
const SESSION_MS = config.SESSION_DAYS * 24 * 60 * 60 * 1000;

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) {
      try {
        out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        // ignore a malformed cookie
      }
    }
  }
  return out;
}

// Puts the logged-in user (or nothing) on req.user for every request.
function loadUser(req, res, next) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (token) {
    const key = hashToken(token);
    const row = db
      .prepare(
        `SELECT u.id, u.email, u.name, u.role, s.expires_at
           FROM sessions s JOIN students u ON u.id = s.user_id
          WHERE s.token = ?`
      )
      .get(key);
    if (row && row.expires_at > Date.now()) {
      req.user = { id: row.id, email: row.email, name: row.name, role: row.role };
    } else if (row) {
      db.prepare('DELETE FROM sessions WHERE token = ?').run(key);
    }
  }
  next();
}

function requireLogin(req, res, next) {
  if (!req.user) return next(new HttpError(401, 'Please login first.'));
  next();
}

function requireRole(role) {
  return (req, res, next) => {
    if (!req.user) return next(new HttpError(401, 'Please login first.'));
    if (req.user.role !== role) return next(new HttpError(403, 'You do not have access to this page.'));
    next();
  };
}

function startSession(res, userId) {
  const token = newToken();
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)')
    .run(hashToken(token), userId, Date.now() + SESSION_MS);
  res.cookie(COOKIE, token, {
    httpOnly: true, // JavaScript in the page cannot read it
    sameSite: 'lax', // not sent on cross-site POSTs (CSRF protection)
    secure: config.COOKIE_SECURE,
    maxAge: SESSION_MS,
    path: '/',
  });
}

function endSession(req, res) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(hashToken(token));
  res.clearCookie(COOKIE, { path: '/' });
}

// Simple in-memory limit on failed logins: 10 failures per email+IP per 15 minutes.
const failures = new Map();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 10;

function loginBlocked(key) {
  const f = failures.get(key);
  if (!f) return false;
  if (f.until < Date.now()) {
    failures.delete(key);
    return false;
  }
  return f.count >= MAX_FAILURES;
}

function recordFailure(key) {
  const f = failures.get(key);
  if (!f || f.until < Date.now()) failures.set(key, { count: 1, until: Date.now() + WINDOW_MS });
  else f.count++;
}

const clearFailures = (key) => failures.delete(key);

module.exports = {
  loadUser, requireLogin, requireRole, startSession, endSession,
  loginBlocked, recordFailure, clearFailures,
};
