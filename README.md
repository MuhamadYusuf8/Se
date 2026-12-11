# President University – New Student Admission System
Web app with a **Node.js + Express** backend and a **SQLite** database.
The frontend (HTML/CSS/JS) is in `public/` and talks to the backend through a JSON API at `/api`.

## Requirements
- Node.js **22.5 or newer** (SQLite is built into Node, no database server to install)

## Run
```
npm install      # once
npm start        # http://localhost:3000
```
`npm run dev` restarts automatically when you edit server files.
`npm run reset-db` deletes the database and uploaded files (stop the server first); the next start creates fresh demo data.

> Opening `index.html` directly (double-click) no longer works: the pages need the server.

## Deploy to Railway
1. On https://railway.com: **New Project → Deploy from GitHub repo** → choose this repository.
2. Open the service → **Variables** → add `ADMIN_PASSWORD` (at least 8 characters). Optionally `ADMIN_EMAIL`.
   The server will not start in production without it, so the admin account never uses the demo password.
3. Right-click the service (or Command palette) → **Attach Volume**, mount path `/data`.
   The database and uploaded files are stored on this volume, so they survive redeploys.
   Without a volume, all data is lost on every deploy (the log shows a warning).
4. **Settings → Networking → Generate Domain** to get a public `https://….up.railway.app` address.

Railway reads `railway.json` (start command, health check at `/api/health`). Every push to `main` redeploys automatically.

| Variable | Needed | Meaning |
|---|---|---|
| `ADMIN_PASSWORD` | yes, before first start | password for the admin account created on first start |
| `ADMIN_EMAIL` | no | admin login email (default `admin@pu.ac.id`) |
| `STORAGE_DIR` | no | folder for database + uploads; on Railway the volume path is used automatically |
| `PORT` | no | set by Railway |

## Demo accounts
- Admin: `admin@pu.ac.id` / `admin123` (set `ADMIN_EMAIL` / `ADMIN_PASSWORD` before the first start to change it)
- Applicant: click Register on the login page.

## Flow
Register → Login → Profile → Major → Upload documents → Submit → (Admin) Verify or Request revision → Pay → (Admin) Approve/Reject → Search Major / Search Lecturer → Enroll classes → (Admin) Verify enrollment → My Schedule.

Before students can enroll, the admin sets up **Lecturers** and **Schedules** (classes per major, with day, start/end time, room, credits and quota).

Enrollment rules: only classes of the student's major; class not full; no time clash with the student's other classes; at most 24 credits (SKS, change with `MAX_CREDITS`). A student can cancel an enrollment while it is still pending.

Schedule rules: a lecturer cannot teach two classes at the same time, a room cannot hold two classes at the same time, end time after start time. A lecturer with classes, a class with enrolled students, or a major with classes cannot be deleted.

## Structure
```
public/              frontend (index.html, applicant.html, admin.html, css/, js/)
server/
  server.js          entry point: API + static files + error handling
  config.js          settings (port, paths, document types, payment methods)
  schema.sql         database tables
  db.js              opens SQLite, creates tables, seeds demo data
  security.js        password hashing (scrypt) and session tokens
  auth.js            login sessions (httpOnly cookie), role checks, login rate limit
  uploads.js         file upload rules (PDF/JPG/PNG, max 5 MB, content check)
  routes/auth.js     /api/auth/*
  routes/student.js  /api/student/*
  routes/admin.js    /api/admin/* (admissions, payments, enrollments, majors, export)
  routes/academic.js /api/admin/lecturers, /api/admin/schedules
  routes/documents.js /api/documents/:admissionId/:type (download)
  export.js          database export (SQL dumps, .db copy)
  schema.mysql.sql   MySQL version of the tables, for the export
  reset.js           npm run reset-db
data/pu.db           the database (created on first start)
uploads/             uploaded files (created on first start)
```

## Database export
Admin page → **Database** tab → three downloads, each with the full structure and all data (login sessions left out):
- **SQL – MySQL / MariaDB**: import in phpMyAdmin (XAMPP): create a database, then *Import* this file.
- **SQL – SQLite**: plain SQL text in the app's own format.
- **SQLite database file (.db)**: open with DB Browser for SQLite.

The MySQL table definitions are in `server/schema.mysql.sql`.

## Database tables
`students`, `sessions`, `majors`, `lecturers`, `schedules`, `admissions`, `payments`, `enrollments` — see `server/schema.sql`.

`admissions` also holds the four uploaded documents: for each type (`id_card`, `hs_certificate`, `report_card`, `photo`) the columns `<type>_file` (file name in `uploads/`), `<type>_name` (original name), `<type>_size` and `<type>_uploaded_at`.

Older databases are upgraded automatically on start (users → students, applications → admissions, documents merged into admissions, new lecturer/schedule columns).

## API
| Method | Path | Who | Purpose |
|---|---|---|---|
| POST | /api/auth/register | anyone | create applicant account |
| POST | /api/auth/login, /api/auth/logout | anyone | start / end session |
| GET | /api/auth/me | anyone | current user or null |
| GET | /api/student | student | whole dashboard state |
| PUT | /api/student/profile | student | name, phone, address |
| PUT | /api/student/major | student | choose major (locked after submit, quota enforced) |
| POST | /api/student/documents/:type | student | upload `file` (id_card, hs_certificate, report_card, photo) |
| POST | /api/student/submit | student | send documents for verification |
| POST | /api/student/pay | student | pay invoice |
| POST | /api/student/enrollments | student | enroll in a class |
| GET | /api/documents/:admissionId/:type | owner or admin | download a document |
| GET | /api/admin/admissions, payments, enrollments, majors | admin | lists |
| POST | /api/admin/admissions/:id/verify, /revise | admin | verify (creates invoice) or send back |
| POST | /api/admin/payments/:id/status | admin | approved / rejected |
| POST | /api/admin/enrollments/:id/status | admin | confirmed / rejected |
| POST, DELETE | /api/admin/majors[/:id] | admin | add / delete major |
| PUT, DELETE | /api/admin/admissions/:id | admin | edit applicant + application / delete applicant completely |
| PUT, DELETE | /api/admin/payments/:id | admin | edit invoice / delete invoice (application returns to review) |
| PUT, DELETE | /api/admin/enrollments/:id | admin | edit class + status / delete enrollment |
| PUT | /api/admin/majors/:id | admin | edit major (quota not below current applicants) |
| GET, POST | /api/admin/lecturers | admin | list / add lecturer |
| PUT, DELETE | /api/admin/lecturers/:id | admin | edit / delete lecturer |
| GET, POST | /api/admin/schedules | admin | list / add class (clash checks) |
| PUT, DELETE | /api/admin/schedules/:id | admin | edit / delete class |
| DELETE | /api/student/enrollments/:id | student | cancel a pending enrollment |
| GET | /api/admin/database | admin | row count per table |
| GET | /api/admin/database/export/mysql, sqlite, db | admin | download database export |

## Not yet included
Real payment gateway, email notifications, HTTPS setup for deployment.
