// File upload handling: size/type limits, random file names, and a content check.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const config = require('./config');
const { HttpError } = require('./http');

fs.mkdirSync(config.UPLOAD_DIR, { recursive: true });

const ALLOWED = {
  '.pdf': ['application/pdf'],
  '.jpg': ['image/jpeg'],
  '.jpeg': ['image/jpeg'],
  '.png': ['image/png'],
};

const upload = multer({
  storage: multer.diskStorage({
    destination: config.UPLOAD_DIR,
    // never use the user's file name on disk
    filename: (req, file, cb) =>
      cb(null, crypto.randomBytes(16).toString('hex') + path.extname(file.originalname).toLowerCase()),
  }),
  limits: { fileSize: config.MAX_UPLOAD_BYTES, files: 1, fields: 0 },
  fileFilter: (req, file, cb) => {
    const mimes = ALLOWED[path.extname(file.originalname).toLowerCase()];
    if (!mimes || !mimes.includes(file.mimetype)) {
      return cb(new HttpError(400, 'Only PDF, JPG or PNG files are allowed.'));
    }
    cb(null, true);
  },
});

// Checks the first bytes of the saved file really are a PDF / JPEG / PNG.
function looksValid(filePath, mime) {
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.alloc(8);
  try {
    fs.readSync(fd, buf, 0, 8, 0);
  } finally {
    fs.closeSync(fd);
  }
  if (mime === 'application/pdf') return buf.subarray(0, 4).toString('latin1') === '%PDF';
  if (mime === 'image/jpeg') return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (mime === 'image/png') return buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  return false;
}

function removeFile(storedName) {
  if (!storedName) return;
  fs.rm(path.join(config.UPLOAD_DIR, path.basename(storedName)), { force: true }, () => {});
}

const filePath = (storedName) => path.join(config.UPLOAD_DIR, path.basename(storedName));

module.exports = { upload, looksValid, removeFile, filePath };
