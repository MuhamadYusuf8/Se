// /api/admin - verification, payments, enrollments and majors
const express = require('express');
const { db, tx, majorSeatsUsed, studentClashes } = require('../db');
const config = require('../config');
const { fail, str, id, EMAIL_RE } = require('../http');
const { requireRole } = require('../auth');
const { removeFile } = require('../uploads');

const router = express.Router();
router.use(requireRole('admin'));

const labelOf = (type) => (config.DOC_TYPES.find((t) => t.type === type) || { label: type }).label;
const PHONE_RE = /^[0-9+\-\s()]{6,20}$/;
const APP_STATUSES = ['draft', 'review', 'revision', 'valid'];
const PAY_STATUSES = ['pending', 'paid', 'approved', 'rejected'];
const ENR_STATUSES = ['pending', 'confirmed', 'rejected'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Whole number between min and max, or a 400 error naming the field
function int(value, field, min = 0, max = 1e12) {
  const n = Number(value);
  if (value === '' || value === null || !Number.isInteger(n) || n < min || n > max) {
    fail(400, `${field} must be a whole number of ${min} or more.`);
  }
  return n;
}

// Creates the invoice for an application (amount = its major's fee) unless one exists. Call inside tx().
function createInvoiceIfMissing(appId) {
  if (db.prepare('SELECT 1 FROM payments WHERE application_id = ?').get(appId)) return;
  const app = db.prepare('SELECT m.fee FROM applications a LEFT JOIN majors m ON m.id = a.major_id WHERE a.id = ?').get(appId);
  const p = db
    .prepare('INSERT INTO payments (application_id, amount) VALUES (?, ?)')
    .run(appId, app && app.fee > 0 ? app.fee : config.DEFAULT_FEE);
  db.prepare("UPDATE payments SET invoice_no = printf('INV-%s-%04d', ?, id) WHERE id = ?").run(config.BATCH, p.lastInsertRowid);
}

// ---------- Admissions ----------
router.get('/admissions', (req, res) => {
  const rows = db
    .prepare(
      `SELECT a.id, a.code, a.status, a.note, a.phone, a.address, a.created_at,
              a.major_id, u.name, u.email, m.name AS major
         FROM applications a
         JOIN students u ON u.id = a.user_id
         LEFT JOIN majors m ON m.id = a.major_id
        ORDER BY a.id DESC`
    )
    .all();
  const docs = db.prepare('SELECT id, application_id, doc_type, original_name FROM documents').all();
  const count = (s) => rows.filter((r) => r.status === s).length;

  res.json({
    majors: db.prepare('SELECT id, name FROM majors ORDER BY name').all(),
    stats: { total: rows.length, review: count('review'), revision: count('revision'), valid: count('valid') },
    rows: rows.map((r) => ({
      ...r,
      docs: docs
        .filter((d) => d.application_id === r.id)
        .map((d) => ({ id: d.id, label: labelOf(d.doc_type), name: d.original_name })),
    })),
  });
});

router.post('/admissions/:id/verify', (req, res) => {
  const appId = id(req.params.id);
  tx(() => {
    const app = db.prepare('SELECT status FROM applications WHERE id = ?').get(appId);
    if (!app) fail(404, 'Application not found.');
    if (app.status !== 'review') fail(409, 'Only applications waiting for verification can be verified.');
    db.prepare("UPDATE applications SET status = 'valid', note = '', updated_at = datetime('now') WHERE id = ?").run(appId);
    createInvoiceIfMissing(appId);
  });
  res.json({ ok: true });
});

router.post('/admissions/:id/revise', (req, res) => {
  const appId = id(req.params.id);
  const note = str((req.body || {}).note, 500, 'Reason');
  if (!note) fail(400, 'Please write the reason for revision.');
  tx(() => {
    const app = db.prepare('SELECT status FROM applications WHERE id = ?').get(appId);
    if (!app) fail(404, 'Application not found.');
    if (app.status !== 'review') fail(409, 'Only applications waiting for verification can be sent back.');
    db.prepare("UPDATE applications SET status = 'revision', note = ?, updated_at = datetime('now') WHERE id = ?")
      .run(note, appId);
  });
  res.json({ ok: true });
});

// Edit everything about an application (and the applicant's name / email)
router.put('/admissions/:id', (req, res) => {
  const appId = id(req.params.id);
  const b = req.body || {};
  const name = str(b.name, 100, 'Name');
  const email = str(b.email, 200, 'Email').toLowerCase();
  const phone = str(b.phone, 20, 'Phone');
  const address = str(b.address, 300, 'Address');
  const note = str(b.note, 500, 'Note');
  const status = b.status;
  const majorId = b.major_id === '' || b.major_id === null || b.major_id === undefined ? null : id(b.major_id);
  if (!name) fail(400, 'Name is required.');
  if (!EMAIL_RE.test(email)) fail(400, 'Please enter a valid email address.');
  if (phone && !PHONE_RE.test(phone)) fail(400, 'Phone number may only contain digits, spaces, +, - and ( ).');
  if (!APP_STATUSES.includes(status)) fail(400, 'Unknown status.');

  tx(() => {
    const app = db.prepare('SELECT user_id, major_id FROM applications WHERE id = ?').get(appId);
    if (!app) fail(404, 'Application not found.');
    if (db.prepare('SELECT 1 FROM students WHERE email = ? AND id <> ?').get(email, app.user_id)) {
      fail(409, 'This email is already used by another account.');
    }
    if (majorId !== null && majorId !== app.major_id) {
      const major = db.prepare('SELECT quota FROM majors WHERE id = ?').get(majorId);
      if (!major) fail(404, 'Major not found.');
      if (majorSeatsUsed(majorId, app.user_id) >= major.quota) fail(409, 'That major is full.');
    }
    if (status === 'valid' && majorId === null) fail(400, 'A verified application needs a major.');
    db.prepare('UPDATE students SET name = ?, email = ? WHERE id = ?').run(name, email, app.user_id);
    db.prepare(
      `UPDATE applications SET phone = ?, address = ?, major_id = ?, status = ?, note = ?, updated_at = datetime('now')
        WHERE id = ?`
    ).run(phone, address, majorId, status, note, appId);
    if (status === 'valid') createInvoiceIfMissing(appId);
  });
  res.json({ ok: true });
});

// Deletes the applicant completely: account, application, documents (and files), payment, enrollments
router.delete('/admissions/:id', (req, res) => {
  const appId = id(req.params.id);
  let files = [];
  tx(() => {
    const app = db
      .prepare("SELECT a.user_id FROM applications a JOIN students u ON u.id = a.user_id WHERE a.id = ? AND u.role = 'student'")
      .get(appId);
    if (!app) fail(404, 'Application not found.');
    files = db.prepare('SELECT stored_name FROM documents WHERE application_id = ?').all(appId).map((d) => d.stored_name);
    // ON DELETE CASCADE removes application, documents, payment, enrollments and sessions
    db.prepare('DELETE FROM students WHERE id = ?').run(app.user_id);
  });
  files.forEach(removeFile);
  res.json({ ok: true });
});

// ---------- Payments ----------
router.get('/payments', (req, res) => {
  const rows = db
    .prepare(
      `SELECT p.id, p.invoice_no, p.amount, p.method, p.status, p.paid_at, p.application_id, u.name, a.code
         FROM payments p
         JOIN applications a ON a.id = p.application_id
         JOIN students u ON u.id = a.user_id
        ORDER BY p.id DESC`
    )
    .all();
  res.json({ rows, methods: config.PAY_METHODS });
});

router.post('/payments/:id/status', (req, res) => {
  const payId = id(req.params.id);
  const status = (req.body || {}).status;
  if (status !== 'approved' && status !== 'rejected') fail(400, 'Status must be approved or rejected.');
  tx(() => {
    const p = db.prepare('SELECT status FROM payments WHERE id = ?').get(payId);
    if (!p) fail(404, 'Payment not found.');
    if (p.status !== 'paid') fail(409, 'Only submitted payments can be approved or rejected.');
    db.prepare('UPDATE payments SET status = ? WHERE id = ?').run(status, payId);
  });
  res.json({ ok: true });
});

router.put('/payments/:id', (req, res) => {
  const payId = id(req.params.id);
  const b = req.body || {};
  const amount = int(b.amount, 'Amount');
  const method = str(b.method, 50, 'Method');
  const status = b.status;
  const paidAt = str(b.paid_at, 10, 'Paid date') || null;
  if (method && !config.PAY_METHODS.includes(method)) fail(400, 'Unknown payment method.');
  if (!PAY_STATUSES.includes(status)) fail(400, 'Unknown status.');
  if (paidAt && (!DATE_RE.test(paidAt) || Number.isNaN(Date.parse(paidAt)))) fail(400, 'Paid date must be YYYY-MM-DD.');
  if ((status === 'paid' || status === 'approved') && !method) fail(400, 'A paid invoice needs a payment method.');
  tx(() => {
    if (!db.prepare('SELECT 1 FROM payments WHERE id = ?').get(payId)) fail(404, 'Payment not found.');
    db.prepare('UPDATE payments SET amount = ?, method = ?, status = ?, paid_at = ? WHERE id = ?')
      .run(amount, method, status, paidAt, payId);
  });
  res.json({ ok: true });
});

// Deleting an invoice sends a verified application back to "review", so verifying it again creates a fresh invoice
router.delete('/payments/:id', (req, res) => {
  const payId = id(req.params.id);
  tx(() => {
    const p = db.prepare('SELECT application_id FROM payments WHERE id = ?').get(payId);
    if (!p) fail(404, 'Payment not found.');
    db.prepare('DELETE FROM payments WHERE id = ?').run(payId);
    db.prepare("UPDATE applications SET status = 'review', updated_at = datetime('now') WHERE id = ? AND status = 'valid'")
      .run(p.application_id);
  });
  res.json({ ok: true });
});

// ---------- Enrollments ----------
router.get('/enrollments', (req, res) => {
  const rows = db
    .prepare(
      `SELECT e.id, e.status, e.created_at, e.schedule_id, u.name, s.course, s.course_code, s.day, s.start_time, s.end_time, a.major_id
         FROM enrollments e
         JOIN students u ON u.id = e.user_id
         JOIN schedules s ON s.id = e.schedule_id
         LEFT JOIN applications a ON a.user_id = e.user_id
        ORDER BY e.id DESC`
    )
    .all();
  const schedules = db
    .prepare(
      `SELECT s.id, s.course_code, s.course, s.major_id, s.quota, s.day, s.start_time, s.end_time,
              (SELECT COUNT(*) FROM enrollments e WHERE e.schedule_id = s.id AND e.status <> 'rejected') AS taken
         FROM schedules s ORDER BY s.course`
    )
    .all();
  res.json({ rows, schedules });
});

router.post('/enrollments/:id/status', (req, res) => {
  const enrId = id(req.params.id);
  const status = (req.body || {}).status;
  if (status !== 'confirmed' && status !== 'rejected') fail(400, 'Status must be confirmed or rejected.');
  tx(() => {
    const e = db.prepare('SELECT status FROM enrollments WHERE id = ?').get(enrId);
    if (!e) fail(404, 'Enrollment not found.');
    if (e.status !== 'pending') fail(409, 'Only pending enrollments can be changed.');
    // Rejecting frees the seat automatically: seats are counted from non-rejected enrollments.
    db.prepare('UPDATE enrollments SET status = ? WHERE id = ?').run(status, enrId);
  });
  res.json({ ok: true });
});

router.put('/enrollments/:id', (req, res) => {
  const enrId = id(req.params.id);
  const b = req.body || {};
  const scheduleId = id(b.schedule_id);
  const status = b.status;
  if (!ENR_STATUSES.includes(status)) fail(400, 'Unknown status.');
  tx(() => {
    const e = db
      .prepare('SELECT e.user_id, a.major_id FROM enrollments e LEFT JOIN applications a ON a.user_id = e.user_id WHERE e.id = ?')
      .get(enrId);
    if (!e) fail(404, 'Enrollment not found.');
    const s = db.prepare('SELECT major_id, quota, day, start_time, end_time FROM schedules WHERE id = ?').get(scheduleId);
    if (!s) fail(404, 'Class not found.');
    if (e.major_id && s.major_id !== e.major_id) fail(400, "This class is not in the student's major.");
    if (status !== 'rejected') {
      const dup = db
        .prepare("SELECT 1 FROM enrollments WHERE user_id = ? AND schedule_id = ? AND status <> 'rejected' AND id <> ?")
        .get(e.user_id, scheduleId, enrId);
      if (dup) fail(409, 'The student is already enrolled in that class.');
      const taken = db
        .prepare("SELECT COUNT(*) AS n FROM enrollments WHERE schedule_id = ? AND status <> 'rejected' AND id <> ?")
        .get(scheduleId, enrId).n;
      if (taken >= s.quota) fail(409, 'That class is full.');
      const clash = studentClashes(e.user_id, s.day, s.start_time, s.end_time, enrId)[0];
      if (clash) fail(409, `Time clash with the student's class ${clash.course} (${clash.day} ${clash.start_time}-${clash.end_time}).`);
    }
    db.prepare('UPDATE enrollments SET schedule_id = ?, status = ? WHERE id = ?').run(scheduleId, status, enrId);
  });
  res.json({ ok: true });
});

router.delete('/enrollments/:id', (req, res) => {
  const enrId = id(req.params.id);
  const r = db.prepare('DELETE FROM enrollments WHERE id = ?').run(enrId);
  if (!r.changes) fail(404, 'Enrollment not found.');
  res.json({ ok: true });
});

// ---------- Majors ----------
router.get('/majors', (req, res) => {
  const rows = db
    .prepare(
      `SELECT m.id, m.code, m.name, m.faculty, m.quota, m.fee,
              (SELECT COUNT(*) FROM applications a WHERE a.major_id = m.id) AS used,
              (SELECT COUNT(*) FROM schedules s WHERE s.major_id = m.id) AS classes
         FROM majors m ORDER BY m.id`
    )
    .all();
  res.json({ rows });
});

router.post('/majors', (req, res) => {
  const body = req.body || {};
  const name = str(body.name, 100, 'Major name');
  const faculty = str(body.faculty, 100, 'Faculty');
  const quota = Number(body.quota);
  const fee = Number(body.fee);
  if (!name || !faculty) fail(400, 'Fill name and faculty.');
  if (!Number.isInteger(quota) || quota < 0 || quota > 100000) fail(400, 'Quota must be a whole number of 0 or more.');
  if (!Number.isInteger(fee) || fee < 0 || fee > 1e12) fail(400, 'Fee must be a whole number of 0 or more.');
  if (db.prepare('SELECT 1 FROM majors WHERE name = ? COLLATE NOCASE').get(name)) fail(409, 'A major with this name already exists.');

  tx(() => {
    const r = db.prepare("INSERT INTO majors (code, name, faculty, quota, fee) VALUES ('tmp-' || hex(randomblob(8)), ?, ?, ?, ?)")
      .run(name, faculty, quota, fee);
    db.prepare("UPDATE majors SET code = 'M' || id WHERE id = ?").run(r.lastInsertRowid);
  });
  res.status(201).json({ ok: true });
});

router.put('/majors/:id', (req, res) => {
  const majorId = id(req.params.id);
  const b = req.body || {};
  const name = str(b.name, 100, 'Major name');
  const faculty = str(b.faculty, 100, 'Faculty');
  const quota = int(b.quota, 'Quota', 0, 100000);
  const fee = int(b.fee, 'Fee');
  if (!name || !faculty) fail(400, 'Fill name and faculty.');
  tx(() => {
    if (!db.prepare('SELECT 1 FROM majors WHERE id = ?').get(majorId)) fail(404, 'Major not found.');
    if (db.prepare('SELECT 1 FROM majors WHERE name = ? COLLATE NOCASE AND id <> ?').get(name, majorId)) {
      fail(409, 'A major with this name already exists.');
    }
    const used = majorSeatsUsed(majorId);
    if (quota < used) fail(409, `Quota cannot be lower than the ${used} applicant(s) already in this major.`);
    // Existing invoices keep their amount; the new fee applies to invoices created from now on.
    db.prepare('UPDATE majors SET name = ?, faculty = ?, quota = ?, fee = ? WHERE id = ?').run(name, faculty, quota, fee, majorId);
  });
  res.json({ ok: true });
});

router.delete('/majors/:id', (req, res) => {
  const majorId = id(req.params.id);
  tx(() => {
    if (!db.prepare('SELECT 1 FROM majors WHERE id = ?').get(majorId)) fail(404, 'Major not found.');
    const n = majorSeatsUsed(majorId);
    if (n) fail(409, `Cannot delete: ${n} applicant(s) have chosen this major.`);
    if (db.prepare('SELECT 1 FROM schedules WHERE major_id = ?').get(majorId)) {
      fail(409, 'Cannot delete: this major still has class schedules.');
    }
    db.prepare('DELETE FROM majors WHERE id = ?').run(majorId);
  });
  res.json({ ok: true });
});

// ---------- Database export ----------
const fs = require('fs');
const exporter = require('../export');

const fileStamp = () => new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');

router.get('/database', (req, res) => {
  const size = fs.existsSync(config.DB_FILE) ? fs.statSync(config.DB_FILE).size : 0;
  res.json({ tables: exporter.rowCounts(), size, engine: 'SQLite' });
});

router.get('/database/export/:format', (req, res) => {
  const name = `pu-admission-${fileStamp()}`;
  if (req.params.format === 'mysql') {
    res.attachment(`${name}-mysql.sql`).type('application/sql; charset=utf-8').send(exporter.mysqlDump());
  } else if (req.params.format === 'sqlite') {
    res.attachment(`${name}-sqlite.sql`).type('application/sql; charset=utf-8').send(exporter.sqliteDump());
  } else if (req.params.format === 'db') {
    const tmp = exporter.sqliteFileCopy();
    res.download(tmp, `${name}.db`, { headers: { 'Content-Type': 'application/vnd.sqlite3' } }, () => {
      fs.rm(tmp, { force: true }, () => {});
    });
  } else {
    fail(404, 'Unknown export format.');
  }
});

module.exports = router;
