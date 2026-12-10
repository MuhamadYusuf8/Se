// /api/documents/:id - download an uploaded file (its owner or an admin only)
const fs = require('fs');
const express = require('express');
const { db } = require('../db');
const { fail, id } = require('../http');
const { requireLogin } = require('../auth');
const { filePath } = require('../uploads');

const router = express.Router();

router.get('/:id', requireLogin, (req, res) => {
  const doc = db
    .prepare(
      `SELECT d.original_name, d.stored_name, d.mime, a.user_id
         FROM documents d JOIN applications a ON a.id = d.application_id
        WHERE d.id = ?`
    )
    .get(id(req.params.id));
  // Answer 404 (not 403) so others cannot tell which document ids exist
  if (!doc || (req.user.role !== 'admin' && doc.user_id !== req.user.id)) fail(404, 'Document not found.');

  const file = filePath(doc.stored_name);
  if (!fs.existsSync(file)) fail(404, 'The file is missing on the server.');
  res.download(file, doc.original_name, { headers: { 'Content-Type': doc.mime } });
});

module.exports = router;
