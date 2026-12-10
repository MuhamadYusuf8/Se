// Central configuration. Every value can be overridden with an environment variable.
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');

module.exports = {
  PORT: Number(process.env.PORT) || 3000,
  DATA_DIR,
  DB_FILE: process.env.DB_FILE || path.join(DATA_DIR, 'pu.db'),
  UPLOAD_DIR: process.env.UPLOAD_DIR || path.join(ROOT, 'uploads'),
  PUBLIC_DIR: path.join(ROOT, 'public'),

  SESSION_DAYS: 7,
  COOKIE_SECURE: process.env.NODE_ENV === 'production',

  BATCH: '2026',
  DEFAULT_FEE: 5000000,
  ADMIN_EMAIL: (process.env.ADMIN_EMAIL || 'admin@pu.ac.id').toLowerCase(),
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || 'admin123',

  MAX_UPLOAD_BYTES: 5 * 1024 * 1024,
  DOC_TYPES: [
    { type: 'id_card', label: 'ID Card / Passport' },
    { type: 'hs_certificate', label: 'High School Certificate' },
    { type: 'report_card', label: 'Latest Report Card' },
    { type: 'photo', label: 'Passport Photo' },
  ],
  PAY_METHODS: ['Bank Transfer', 'Virtual Account', 'Credit Card'],
};
