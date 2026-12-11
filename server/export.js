// Database export: full SQL dumps (structure + data), like phpMyAdmin's or Supabase's export,
// plus a copy of the SQLite database file.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { db } = require('./db');

// Parents before children, so the INSERTs respect the foreign keys.
const TABLES = ['students', 'majors', 'lecturers', 'schedules', 'applications', 'documents', 'payments', 'enrollments', 'sessions'];
// Exported as structure only: login sessions are secrets and useless elsewhere.
const STRUCTURE_ONLY = new Set(['sessions']);

const MYSQL_SCHEMA = fs.readFileSync(path.join(__dirname, 'schema.mysql.sql'), 'utf8')
  .replace(/^--.*$/gm, '')
  .split(/;\s*$/m)
  .map((s) => s.trim())
  .filter(Boolean);

function stamp() {
  return new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

function rowCounts() {
  return TABLES.map((t) => ({ table: t, rows: db.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).get().n }));
}

function columns(table) {
  return db.prepare(`PRAGMA table_info("${table}")`).all().map((c) => c.name);
}

const sqliteValue = (v) => {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number' || typeof v === 'bigint') return String(v);
  if (v instanceof Uint8Array) return `X'${Buffer.from(v).toString('hex')}'`;
  return `'${String(v).replace(/'/g, "''")}'`;
};

const MYSQL_ESC = { '\0': '\\0', '\n': '\\n', '\r': '\\r', '\b': '\\b', '\t': '\\t', '\x1a': '\\Z', '\\': '\\\\', "'": "\\'", '"': '\\"' };
const mysqlValue = (v) => {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number' || typeof v === 'bigint') return String(v);
  if (v instanceof Uint8Array) return `0x${Buffer.from(v).toString('hex')}`;
  return `'${String(v).replace(/[\0\n\r\b\t\x1a\\'"]/g, (c) => MYSQL_ESC[c])}'`;
};

// INSERT statements for one table, 100 rows per statement (like phpMyAdmin).
function* inserts(table, quote, value) {
  if (STRUCTURE_ONLY.has(table)) return;
  const cols = columns(table);
  const rows = db.prepare(`SELECT * FROM "${table}" ORDER BY rowid`).all();
  if (!rows.length) return;
  const head = `INSERT INTO ${quote(table)} (${cols.map(quote).join(', ')}) VALUES`;
  for (let i = 0; i < rows.length; i += 100) {
    const chunk = rows.slice(i, i + 100).map((r) => `(${cols.map((c) => value(r[c])).join(', ')})`);
    yield `${head}\n${chunk.join(',\n')};`;
  }
}

function header(dialect) {
  const lines = [
    '-- ------------------------------------------------------------',
    '-- President University Admission - database export',
    `-- Format   : ${dialect}`,
    `-- Generated: ${stamp()}`,
    '-- Contents : full structure + data of every table',
    '--            (sessions: structure only, login tokens are not exported)',
    '--',
    '-- Rows per table:',
    ...rowCounts().map((c) => `--   ${c.table.padEnd(14)} ${STRUCTURE_ONLY.has(c.table) ? '(structure only)' : c.rows}`),
    '-- ------------------------------------------------------------',
    '',
  ];
  return lines.join('\n');
}

// SQLite dump: import with  sqlite3 new.db < file.sql  or DB Browser for SQLite > File > Import > Database from SQL file
function sqliteDump() {
  const out = [header('SQLite 3'), 'PRAGMA foreign_keys = OFF;', 'BEGIN TRANSACTION;', ''];
  const objects = db
    .prepare("SELECT type, name, tbl_name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'")
    .all();
  for (const t of TABLES) {
    const table = objects.find((o) => o.type === 'table' && o.name === t);
    out.push(`-- Table: ${t}`, `DROP TABLE IF EXISTS "${t}";`, `${table.sql};`);
    for (const ix of objects.filter((o) => o.type === 'index' && o.tbl_name === t)) out.push(`${ix.sql};`);
    out.push(...inserts(t, (n) => `"${n}"`, sqliteValue), '');
  }
  out.push('COMMIT;', 'PRAGMA foreign_keys = ON;', '');
  return out.join('\n');
}

// MySQL / MariaDB dump: import in phpMyAdmin (Import tab) or  mysql dbname < file.sql
function mysqlDump() {
  const q = (n) => `\`${n}\``;
  const out = [
    header('MySQL / MariaDB (phpMyAdmin compatible)'),
    'SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";',
    'SET time_zone = "+00:00";',
    'SET NAMES utf8mb4;',
    'SET FOREIGN_KEY_CHECKS = 0;',
    'START TRANSACTION;',
    '',
  ];
  for (const t of TABLES) {
    const create = MYSQL_SCHEMA.find((s) => s.startsWith(`CREATE TABLE ${q(t)}`));
    out.push(`-- Table: ${t}`, `DROP TABLE IF EXISTS ${q(t)};`, `${create};`);
    out.push(...inserts(t, q, mysqlValue), '');
  }
  out.push('SET FOREIGN_KEY_CHECKS = 1;', 'COMMIT;', '');
  return out.join('\n');
}

// A consistent copy of the live SQLite file (VACUUM INTO also folds in the WAL), returned as a temp path.
function sqliteFileCopy() {
  const tmp = path.join(os.tmpdir(), `pu-export-${crypto.randomBytes(8).toString('hex')}.db`);
  db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
  // Remove login sessions from the copy
  const { DatabaseSync } = require('node:sqlite');
  const copy = new DatabaseSync(tmp);
  try {
    copy.exec('DELETE FROM sessions; VACUUM;');
  } finally {
    copy.close();
  }
  return tmp;
}

module.exports = { rowCounts, sqliteDump, mysqlDump, sqliteFileCopy, TABLES };
