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

-- One admission per applicant, including the four uploaded documents.
-- The files themselves are stored in the uploads folder; these columns hold their names.
CREATE TABLE IF NOT EXISTS admissions (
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
  -- ID Card / Passport
  id_card_file        TEXT,                       -- file name in the uploads folder (random)
  id_card_name        TEXT,                       -- original file name from the student
  id_card_size        INTEGER,                    -- bytes
  id_card_uploaded_at TEXT,
  -- High School Certificate
  hs_certificate_file        TEXT,                       -- file name in the uploads folder (random)
  hs_certificate_name        TEXT,                       -- original file name from the student
  hs_certificate_size        INTEGER,                    -- bytes
  hs_certificate_uploaded_at TEXT,
  -- Latest Report Card
  report_card_file        TEXT,                       -- file name in the uploads folder (random)
  report_card_name        TEXT,                       -- original file name from the student
  report_card_size        INTEGER,                    -- bytes
  report_card_uploaded_at TEXT,
  -- Passport Photo
  photo_file        TEXT,                       -- file name in the uploads folder (random)
  photo_name        TEXT,                       -- original file name from the student
  photo_size        INTEGER,                    -- bytes
  photo_uploaded_at TEXT,
  created_at TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- One invoice per admission, created when admin verifies the documents
CREATE TABLE IF NOT EXISTS payments (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  admission_id   INTEGER NOT NULL UNIQUE REFERENCES admissions(id) ON DELETE CASCADE,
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

CREATE INDEX IF NOT EXISTS ix_admissions_major    ON admissions (major_id);
CREATE INDEX IF NOT EXISTS ix_admissions_status   ON admissions (status);
CREATE INDEX IF NOT EXISTS ix_enrollments_sched   ON enrollments (schedule_id, status);
CREATE INDEX IF NOT EXISTS ix_sessions_user       ON sessions (user_id);
CREATE INDEX IF NOT EXISTS ix_schedules_major     ON schedules (major_id);
CREATE INDEX IF NOT EXISTS ix_schedules_day       ON schedules (day, start_time);
CREATE INDEX IF NOT EXISTS ix_schedules_lecturer  ON schedules (lecturer_id);
CREATE UNIQUE INDEX IF NOT EXISTS ux_lecturers_code ON lecturers (code);
