-- President University Admission - database schema (SQLite)
-- Created automatically when the server starts. Safe to run more than once.

PRAGMA foreign_keys = ON;

-- Login accounts: applicants (role student) and the admin account (role admin)
CREATE TABLE IF NOT EXISTS students (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  email         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT    NOT NULL,
  role          TEXT    NOT NULL CHECK (role IN ('student', 'admin')),
  name          TEXT    NOT NULL,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Logged-in sessions; token is stored as a SHA-256 hash
CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT    PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL            -- unix time in milliseconds
);

CREATE TABLE IF NOT EXISTS majors (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  code    TEXT    NOT NULL UNIQUE,
  name    TEXT    NOT NULL,
  faculty TEXT    NOT NULL,
  quota   INTEGER NOT NULL CHECK (quota >= 0),
  fee     INTEGER NOT NULL CHECK (fee >= 0)   -- registration fee in Rupiah
);

CREATE TABLE IF NOT EXISTS lecturers (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  code           TEXT    UNIQUE,                       -- e.g. L001 (set automatically)
  name           TEXT    NOT NULL,
  specialization TEXT    NOT NULL DEFAULT '',
  email          TEXT    NOT NULL DEFAULT '',
  phone          TEXT    NOT NULL DEFAULT '',
  major_id       INTEGER REFERENCES majors(id) ON DELETE SET NULL   -- home study program (optional)
);

-- Classes a student can enroll in, per major. Times are 'HH:MM' (24h).
CREATE TABLE IF NOT EXISTS schedules (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  course_code TEXT    NOT NULL DEFAULT '',            -- e.g. IT101 (several classes may share a code)
  course      TEXT    NOT NULL,
  credits     INTEGER NOT NULL DEFAULT 3 CHECK (credits BETWEEN 1 AND 6),   -- SKS
  lecturer_id INTEGER NOT NULL REFERENCES lecturers(id) ON DELETE RESTRICT,
  major_id    INTEGER NOT NULL REFERENCES majors(id)    ON DELETE RESTRICT,
  day         TEXT    NOT NULL CHECK (day IN ('Mon','Tue','Wed','Thu','Fri','Sat')),
  start_time  TEXT    NOT NULL,
  end_time    TEXT    NOT NULL DEFAULT '',
  room        TEXT    NOT NULL,
  quota       INTEGER NOT NULL CHECK (quota >= 0)
);

-- One admission application per applicant
CREATE TABLE IF NOT EXISTS applications (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL UNIQUE REFERENCES students(id) ON DELETE CASCADE,
  code       TEXT    UNIQUE,                          -- e.g. ADM-2026-0001
  batch      TEXT    NOT NULL,
  phone      TEXT    NOT NULL DEFAULT '',
  address    TEXT    NOT NULL DEFAULT '',
  major_id   INTEGER REFERENCES majors(id) ON DELETE RESTRICT,
  status     TEXT    NOT NULL DEFAULT 'draft'
             CHECK (status IN ('draft', 'review', 'revision', 'valid')),
  note       TEXT    NOT NULL DEFAULT '',             -- admin's revision reason
  created_at TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Uploaded files; the file itself lives in the uploads folder under stored_name
CREATE TABLE IF NOT EXISTS documents (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  doc_type       TEXT    NOT NULL,
  original_name  TEXT    NOT NULL,
  stored_name    TEXT    NOT NULL UNIQUE,
  mime           TEXT    NOT NULL,
  size           INTEGER NOT NULL,
  uploaded_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (application_id, doc_type)
);

-- One invoice per application, created when admin verifies the documents
CREATE TABLE IF NOT EXISTS payments (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  application_id INTEGER NOT NULL UNIQUE REFERENCES applications(id) ON DELETE CASCADE,
  invoice_no     TEXT    UNIQUE,                       -- e.g. INV-2026-0001
  amount         INTEGER NOT NULL CHECK (amount >= 0),
  method         TEXT    NOT NULL DEFAULT '',
  status         TEXT    NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending', 'paid', 'approved', 'rejected')),
  paid_at        TEXT,
  created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Class registrations. A seat counts as taken while status is pending or confirmed.
CREATE TABLE IF NOT EXISTS enrollments (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES students(id)     ON DELETE CASCADE,
  schedule_id INTEGER NOT NULL REFERENCES schedules(id) ON DELETE RESTRICT,
  status      TEXT    NOT NULL DEFAULT 'pending'
              CHECK (status IN ('pending', 'confirmed', 'rejected')),
  created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- A student can hold only one active (not rejected) enrollment per class
CREATE UNIQUE INDEX IF NOT EXISTS ux_enrollments_active
  ON enrollments (user_id, schedule_id) WHERE status <> 'rejected';

CREATE INDEX IF NOT EXISTS ix_applications_major  ON applications (major_id);
CREATE INDEX IF NOT EXISTS ix_applications_status ON applications (status);
CREATE INDEX IF NOT EXISTS ix_enrollments_sched   ON enrollments (schedule_id, status);
CREATE INDEX IF NOT EXISTS ix_sessions_user       ON sessions (user_id);
CREATE INDEX IF NOT EXISTS ix_schedules_major     ON schedules (major_id);
CREATE INDEX IF NOT EXISTS ix_schedules_day       ON schedules (day, start_time);
CREATE INDEX IF NOT EXISTS ix_schedules_lecturer  ON schedules (lecturer_id);
CREATE UNIQUE INDEX IF NOT EXISTS ux_lecturers_code ON lecturers (code);
