// /api/admin/lecturers and /api/admin/schedules - manage lecturers and class schedules (admin only)
const express = require('express');
const { db, tx, DAYS } = require('../db');
const { fail, str, id, EMAIL_RE } = require('../http');
const { requireRole } = require('../auth');

const router = express.Router();
router.use(requireRole('admin'));

const PHONE_RE = /^[0-9+\-\s()]{6,20}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function int(value, field, min, max) {
  const n = Number(value);
  if (value === '' || value === null || value === undefined || !Number.isInteger(n) || n < min || n > max) {
    fail(400, `${field} must be a whole number from ${min} to ${max}.`);
  }
  return n;
}
const optionalId = (v) => (v === '' || v === null || v === undefined ? null : id(v));

// ---------- Lecturers ----------
router.get('/lecturers', (req, res) => {
  const rows = db
    .prepare(
      `SELECT l.id, l.code, l.name, l.specialization, l.email, l.phone, l.major_id, m.name AS major,
              (SELECT COUNT(*) FROM schedules s WHERE s.lecturer_id = l.id) AS classes,
              (SELECT COALESCE(SUM(s.credits), 0) FROM schedules s WHERE s.lecturer_id = l.id) AS credits
         FROM lecturers l LEFT JOIN majors m ON m.id = l.major_id
        ORDER BY l.code, l.id`
    )
    .all();
  res.json({ rows, majors: db.prepare('SELECT id, name FROM majors ORDER BY name').all() });
});

function readLecturer(body) {
  const b = body || {};
  const name = str(b.name, 100, 'Name');
  const specialization = str(b.specialization, 100, 'Specialization');
  const email = str(b.email, 200, 'Email').toLowerCase();
  const phone = str(b.phone, 20, 'Phone');
  const majorId = optionalId(b.major_id);
  if (!name) fail(400, 'Lecturer name is required.');
  if (email && !EMAIL_RE.test(email)) fail(400, 'Please enter a valid email address.');
  if (phone && !PHONE_RE.test(phone)) fail(400, 'Phone number may only contain digits, spaces, +, - and ( ).');
  if (majorId !== null && !db.prepare('SELECT 1 FROM majors WHERE id = ?').get(majorId)) fail(404, 'Major not found.');
  return { name, specialization, email, phone, majorId };
}

function emailTaken(email, exceptId = 0) {
  return email && db.prepare('SELECT 1 FROM lecturers WHERE email = ? COLLATE NOCASE AND id <> ?').get(email, exceptId);
}

router.post('/lecturers', (req, res) => {
  const l = readLecturer(req.body);
  tx(() => {
    if (emailTaken(l.email)) fail(409, 'Another lecturer already uses this email.');
    const r = db
      .prepare('INSERT INTO lecturers (name, specialization, email, phone, major_id) VALUES (?, ?, ?, ?, ?)')
      .run(l.name, l.specialization, l.email, l.phone, l.majorId);
    db.prepare("UPDATE lecturers SET code = printf('L%03d', id) WHERE id = ?").run(r.lastInsertRowid);
  });
  res.status(201).json({ ok: true });
});

router.put('/lecturers/:id', (req, res) => {
  const lecId = id(req.params.id);
  const l = readLecturer(req.body);
  tx(() => {
    if (!db.prepare('SELECT 1 FROM lecturers WHERE id = ?').get(lecId)) fail(404, 'Lecturer not found.');
    if (emailTaken(l.email, lecId)) fail(409, 'Another lecturer already uses this email.');
    db.prepare('UPDATE lecturers SET name = ?, specialization = ?, email = ?, phone = ?, major_id = ? WHERE id = ?')
      .run(l.name, l.specialization, l.email, l.phone, l.majorId, lecId);
  });
  res.json({ ok: true });
});

router.delete('/lecturers/:id', (req, res) => {
  const lecId = id(req.params.id);
  tx(() => {
    if (!db.prepare('SELECT 1 FROM lecturers WHERE id = ?').get(lecId)) fail(404, 'Lecturer not found.');
    const n = db.prepare('SELECT COUNT(*) AS n FROM schedules WHERE lecturer_id = ?').get(lecId).n;
    if (n) fail(409, `Cannot delete: this lecturer still teaches ${n} class(es). Move or delete those classes first.`);
    db.prepare('DELETE FROM lecturers WHERE id = ?').run(lecId);
  });
  res.json({ ok: true });
});

// ---------- Schedules ----------
const SCHEDULE_SELECT = `
  SELECT s.id, s.course_code, s.course, s.credits, s.day, s.start_time, s.end_time, s.room, s.quota,
         s.lecturer_id, l.name AS lecturer, s.major_id, m.name AS major,
         (SELECT COUNT(*) FROM enrollments e WHERE e.schedule_id = s.id AND e.status <> 'rejected') AS taken
    FROM schedules s
    JOIN lecturers l ON l.id = s.lecturer_id
    JOIN majors m ON m.id = s.major_id`;
const DAY_ORDER = "CASE s.day WHEN 'Mon' THEN 1 WHEN 'Tue' THEN 2 WHEN 'Wed' THEN 3 WHEN 'Thu' THEN 4 WHEN 'Fri' THEN 5 ELSE 6 END";

router.get('/schedules', (req, res) => {
  res.json({
    rows: db.prepare(`${SCHEDULE_SELECT} ORDER BY m.name, ${DAY_ORDER}, s.start_time`).all(),
    lecturers: db.prepare('SELECT id, code, name, major_id FROM lecturers ORDER BY name').all(),
    majors: db.prepare('SELECT id, name FROM majors ORDER BY name').all(),
    days: DAYS,
  });
});

function readSchedule(body) {
  const b = body || {};
  const s = {
    courseCode: str(b.course_code, 20, 'Course code').toUpperCase(),
    course: str(b.course, 150, 'Course name'),
    credits: int(b.credits, 'Credits (SKS)', 1, 6),
    lecturerId: id(b.lecturer_id),
    majorId: id(b.major_id),
    day: b.day,
    start: str(b.start_time, 5, 'Start time'),
    end: str(b.end_time, 5, 'End time'),
    room: str(b.room, 20, 'Room'),
    quota: int(b.quota, 'Quota', 0, 1000),
  };
  if (!s.course) fail(400, 'Course name is required.');
  if (!s.courseCode) fail(400, 'Course code is required.');
  if (!s.room) fail(400, 'Room is required.');
  if (!DAYS.includes(s.day)) fail(400, 'Day must be Mon to Sat.');
  if (!TIME_RE.test(s.start) || !TIME_RE.test(s.end)) fail(400, 'Times must be in HH:MM (24-hour) format.');
  if (s.start >= s.end) fail(400, 'End time must be after start time.');
  return s;
}

// Lecturer and room must be free at that day/time (classes may share neither).
function checkClashes(s, exceptId = 0) {
  if (!db.prepare('SELECT 1 FROM lecturers WHERE id = ?').get(s.lecturerId)) fail(404, 'Lecturer not found.');
  if (!db.prepare('SELECT 1 FROM majors WHERE id = ?').get(s.majorId)) fail(404, 'Major not found.');
  const overlap = 'day = ? AND start_time < ? AND ? < end_time AND id <> ?';
  const lec = db
    .prepare(`SELECT course, start_time, end_time FROM schedules WHERE lecturer_id = ? AND ${overlap}`)
    .get(s.lecturerId, s.day, s.end, s.start, exceptId);
  if (lec) fail(409, `The lecturer already teaches ${lec.course} on ${s.day} ${lec.start_time}-${lec.end_time}.`);
  const room = db
    .prepare(`SELECT course, start_time, end_time FROM schedules WHERE room = ? COLLATE NOCASE AND ${overlap}`)
    .get(s.room, s.day, s.end, s.start, exceptId);
  if (room) fail(409, `Room ${s.room} is already used by ${room.course} on ${s.day} ${room.start_time}-${room.end_time}.`);
}

router.post('/schedules', (req, res) => {
  const s = readSchedule(req.body);
  tx(() => {
    checkClashes(s);
    db.prepare(
      `INSERT INTO schedules (course_code, course, credits, lecturer_id, major_id, day, start_time, end_time, room, quota)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(s.courseCode, s.course, s.credits, s.lecturerId, s.majorId, s.day, s.start, s.end, s.room, s.quota);
  });
  res.status(201).json({ ok: true });
});

router.put('/schedules/:id', (req, res) => {
  const schId = id(req.params.id);
  const s = readSchedule(req.body);
  tx(() => {
    const old = db.prepare('SELECT major_id FROM schedules WHERE id = ?').get(schId);
    if (!old) fail(404, 'Class not found.');
    checkClashes(s, schId);
    const taken = db
      .prepare("SELECT COUNT(*) AS n FROM enrollments WHERE schedule_id = ? AND status <> 'rejected'")
      .get(schId).n;
    if (s.quota < taken) fail(409, `Quota cannot be lower than the ${taken} student(s) already enrolled.`);
    if (taken && s.majorId !== old.major_id) fail(409, 'Cannot move a class with enrolled students to another major.');
    db.prepare(
      `UPDATE schedules SET course_code = ?, course = ?, credits = ?, lecturer_id = ?, major_id = ?, day = ?,
              start_time = ?, end_time = ?, room = ?, quota = ? WHERE id = ?`
    ).run(s.courseCode, s.course, s.credits, s.lecturerId, s.majorId, s.day, s.start, s.end, s.room, s.quota, schId);
  });
  res.json({ ok: true });
});

router.delete('/schedules/:id', (req, res) => {
  const schId = id(req.params.id);
  tx(() => {
    if (!db.prepare('SELECT 1 FROM schedules WHERE id = ?').get(schId)) fail(404, 'Class not found.');
    const active = db
      .prepare("SELECT COUNT(*) AS n FROM enrollments WHERE schedule_id = ? AND status <> 'rejected'")
      .get(schId).n;
    if (active) fail(409, `Cannot delete: ${active} student(s) are enrolled. Reject or delete their enrollments first.`);
    // Old rejected enrollments only point at this class; remove them with it.
    db.prepare("DELETE FROM enrollments WHERE schedule_id = ? AND status = 'rejected'").run(schId);
    db.prepare('DELETE FROM schedules WHERE id = ?').run(schId);
  });
  res.json({ ok: true });
});

module.exports = router;
