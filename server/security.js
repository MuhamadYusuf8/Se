// Password hashing (scrypt) and session tokens, using only Node's built-in crypto.
const crypto = require('crypto');

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  const [alg, saltHex, hashHex] = String(stored || '').split('$');
  if (alg !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(expected, actual);
}

// Used when the email does not exist, so a failed login takes the same time either way.
const DUMMY_HASH = hashPassword(crypto.randomBytes(8).toString('hex'));

const newToken = () => crypto.randomBytes(32).toString('hex');
// Only the SHA-256 of a session token is stored, so a leaked database cannot be used to log in.
const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

module.exports = { hashPassword, verifyPassword, DUMMY_HASH, newToken, hashToken };
