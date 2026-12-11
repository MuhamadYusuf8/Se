// /api/documents/:admissionId/:type - download an uploaded document (its owner or an admin only)
const fs = require('fs');
const path = require('path');
const express = require('express');
const { db } = require('../db');
const config = require('../config');
const { fail, id } = require('../http');
const { requireLogin } = require('../auth');
const { filePath } = require('../uploads');

const router = express.Router();

const MIME = { '.pdf': 'application/pdf', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png' };

router.get('/:admissionId/:type', requireLogin, (req, res) => {
  const type = req.params.type;
  // Only the fixed document types are accepted, so the column name below is safe.
  if (!config.DOC_TYPES.some((t) => t.type === type)) fail(404, 'Document not found.');
  const doc = db
    .prepare(`SELECT user_id, ${type}_file AS file, ${type}_name AS name FROM admissions WHERE id = ?`)
    .get(id(req.params.admissionId));
  // Answer 404 (not 403) so others cannot tell which admissions exist
  if (!doc || !doc.file || (req.user.role !== 'admin' && doc.user_id !== req.user.id)) fail(404, 'Document not found.');

  const file = filePath(doc.file);
  if (!fs.existsSync(file)) fail(404, 'The file is missing on the server.');
  const mime = MIME[path.extname(doc.file).toLowerCase()] || 'application/octet-stream';
  res.download(file, doc.name || path.basename(doc.file), { headers: { 'Content-Type': mime } });
});

module.exports = router;
