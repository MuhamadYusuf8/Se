// Small helpers for returning clean HTTP errors and validating input.

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
    this.expose = true;
  }
}

function fail(status, message) {
  throw new HttpError(status, message);
}

// Returns a trimmed string (empty string if missing) and rejects text that is too long.
function str(value, max, field = 'Text') {
  const s = typeof value === 'string' ? value.trim() : '';
  if (s.length > max) fail(400, `${field} is too long (max ${max} characters).`);
  return s;
}

// Parses a positive integer route/body id or answers 404.
function id(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) fail(404, 'Not found.');
  return n;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

module.exports = { HttpError, fail, str, id, EMAIL_RE };
