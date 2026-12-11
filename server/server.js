// Entry point: serves the API under /api and the web pages from /public.
const express = require('express');
const multer = require('multer');
const config = require('./config');
const { db } = require('./db'); // creates tables and demo data on first run
const { loadUser } = require('./auth');

const app = express();
app.disable('x-powered-by');
if (config.TRUST_PROXY) app.set('trust proxy', config.TRUST_PROXY);

// Basic security headers
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
  });
  next();
});

app.use(express.json({ limit: '100kb' }));
app.use(loadUser);

const api = express.Router();
api.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
// Used by Railway to check the app is up (also checks the database answers)
api.get('/health', (req, res) => {
  db.prepare('SELECT 1').get();
  res.json({ ok: true });
});
api.use('/auth', require('./routes/auth'));
api.use('/student', require('./routes/student'));
api.use('/admin', require('./routes/admin'));
api.use('/admin', require('./routes/academic'));
api.use('/documents', require('./routes/documents'));
api.use((req, res) => res.status(404).json({ error: 'API endpoint not found.' }));
app.use('/api', api);

app.use(express.static(config.PUBLIC_DIR, { extensions: ['html'] }));

// Turns every error into a JSON { error } answer
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    const msg = err.code === 'LIMIT_FILE_SIZE' ? 'File is too large (max 5 MB).' : `Upload failed: ${err.message}`;
    return res.status(400).json({ error: msg });
  }
  if (/UNIQUE constraint failed/.test(err.message || '')) {
    return res.status(409).json({ error: 'This value is already used by another record.' });
  }
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(err);
  const message = status < 500 && err.expose ? err.message : 'Something went wrong on the server.';
  res.status(status).json({ error: status === 400 && err.type === 'entity.parse.failed' ? 'Invalid JSON.' : message });
});

if (require.main === module) {
  const server = app.listen(config.PORT, () => {
    console.log(`PU Admission running at http://localhost:${config.PORT}`);
    console.log(`Database: ${config.DB_FILE}`);
    console.log(`Uploads:  ${config.UPLOAD_DIR}`);
    if (config.ON_RAILWAY && !config.STORAGE_DIR) {
      console.warn('WARNING: no Railway volume attached. Data and uploads will be LOST on every redeploy.');
    }
    if (config.ADMIN_PASSWORD === 'admin123') {
      console.log('Note: default admin password in use. Set ADMIN_PASSWORD before the first run for real use.');
    }
  });

  // Railway stops the old container with SIGTERM on each deploy: finish requests and close the database cleanly.
  const shutdown = () => {
    server.close(() => {
      db.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 8000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

module.exports = app;
