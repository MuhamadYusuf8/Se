// Central configuration. Every value can be overridden with an environment variable.
const path = require('path');

const ROOT = path.join(__dirname, '..');

// On Railway, attaching a volume sets RAILWAY_VOLUME_MOUNT_PATH; the database and uploads then live there
// and survive redeploys. STORAGE_DIR does the same on any other host.
const STORAGE_DIR = process.env.STORAGE_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || '';
const ON_RAILWAY = !!(process.env.RAILWAY_ENVIRONMENT_NAME || process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_PROJECT_ID);
const PRODUCTION = process.env.NODE_ENV === 'production' || ON_RAILWAY;

const DATA_DIR = process.env.DATA_DIR || (STORAGE_DIR ? STORAGE_DIR : path.join(ROOT, 'data'));

module.exports = {
  PORT: Number(process.env.PORT) || 3000,
  PRODUCTION,
  ON_RAILWAY,
  STORAGE_DIR,
  DATA_DIR,
  DB_FILE: process.env.DB_FILE || path.join(DATA_DIR, 'pu.db'),
  UPLOAD_DIR: process.env.UPLOAD_DIR || (STORAGE_DIR ? path.join(STORAGE_DIR, 'uploads') : path.join(ROOT, 'uploads')),
  PUBLIC_DIR: path.join(ROOT, 'public'),

  // Behind a hosting proxy (Railway, Render, ...) the real visitor IP comes from X-Forwarded-For.
  TRUST_PROXY: process.env.TRUST_PROXY ? Number(process.env.TRUST_PROXY) : ON_RAILWAY ? 1 : 0,

  SESSION_DAYS: 7,
  // HTTPS-only cookies in production (Railway serves the app over HTTPS)
  COOKIE_SECURE: PRODUCTION && process.env.COOKIE_SECURE !== 'false',

  BATCH: '2026',
  DEFAULT_FEE: 5000000,
  ADMIN_EMAIL: (process.env.ADMIN_EMAIL || 'admin@pu.ac.id').toLowerCase(),
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || (PRODUCTION ? '' : 'admin123'),

  MAX_UPLOAD_BYTES: 5 * 1024 * 1024,
  MAX_CREDITS: Number(process.env.MAX_CREDITS) || 24, // max SKS a student may take
  DOC_TYPES: [
    { type: 'id_card', label: 'ID Card / Passport' },
    { type: 'hs_certificate', label: 'High School Certificate' },
    { type: 'report_card', label: 'Latest Report Card' },
    { type: 'photo', label: 'Passport Photo' },
  ],
  PAY_METHODS: ['Bank Transfer', 'Virtual Account', 'Credit Card'],
};
