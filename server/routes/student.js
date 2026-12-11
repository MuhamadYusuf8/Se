// /api/student - everything an applicant can see and do
const express = require('express');
const { db, tx, majorSeatsUsed, classSeatsTaken, studentClashes, studentCredits, admissionDocs } = require('../db');
const config = require('../config');
const { fail, str, id } = require('../http');
const { requireRole } = require('../auth');
const { upload, looksValid, removeFile } = require('../uploads');

const router = express.Router();
router.use(requireRole('student'));

const PHONE_RE = /^[0-9+\-\s()]{6,20}$/;
const editable = (app) => app.status === 'draft' || app.status === 'revision';

function getApp(userId) {
  const app = db.prepare('SELECT * FROM admissions WHERE user_id = ?').get(userId);
  if (!app) fail(404, 'Application not found.');
  return app;
}

// Full state for the applicant dashboard in one call
router.get('/', (req, res) => {
  const uid = req.user.id;
  const app = getApp(uid);

  const payment = db
    .prepare('SELECT invoice_no, amount, method, status, paid_at FROM payments WHERE admission_id = ?')
    .get(app.id) || null;
  const majors = db
    .prepare(
      `SELECT m.id, m.code, m.name, m.faculty, m.quota, m.fee,
              (SELECT COUNT(*) FROM admissions a WHERE a.major_id = m.id AND a.user_id <> ?) AS used
         FROM majors m ORDER BY m.id`
    )
    .all(uid);

  let classes = [];
  if (payment && payment.status === 'approved' && app.major_id) {
    classes = db
      .prepare(
        `SELECT s.id, s.course_code, s.course, s.credits, s.day, s.start_time, s.end_time, s.room, s.quota,
                l.name AS lecturer,
                (SELECT COUNT(*) FROM enrollments e WHERE e.schedule_id = s.id AND e.status <> 'rejected') AS taken,
                EXISTS (SELECT 1 FROM enrollments e
                         WHERE e.schedule_id = s.id AND e.user_id = ? AND e.status <> 'rejected') AS mine
           FROM schedules s JOIN lecturers l ON l.id = s.lecturer_id
          WHERE s.major_id = ? ORDER BY CASE s.day WHEN 'Mon' THEN 1 WHEN 'Tue' THEN 2 WHEN 'Wed' THEN 3 WHEN 'Thu' THEN 4 WHEN 'Fri' THEN 5 ELSE 6 END, s.start_time`
      )
      .all(uid, app.major_id)
      .map((c) => ({ ...c, mine: !!c.mine }));
  }

  // After payment is approved: catalog of every major and lecturer with their classes,
  // so the student can look around before enrolling.
  let catalog = null;
  if (payment && payment.status === 'approved') {
    const all = db
      .prepare(
        `SELECT s.id, s.course_code, s.course, s.credits, s.day, s.start_time, s.end_time, s.room,
                s.major_id, s.lecturer_id, l.name AS lecturer, m.name AS major
           FROM schedules s JOIN lecturers l ON l.id = s.lecturer_id JOIN majors m ON m.id = s.major_id
          ORDER BY CASE s.day WHEN 'Mon' THEN 1 WHEN 'Tue' THEN 2 WHEN 'Wed' THEN 3 WHEN 'Thu' THEN 4 WHEN 'Fri' THEN 5 ELSE 6 END, s.start_time`
      )
      .all();
    const lecturers = db
      .prepare(
        `SELECT l.id, l.code, l.name, l.specialization, l.email, l.major_id, m.name AS major
           FROM lecturers l LEFT JOIN majors m ON m.id = l.major_id ORDER BY l.name`
      )
      .all();
    catalog = {
      majors: majors.map((m) => {
        const cls = all.filter((c) => c.major_id === m.id);
        return {
          id: m.id, code: m.code, name: m.name, faculty: m.faculty, fee: m.fee, quota: m.quota,
          classes: cls,
          lecturers: lecturers.filter((l) => l.major_id === m.id || cls.some((c) => c.lecturer_id === l.id)).map((l) => l.name),
        };
      }),
      lecturers: lecturers.map((l) => {
        const cls = all.filter((c) => c.lecturer_id === l.id);
        return { ...l, classes: cls, credits: cls.reduce((n, c) => n + c.credits, 0) };
      }),
    };
  }

  const enrollments = db
    .prepare(
      `SELECT e.id, e.status, e.created_at, e.schedule_id, s.course_code, s.course, s.credits, s.day,
              s.start_time, s.end_time, s.room, l.name AS lecturer
         FROM enrollments e
         JOIN schedules s ON s.id = e.schedule_id
         JOIN lecturers l ON l.id = s.lecturer_id
        WHERE e.user_id = ? ORDER BY CASE s.day WHEN 'Mon' THEN 1 WHEN 'Tue' THEN 2 WHEN 'Wed' THEN 3 WHEN 'Thu' THEN 4 WHEN 'Fri' THEN 5 ELSE 6 END, s.start_time`
    )
    .all(uid);

  res.json({
    user: req.user,
    application: {
      code: app.code, batch: app.batch, phone: app.phone, address: app.address,
      major_id: app.major_id, status: app.status, note: app.note,
    },
    documents: admissionDocs(app),
    majors,
    payment,
    classes,
    catalog,
    enrollments,
    payMethods: config.PAY_METHODS,
    maxCredits: config.MAX_CREDITS,
  });
});

router.put('/profile', (req, res) => {
  const body = req.body || {};
  const name = str(body.name, 100, 'Name');
  const phone = str(body.phone, 20, 'Phone');
  const address = str(body.address, 300, 'Address');
  if (!name) fail(400, 'Please enter your full name.');
  if (phone && !PHONE_RE.test(phone)) fail(400, 'Phone number may only contain digits, spaces, +, - and ( ).');

  const app = getApp(req.user.id);
  tx(() => {
    db.prepare('UPDATE students SET name = ? WHERE id = ?').run(name, req.user.id);
    db.prepare("UPDATE admissions SET phone = ?, address = ?, updated_at = datetime('now') WHERE id = ?")
      .run(phone, address, app.id);
  });
  res.json({ ok: true });
});

router.put('/major', (req, res) => {
  const majorId = id((req.body || {}).majorId);
  tx(() => {
    const app = getApp(req.user.id);
    if (!editable(app)) fail(409, 'Your major can no longer be changed after your documents are submitted.');
    const major = db.prepare('SELECT * FROM majors WHERE id = ?').get(majorId);
    if (!major) fail(404, 'Major not found.');
    if (app.major_id !== majorId && majorSeatsUsed(majorId, req.user.id) >= major.quota) {
      fail(409, 'This major is full.');
    }
    db.prepare("UPDATE admissions SET major_id = ?, updated_at = datetime('now') WHERE id = ?").run(majorId, app.id);
  });
  res.json({ ok: true });
});

// Checks before the file is received, so nothing is stored for a request that will be refused
function checkUploadAllowed(req, res, next) {
  if (!config.DOC_TYPES.some((t) => t.type === req.params.type)) fail(404, 'Unknown document type.');
  if (!editable(getApp(req.user.id))) fail(409, 'Documents can no longer be changed.');
  next();
}

router.post('/documents/:type', checkUploadAllowed, upload.single('file'), (req, res) => {
  const file = req.file;
  if (!file) fail(400, 'Please choose a file to upload.');
  if (!looksValid(file.path, file.mimetype)) {
    removeFile(file.filename);
    fail(400, 'The file content does not match its type. Please upload a real PDF, JPG or PNG.');
  }

  let oldFile = null;
  try {
    tx(() => {
      const app = getApp(req.user.id);
      if (!editable(app)) fail(409, 'Documents can no longer be changed.');
      // type comes from the fixed DOC_TYPES list (checked above), so it is safe in the column name
      const t = req.params.type;
      oldFile = app[`${t}_file`];
      db.prepare(
        `UPDATE admissions SET ${t}_file = ?, ${t}_name = ?, ${t}_size = ?, ${t}_uploaded_at = datetime('now'),
                updated_at = datetime('now')
          WHERE id = ?`
      ).run(file.filename, file.originalname.slice(0, 200), file.size, app.id);
    });
  } catch (err) {
    removeFile(file.filename);
    throw err;
  }
  removeFile(oldFile);
  res.status(201).json({ ok: true });
});

router.post('/submit', (req, res) => {
  tx(() => {
    const app = getApp(req.user.id);
    if (!editable(app)) fail(409, 'Your documents have already been submitted.');
    if (!app.phone || !app.address) fail(400, 'Please complete your phone and address first.');
    if (!app.major_id) fail(400, 'Please select a major first.');
    if (config.DOC_TYPES.some((t) => !app[`${t.type}_file`])) fail(400, 'Please upload all documents first.');
    db.prepare("UPDATE admissions SET status = 'review', note = '', updated_at = datetime('now') WHERE id = ?")
      .run(app.id);
  });
  res.json({ ok: true });
});

router.post('/pay', (req, res) => {
  const method = str((req.body || {}).method, 50, 'Method');
  if (!config.PAY_METHODS.includes(method)) fail(400, 'Please choose a valid payment method.');
  tx(() => {
    const app = getApp(req.user.id);
    const p = db.prepare('SELECT id, status FROM payments WHERE admission_id = ?').get(app.id);
    if (!p) fail(409, 'Your invoice is not available yet.');
    if (p.status !== 'pending' && p.status !== 'rejected') fail(409, 'This invoice has already been paid.');
    db.prepare("UPDATE payments SET method = ?, status = 'paid', paid_at = date('now') WHERE id = ?").run(method, p.id);
  });
  res.json({ ok: true });
});

router.post('/enrollments', (req, res) => {
  const scheduleId = id((req.body || {}).scheduleId);
  tx(() => {
    const app = getApp(req.user.id);
    const p = db.prepare('SELECT status FROM payments WHERE admission_id = ?').get(app.id);
    if (!p || p.status !== 'approved') fail(403, 'Please complete your payment first.');
    const s = db.prepare('SELECT id, major_id, quota, credits, day, start_time, end_time FROM schedules WHERE id = ?').get(scheduleId);
    if (!s || s.major_id !== app.major_id) fail(404, 'Class not found for your major.');
    const already = db
      .prepare("SELECT 1 FROM enrollments WHERE user_id = ? AND schedule_id = ? AND status <> 'rejected'")
      .get(req.user.id, scheduleId);
    if (already) fail(409, 'You are already enrolled in this class.');
    if (classSeatsTaken(scheduleId) >= s.quota) fail(409, 'Class is full.');
    const clash = studentClashes(req.user.id, s.day, s.start_time, s.end_time)[0];
    if (clash) fail(409, `Time clash with ${clash.course} (${clash.day} ${clash.start_time}-${clash.end_time}).`);
    const credits = studentCredits(req.user.id);
    if (credits + s.credits > config.MAX_CREDITS) {
      fail(409, `This would bring you to ${credits + s.credits} credits (SKS); the maximum is ${config.MAX_CREDITS}.`);
    }
    db.prepare('INSERT INTO enrollments (user_id, schedule_id) VALUES (?, ?)').run(req.user.id, scheduleId);
  });
  res.status(201).json({ ok: true });
});

// A student may cancel an enrollment while it is still waiting for admin verification.
router.delete('/enrollments/:id', (req, res) => {
  const enrId = id(req.params.id);
  tx(() => {
    const e = db.prepare('SELECT status FROM enrollments WHERE id = ? AND user_id = ?').get(enrId, req.user.id);
    if (!e) fail(404, 'Enrollment not found.');
    if (e.status !== 'pending') fail(409, 'Only enrollments waiting for verification can be cancelled.');
    db.prepare('DELETE FROM enrollments WHERE id = ?').run(enrId);
  });
  res.json({ ok: true });
});

module.exports = router;
