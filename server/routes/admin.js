// /api/admin - verification, payments, enrollments and majors
const express = require('express');
const { db, tx, majorSeatsUsed } = require('../db');
const config = require('../config');
const { fail, str, id } = require('../http');
const { requireRole } = require('../auth');

const router = express.Router();
router.use(requireRole('admin'));

const labelOf = (type) => (config.DOC_TYPES.find((t) => t.type === type) || { label: type }).label;

// ---------- Admissions ----------
router.get('/admissions', (req, res) => {
  const rows = db
    .prepare(
      `SELECT a.id, a.code, a.status, a.note, a.phone, a.address, a.created_at,
              u.name, u.email, m.name AS major
         FROM applications a
         JOIN users u ON u.id = a.user_id
         LEFT JOIN majors m ON m.id = a.major_id
        ORDER BY a.id DESC`
    )
    .all();
  const docs = db.prepare('SELECT id, application_id, doc_type, original_name FROM documents').all();
  const count = (s) => rows.filter((r) => r.status === s).length;

  res.json({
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
    const app = db.prepare('SELECT a.status, m.fee FROM applications a LEFT JOIN majors m ON m.id = a.major_id WHERE a.id = ?').get(appId);
    if (!app) fail(404, 'Application not found.');
    if (app.status !== 'review') fail(409, 'Only applications waiting for verification can be verified.');
    db.prepare("UPDATE applications SET status = 'valid', note = '', updated_at = datetime('now') WHERE id = ?").run(appId);

    const hasInvoice = db.prepare('SELECT 1 FROM payments WHERE application_id = ?').get(appId);
    if (!hasInvoice) {
      const p = db
        .prepare('INSERT INTO payments (application_id, amount) VALUES (?, ?)')
        .run(appId, app.fee > 0 ? app.fee : config.DEFAULT_FEE);
      db.prepare("UPDATE payments SET invoice_no = printf('INV-%s-%04d', ?, id) WHERE id = ?")
        .run(config.BATCH, p.lastInsertRowid);
    }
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

// ---------- Payments ----------
router.get('/payments', (req, res) => {
  const rows = db
    .prepare(
      `SELECT p.id, p.invoice_no, p.amount, p.method, p.status, p.paid_at, u.name, a.code
         FROM payments p
         JOIN applications a ON a.id = p.application_id
         JOIN users u ON u.id = a.user_id
        ORDER BY p.id DESC`
    )
    .all();
  res.json({ rows });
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

// ---------- Enrollments ----------
router.get('/enrollments', (req, res) => {
  const rows = db
    .prepare(
      `SELECT e.id, e.status, e.created_at, u.name, s.course
         FROM enrollments e
         JOIN users u ON u.id = e.user_id
         JOIN schedules s ON s.id = e.schedule_id
        ORDER BY e.id DESC`
    )
    .all();
  res.json({ rows });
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
