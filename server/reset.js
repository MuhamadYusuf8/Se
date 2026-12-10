// npm run reset-db : deletes the database file and all uploaded files, so the next start begins fresh.
const fs = require('fs');
const path = require('path');
const config = require('./config');

for (const suffix of ['', '-wal', '-shm']) fs.rmSync(config.DB_FILE + suffix, { force: true });
if (fs.existsSync(config.UPLOAD_DIR)) {
  for (const f of fs.readdirSync(config.UPLOAD_DIR)) fs.rmSync(path.join(config.UPLOAD_DIR, f), { force: true });
}
console.log('Database and uploads cleared. Run "npm start" to create fresh demo data.');
