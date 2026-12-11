// Opens the SQLite database (Node's built-in node:sqlite), creates the tables and seeds demo data.
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const config = require('./config');
const { hashPassword } = require('./security');

fs.mkdirSync(path.dirname(config.DB_FILE), { recursive: true });

const db = new DatabaseSync(config.DB_FILE);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
// Migrations for databases created by older versions. Must run before schema.sql,
// otherwise CREATE TABLE IF NOT EXISTS would add new empty tables next to the old ones.
function migrate() {
  const hasTable = (name) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);

  // v2: table "users" renamed to "students". SQLite also updates the foreign keys in
  // sessions / applications / enrollments that point to it, so no data is lost.
  if (hasTable('users') && !hasTable('students')) {
    db.exec('PRAGMA legacy_alter_table = OFF;');
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec('ALTER TABLE users RENAME TO students');
      db.exec('COMMIT');
      console.log('Database migrated: table "users" renamed to "students".');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}
migrate();

db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));

// Runs fn inside a transaction: everything is saved, or nothing is.
function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// Number of applicants who chose a major (optionally not counting one user).
function majorSeatsUsed(majorId, exceptUserId = 0) {
  return db
    .prepare('SELECT COUNT(*) AS n FROM applications WHERE major_id = ? AND user_id <> ?')
    .get(majorId, exceptUserId).n;
}

// Number of seats taken in a class (pending + confirmed enrollments).
function classSeatsTaken(scheduleId) {
  return db
    .prepare("SELECT COUNT(*) AS n FROM enrollments WHERE schedule_id = ? AND status <> 'rejected'")
    .get(scheduleId).n;
}

function seed() {
  tx(() => {
    const hasAdmin = db.prepare("SELECT 1 FROM students WHERE role = 'admin'").get();
    if (!hasAdmin) {
      if (config.ADMIN_PASSWORD.length < 8 && config.PRODUCTION) {
        throw new Error(
          'Set the ADMIN_PASSWORD environment variable (at least 8 characters) before the first start in production. ' +
          'It is used to create the admin account.'
        );
      }
      db.prepare("INSERT INTO students (email, password_hash, role, name) VALUES (?, ?, 'admin', 'Admin')")
        .run(config.ADMIN_EMAIL, hashPassword(config.ADMIN_PASSWORD));
    }

    const hasMajors = db.prepare('SELECT 1 FROM majors').get();
    if (hasMajors) return;

    const addMajor = db.prepare('INSERT INTO majors (code, name, faculty, quota, fee) VALUES (?, ?, ?, ?, ?)');
    const m = {
      it: addMajor.run('M1', 'Information Technology', 'Computing', 60, 5500000).lastInsertRowid,
      bm: addMajor.run('M2', 'Business Management', 'Business', 80, 5000000).lastInsertRowid,
      me: addMajor.run('M3', 'Mechanical Engineering', 'Engineering', 50, 6000000).lastInsertRowid,
      vcd: addMajor.run('M4', 'Visual Communication Design', 'Humanities', 40, 5000000).lastInsertRowid,
    };

    const addLecturer = db.prepare('INSERT INTO lecturers (name, specialization) VALUES (?, ?)');
    const l1 = addLecturer.run('Lecturer One', 'Software Engineering').lastInsertRowid;
    const l2 = addLecturer.run('Lecturer Two', 'Management').lastInsertRowid;
    const l3 = addLecturer.run('Lecturer Three', 'Thermodynamics').lastInsertRowid;
    const l4 = addLecturer.run('Lecturer Four', 'Design').lastInsertRowid;

    const addClass = db.prepare(
      'INSERT INTO schedules (course, lecturer_id, major_id, day, time, room, quota) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    addClass.run('Introduction to Programming', l1, m.it, 'Mon', '08:00', 'A101', 30);
    addClass.run('Database Systems', l1, m.it, 'Tue', '10:00', 'A102', 2);
    addClass.run('Principles of Management', l2, m.bm, 'Wed', '13:00', 'B201', 40);
    addClass.run('Engineering Mechanics', l3, m.me, 'Thu', '09:00', 'C301', 30);
    addClass.run('Visual Fundamentals', l4, m.vcd, 'Fri', '11:00', 'D101', 25);
  });
}

seed();
db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());

module.exports = { db, tx, majorSeatsUsed, classSeatsTaken };
