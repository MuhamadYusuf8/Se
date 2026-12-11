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
  const columns = (table) => db.prepare(`PRAGMA table_info("${table}")`).all().map((c) => c.name);
  const done = [];

  db.exec('PRAGMA legacy_alter_table = OFF;');
  db.exec('BEGIN IMMEDIATE');
  try {
    // v2: table "users" renamed to "students". SQLite also updates the foreign keys in
    // sessions / admissions / enrollments that point to it, so no data is lost.
    if (hasTable('users') && !hasTable('students')) {
      db.exec('ALTER TABLE users RENAME TO students');
      done.push('table "users" renamed to "students"');
    }

    // v3: lecturer details (code, email, phone, home major)
    if (hasTable('lecturers')) {
      const c = columns('lecturers');
      if (!c.includes('code')) {
        db.exec('ALTER TABLE lecturers ADD COLUMN code TEXT');
        db.exec("UPDATE lecturers SET code = printf('L%03d', id)");
      }
      if (!c.includes('email')) db.exec("ALTER TABLE lecturers ADD COLUMN email TEXT NOT NULL DEFAULT ''");
      if (!c.includes('phone')) db.exec("ALTER TABLE lecturers ADD COLUMN phone TEXT NOT NULL DEFAULT ''");
      if (!c.includes('major_id')) db.exec('ALTER TABLE lecturers ADD COLUMN major_id INTEGER REFERENCES majors(id) ON DELETE SET NULL');
      if (c.length !== columns('lecturers').length) done.push('lecturers: added code, email, phone, major_id');
    }

    // v3: schedule details (course code, credits/SKS, start + end time)
    if (hasTable('schedules')) {
      const c = columns('schedules');
      if (c.includes('time') && !c.includes('start_time')) db.exec('ALTER TABLE schedules RENAME COLUMN time TO start_time');
      if (!c.includes('credits')) db.exec('ALTER TABLE schedules ADD COLUMN credits INTEGER NOT NULL DEFAULT 3');
      if (!c.includes('course_code')) {
        db.exec("ALTER TABLE schedules ADD COLUMN course_code TEXT NOT NULL DEFAULT ''");
        db.exec("UPDATE schedules SET course_code = printf('C%03d', id)");
      }
      if (!c.includes('end_time')) {
        db.exec("ALTER TABLE schedules ADD COLUMN end_time TEXT NOT NULL DEFAULT ''");
        // 50 minutes per credit, as usual for SKS
        db.exec("UPDATE schedules SET end_time = strftime('%H:%M', start_time, '+' || (credits * 50) || ' minutes')");
      }
      if (c.join() !== columns('schedules').join()) done.push('schedules: added course_code, credits, end_time (time -> start_time)');
    }
    // v4: table "applications" renamed to "admissions"; the "documents" table merged into it
    // (four sets of columns, one per document type); payments.application_id -> admission_id.
    if (hasTable('applications') && !hasTable('admissions')) {
      db.exec('ALTER TABLE applications RENAME TO admissions');
      db.exec('DROP INDEX IF EXISTS ix_applications_major');
      db.exec('DROP INDEX IF EXISTS ix_applications_status');
      done.push('table "applications" renamed to "admissions"');
    }
    if (hasTable('admissions')) {
      const c = columns('admissions');
      for (const { type } of config.DOC_TYPES) {
        if (!c.includes(`${type}_file`)) {
          db.exec(`ALTER TABLE admissions ADD COLUMN ${type}_file TEXT`);
          db.exec(`ALTER TABLE admissions ADD COLUMN ${type}_name TEXT`);
          db.exec(`ALTER TABLE admissions ADD COLUMN ${type}_size INTEGER`);
          db.exec(`ALTER TABLE admissions ADD COLUMN ${type}_uploaded_at TEXT`);
        }
      }
    }
    if (hasTable('documents')) {
      const n = db.prepare('SELECT COUNT(*) AS n FROM documents').get().n;
      for (const { type } of config.DOC_TYPES) {
        db.prepare(
          `UPDATE admissions SET
             ${type}_file = d.stored_name, ${type}_name = d.original_name,
             ${type}_size = d.size, ${type}_uploaded_at = d.uploaded_at
           FROM documents d
           WHERE d.application_id = admissions.id AND d.doc_type = ?`
        ).run(type);
      }
      const moved = config.DOC_TYPES.reduce(
        (sum, { type }) => sum + db.prepare(`SELECT COUNT(*) AS n FROM admissions WHERE ${type}_file IS NOT NULL`).get().n, 0);
      if (moved !== n) throw new Error(`Document migration check failed: ${n} documents, ${moved} copied. Nothing was changed.`);
      db.exec('DROP TABLE documents');
      done.push(`${n} document(s) moved into "admissions", table "documents" removed`);
    }
    if (hasTable('payments') && columns('payments').includes('application_id')) {
      db.exec('ALTER TABLE payments RENAME COLUMN application_id TO admission_id');
      done.push('payments.application_id renamed to admission_id');
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  done.forEach((d) => console.log(`Database migrated: ${d}.`));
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
    .prepare('SELECT COUNT(*) AS n FROM admissions WHERE major_id = ? AND user_id <> ?')
    .get(majorId, exceptUserId).n;
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// The four documents stored in an admissions row, as a list for the API.
function admissionDocs(row) {
  return config.DOC_TYPES.map((t) => ({
    ...t,
    file: row[`${t.type}_file`]
      ? {
          name: row[`${t.type}_name`],
          size: row[`${t.type}_size`],
          uploaded_at: row[`${t.type}_uploaded_at`],
          url: `/api/documents/${row.id}/${t.type}`,
        }
      : null,
  }));
}

// Stored file names of all documents of an admissions row (to delete them from disk).
const admissionFiles = (row) => config.DOC_TYPES.map((t) => row[`${t.type}_file`]).filter(Boolean);

// Active (pending or confirmed) classes of a student that overlap the given day/time.
function studentClashes(userId, day, start, end, exceptEnrollmentId = 0) {
  return db
    .prepare(
      `SELECT s.course, s.day, s.start_time, s.end_time
         FROM enrollments e JOIN schedules s ON s.id = e.schedule_id
        WHERE e.user_id = ? AND e.status <> 'rejected' AND e.id <> ?
          AND s.day = ? AND s.start_time < ? AND ? < s.end_time`
    )
    .all(userId, exceptEnrollmentId, day, end, start);
}

// Total credits (SKS) of a student's active enrollments.
function studentCredits(userId, exceptEnrollmentId = 0) {
  return db
    .prepare(
      `SELECT COALESCE(SUM(s.credits), 0) AS n
         FROM enrollments e JOIN schedules s ON s.id = e.schedule_id
        WHERE e.user_id = ? AND e.status <> 'rejected' AND e.id <> ?`
    )
    .get(userId, exceptEnrollmentId).n;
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

    const addLecturer = db.prepare(
      "INSERT INTO lecturers (name, specialization, email, phone, major_id) VALUES (?, ?, ?, ?, ?)"
    );
    const lec = (name, spec, email, major) => {
      const id = addLecturer.run(name, spec, email, '', major).lastInsertRowid;
      db.prepare("UPDATE lecturers SET code = printf('L%03d', id) WHERE id = ?").run(id);
      return id;
    };
    const l1 = lec('Lecturer One', 'Software Engineering', 'lecturer.one@pu.ac.id', m.it);
    const l2 = lec('Lecturer Two', 'Management', 'lecturer.two@pu.ac.id', m.bm);
    const l3 = lec('Lecturer Three', 'Thermodynamics', 'lecturer.three@pu.ac.id', m.me);
    const l4 = lec('Lecturer Four', 'Design', 'lecturer.four@pu.ac.id', m.vcd);
    const l5 = lec('Lecturer Five', 'Discrete Mathematics', 'lecturer.five@pu.ac.id', m.it);
    const l6 = lec('Lecturer Six', 'Web Development', 'lecturer.six@pu.ac.id', m.it);

    const addClass = db.prepare(
      `INSERT INTO schedules (course_code, course, credits, lecturer_id, major_id, day, start_time, end_time, room, quota)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    addClass.run('IT101', 'Introduction to Programming', 3, l1, m.it, 'Mon', '08:00', '10:30', 'A101', 30);
    addClass.run('IT201', 'Database Systems', 3, l1, m.it, 'Tue', '10:00', '12:30', 'A102', 2);
    addClass.run('BM101', 'Principles of Management', 3, l2, m.bm, 'Wed', '13:00', '15:30', 'B201', 40);
    addClass.run('ME101', 'Engineering Mechanics', 3, l3, m.me, 'Thu', '09:00', '11:30', 'C301', 30);
    addClass.run('VC101', 'Visual Fundamentals', 3, l4, m.vcd, 'Fri', '11:00', '13:30', 'D101', 25);
    addClass.run('IT102', 'Discrete Mathematics', 2, l5, m.it, 'Wed', '08:00', '09:40', 'A103', 35);
    addClass.run('IT202', 'Web Programming', 3, l6, m.it, 'Thu', '13:00', '15:30', 'Lab 1', 25);
    // Second class of IT101 at an overlapping time, to show the clash check
    addClass.run('IT101', 'Introduction to Programming (Class B)', 3, l5, m.it, 'Mon', '09:00', '11:30', 'A104', 30);
    addClass.run('BM102', 'Business Communication', 2, l2, m.bm, 'Thu', '08:00', '09:40', 'B202', 40);
  });
}

seed();
db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());

module.exports = { db, tx, majorSeatsUsed, classSeatsTaken, studentClashes, studentCredits, DAYS, admissionDocs, admissionFiles };
