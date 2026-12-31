# Smart HR Management

A local HR management app with a React frontend and an Express + PostgreSQL backend. It includes n8n automation and eSSL biometric import.

| Module | What it does |
| --- | --- |
| Dashboard | Headcount, today's attendance, pending leave, monthly payroll, missing documents, late marks and early goings |
| Employees | Auto employee ID (EMP0001), job and personal details (DOB, gender, contacts, address, emergency contact, PAN, Aadhaar, bank, blood group, marital status), salary (Basic + HRA + other allowances), biometric device ID. PDF documents (Aadhaar, PAN, Resume, Education, Experience/relieving, Bank proof, Photo) are stored in the database and can be viewed from the profile. |
| Attendance | Daily register with In/Out time, Present, Half Day, Absent and Leave. Late marks and early goings are flagged. Holiday master, "mark absentees", eSSL file import, and a monthly view per employee (click a row). |
| Leave | Casual (5), Medical (18, auto-approved), Paid (5) and Maternity (182 days, female only). Shows the yearly balance. Days beyond the balance become leave without pay (LWP). |
| Payroll | One-click monthly generation from attendance. Per-employee breakdown (click a row) shows present/absent/leave days and the deduction calculation. Mark paid locks the record. |

## Office rules

Defined in `Backend/rules.js`.

- Office time is 10:00–18:30. Lunch is 13:30–14:30. Saturday and Sunday are weekly offs, and holidays come from the holiday master.
- **Late mark**: In after 10:30 (30 min grace). Every late mark is a **half day**.
- **Early going**: Out between 17:30 and 18:30. This is a flag only, with no deduction. Leaving before 17:30 is a half day.
- **Half day types**:
  - Before Lunch: out by 14:30.
  - After Lunch: in from 13:30.
  - Late Mark.
  - Left Early.
- **Salary**: per-day salary = gross ÷ days in the month.
  - Deductions: Absent = 1 day, Half day = 0.5, LWP = 1. Paid leave, weekly offs and holidays are not deducted.
  - An unmarked past working day counts as Absent.
- **Leave year** is the calendar year, with no carry-forward. Casual, Medical and Paid leave count working days only. Maternity counts calendar days.

## Run locally

Requires Node.js 22.9+. Run the backend and frontend in two terminals from the workspace root.

Terminal 1, backend and local sample database:
```powershell
cd Backend
npm.cmd ci
npm.cmd run db:seed
npm.cmd run dev
```

Terminal 2, React frontend:
```powershell
cd Frontend
npm.cmd ci
npm.cmd run dev
```

Open [http://127.0.0.1:5173/](http://127.0.0.1:5173/). Vite proxies `/api` requests to the backend on port 5000. The database check is at [http://127.0.0.1:5000/db-health](http://127.0.0.1:5000/db-health).

The seed command stores fictional sample data in an embedded PostgreSQL database at `Backend/.demo-db`:
- 4 employees with salary details
- holidays
- leave requests
- attendance for this and last month

Documents and payroll start empty.

Stop the backend before seeding again. To start fresh (required after a schema change), stop the backend, delete `Backend/.demo-db`, and seed again.

Run `npm.cmd test` from `Backend` to verify the API. To serve the production frontend from the backend, run `npm.cmd run build` in `Frontend`, then start the backend and open [http://127.0.0.1:5000/](http://127.0.0.1:5000/).

Optional settings go in `Backend/.env` (see `.env.example`): database connection, `AUTOMATION_API_KEY`, `N8N_WEBHOOK_URL`, `N8N_WEBHOOK_SECRET`. Dates use the server's local time zone, so run the backend in IST (`TZ=Asia/Kolkata`).

## eSSL biometric and n8n

- **Biometric**: set each employee's *Biometric device ID*. Copy `attlog.dat` from the device using a pendrive, then upload it in Attendance → **Import biometric file** (or the n8n form). The first and last punch of each day become In and Out.
- **n8n** (separate server): importable workflows are in [n8n/](n8n/). They cover:
  - email notifications for leave, payroll, absentees and imports
  - daily absentee marking
  - monthly payroll generation
  - missing-document reminders
  - biometric upload

  See [n8n/README.md](n8n/README.md) for setup.

## API

All endpoints are under `/api`:

- Employees and documents:
  - `GET|POST /employees`, `GET|PUT|DELETE /employees/:id` (`GET /:id` includes documents)
  - `POST /employees/:id/documents?type=Resume` (body: raw PDF, `Content-Type: application/pdf`, max 5 MB)
  - `GET /documents/:id/file`, `DELETE /documents/:id`, `GET /documents/missing`
- Attendance and holidays:
  - `GET /attendance?date=YYYY-MM-DD`
  - `GET /attendance/monthly?employee_id=1&month=YYYY-MM`
  - `PUT /attendance` (upsert; status `Auto` derives it from In/Out)
  - `DELETE /attendance/:id`
  - `POST /attendance/process` `{date}` marks absentees
  - `POST /attendance/biometric` (body: file text)
  - `GET /holidays?year=YYYY`, `POST /holidays`, `DELETE /holidays/:id`
- Leaves:
  - `GET /leaves?status=Pending`
  - `GET /leaves/balances?employee_id=1&year=YYYY`
  - `POST /leaves`
  - `PATCH /leaves/:id/decision` with `{ "status": "Approved" | "Rejected", "comment": "..." }`
- Payroll:
  - `GET /payroll?month=YYYY-MM`
  - `GET /payroll/breakdown?employee_id=1&month=YYYY-MM`
  - `POST /payroll/generate` `{month}`
  - `PUT /payroll` (draft with other deductions)
  - `PATCH /payroll/:id/pay`
  - `DELETE /payroll/:id` (drafts only)
- Dashboard: `GET /dashboard?date=YYYY-MM-DD&month=YYYY-MM`
- n8n only: `/automation/*` (requires the `X-API-Key` header, see [n8n/README.md](n8n/README.md))

## Run with Docker

Start Docker (Rancher Desktop or Docker Desktop), then from the workspace root:
```powershell
Copy-Item .env.example .env   # then set POSTGRES_PASSWORD (and the n8n values if used)
docker compose up --build
```

This starts PostgreSQL 17 and the app at [http://127.0.0.1:5000/](http://127.0.0.1:5000/). The schema and sample data load on first start. Data is kept in the `hr-data` volume.

**After this update the schema changed.** Run `docker compose down -v` once to remove the old volume, then start again.

## Use another PostgreSQL database

Apply `Backend/schema.sql` (and optionally `Backend/demo.sql`) to a separate development database. Then set either `DATABASE_URL` or `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` in `Backend/.env` and run `npm.cmd run dev`. The app uses its own `smart_hr` schema, not the existing EC2 application's tables. `npm run db:seed` always targets the embedded demo database.

This app has no login. Do not expose it publicly. For n8n, expose only `/api/automation/`. Add access control before entering real HR data.
