# Smart HR Management

A local HR management app with a React frontend and an Express + PostgreSQL backend.

| Module | What it does |
| --- | --- |
| Dashboard | Headcount, today's attendance, pending leave, monthly payroll, department breakdown |
| Employees | Search, add, edit, delete employee profiles |
| Attendance | Daily register with check-in/out, statuses (Present, Remote, Half Day, Absent, On Leave), bulk "mark unmarked present" |
| Leave | Request leave, overlap check, approve/reject with comments (approval history); approved leave is added to attendance automatically |
| Payroll | Monthly salary drafts (basic + allowances − deductions), live net preview, mark paid (paid records are locked) |

Authentication, documents, performance reviews, training, and biometric logs are not implemented yet.

## Run locally

Requires Node.js 22.9+. Run the backend and frontend in two terminals from the workspace root.

Terminal 1 — backend and local sample database:
```powershell
cd Backend
npm.cmd ci
npm.cmd run db:seed
npm.cmd run dev
```

The backend `dev` script restarts automatically when backend code changes. Use `npm.cmd start` for a normal run without file watching.

Terminal 2 — React frontend:
```powershell
cd Frontend
npm.cmd ci
npm.cmd run dev
```

Open [http://127.0.0.1:5173/](http://127.0.0.1:5173/). Vite proxies `/api` requests to the backend on port 5000. The database check is at [http://127.0.0.1:5000/db-health](http://127.0.0.1:5000/db-health).

The seed command stores fictional sample data (4 employees, attendance, leave requests, payroll for this and last month) in an embedded PostgreSQL database at `Backend/.demo-db`. No Docker or EC2 connection is needed. Stop the backend before seeding again. Reseeding only adds missing sample records; normal restarts keep your changes. To start fresh, stop the backend, delete `Backend/.demo-db`, and seed again.

Run `npm.cmd test` from `Backend` to verify the API.

To serve the production frontend from the backend, run `npm.cmd run build` in `Frontend`, then start the backend and open [http://127.0.0.1:5000/](http://127.0.0.1:5000/).

## API

All endpoints are under `/api`:

- `GET|POST /employees`, `GET|PUT|DELETE /employees/:id`
- `GET /attendance?date=YYYY-MM-DD`, `PUT /attendance` (upsert per employee and date), `DELETE /attendance/:id`
- `GET /leaves?status=Pending`, `POST /leaves`, `PATCH /leaves/:id/decision` with `{ "status": "Approved" | "Rejected", "comment": "..." }`
- `GET /payroll?month=YYYY-MM`, `PUT /payroll` (upsert draft), `PATCH /payroll/:id/pay`, `DELETE /payroll/:id` (drafts only)
- `GET /dashboard?date=YYYY-MM-DD&month=YYYY-MM`

## Run with Docker

Start Docker (Rancher Desktop or Docker Desktop), then from the workspace root:
```powershell
Copy-Item .env.example .env   # then set a strong POSTGRES_PASSWORD
docker compose up --build
```

This starts PostgreSQL 17 (schema and sample data load on first start) and the app at [http://127.0.0.1:5000/](http://127.0.0.1:5000/). Data is kept in the `hr-data` volume; `docker compose down -v` removes it.

## Use another PostgreSQL database

Apply `Backend/schema.sql` (and optionally `Backend/demo.sql`) to a separate development database. Then set either `DATABASE_URL` or `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` in `Backend/.env` and run `npm.cmd run dev`. The app uses its own `smart_hr` schema, not the existing EC2 application's tables. `npm run db:seed` always targets the embedded demo database.

This is a local development app without login: do not expose it publicly or enter real HR data until access controls are in place.
