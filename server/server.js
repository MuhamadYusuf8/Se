// Entry point: serves the API under /api and the web pages from /public.
const express = require('express');
const multer = require('multer');
const config = require('./config');
require('./db'); // creates tables and demo data on first run
const { loadUser } = require('./auth');

const app = express();
app.disable('x-powered-by');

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
api.use('/auth', require('./routes/auth'));
api.use('/student', require('./routes/student'));
api.use('/admin', require('./routes/admin'));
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
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(err);
  const message = status < 500 && err.expose ? err.message : 'Something went wrong on the server.';
  res.status(status).json({ error: status === 400 && err.type === 'entity.parse.failed' ? 'Invalid JSON.' : message });
});

if (require.main === module) {
  app.listen(config.PORT, () => {
    console.log(`PU Admission running at http://localhost:${config.PORT}`);
    if (config.ADMIN_PASSWORD === 'admin123') {
      console.log('Note: default admin password in use. Set ADMIN_PASSWORD before the first run for real use.');
    }
  });
}

module.exports = app;
