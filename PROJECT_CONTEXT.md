# Smart HR: project context

Start here for change requests. Use the module map to open only the relevant page, API route, and tests. See the [README](README.md) for setup and the full API list, and [n8n/README.md](n8n/README.md) for automation. Verify current code when changing behavior, and update this guide when the architecture or business rules change.

## How it fits together

- **Frontend:** JavaScript, React 19, and Vite.
  - [main.jsx](Frontend/src/main.jsx) boots [App.jsx](Frontend/src/App.jsx), which owns the sidebar, hash navigation (`#dashboard`, `#employees`, `#attendance`, `#leave`, `#payroll`) and toasts. Pages own their own form, filter and dialog state.
  - [ui.jsx](Frontend/src/components/ui.jsx): `useLoader`, `FormModal` (`wide` prop), `DetailModal`, `DetailList`, `StatusBadge`, icons, table states.
  - [register.jsx](Frontend/src/components/register.jsx): shared monthly-register widgets (`SummaryGrid`, `LeaveBalances`, `DayTable`, `LeaveList`, `SalaryCalculation`). Attendance and Payroll both use them.
  - [api.js](Frontend/src/api.js): `api()` for JSON, `upload()` for raw file bodies, `documentUrl()`, plus date and INR formatting.
  - [styles.css](Frontend/src/styles.css): all styles.
- **Backend:** Express 5.
  - [server.js](Backend/server.js) opens the database and starts the server.
  - [app.js](Backend/app.js) wires the routes, `/db-health`, static files from `Frontend/dist`, and JSON errors (`{ error }`).
  - **Business rules:** pure functions in [rules.js](Backend/rules.js).
  - **Multi-table logic:** [services.js](Backend/services.js).
  - **Request validation:** [validation.js](Backend/validation.js).
  - **Event notifications to n8n:** [webhooks.js](Backend/webhooks.js).
  - **eSSL log parser:** [biometric.js](Backend/biometric.js).
- **Data:**
  - [schema.sql](Backend/schema.sql) defines the `smart_hr` schema.
  - [database.js](Backend/database.js) uses PGlite (`Backend/.demo-db`) unless `DATABASE_URL` or `DB_HOST` is set.
  - [seed.js](Backend/seed.js) and [demo.sql](Backend/demo.sql) load the fictional demo data.
  - PGlite quirks: jsonb comes back as an object, `array_agg` as a JS array, and bytea as a `Uint8Array`.

## Business rules

All in [rules.js](Backend/rules.js); change them there.

**Timing**
- Office time is 10:00–18:30, with 30 minutes of grace. Lunch is 13:30–14:30.
- Weekly offs are Saturday and Sunday. Holidays come from the `holidays` table.

**Punches (`evaluatePunches`)**
- **Late:** in after 10:30. Every late mark is a half day.
- **Early going:** out at 17:30 or later but before 18:30. This is a flag only.
- **Half day:**
  - in at 13:30 or later → After Lunch
  - out at 14:30 or earlier → Before Lunch
  - otherwise, late → Late Mark
  - otherwise, out before 17:30 → Left Early

  Leaving more than 1 hour early being a half day is an assumption.
- Attendance status `Auto` derives the status from In/Out.

**Leave (`leavePolicies`)**
- Casual 5, Medical 18 (no approval, auto-approved on create), Paid 5. These count working days.
- Maternity is 182 calendar days, female employees only, and needs approval.
- The leave year is the calendar year, with no carry-forward. Days beyond the balance become LWP (`paid_days` / `lwp_days`).
- Approval fills empty or Absent days only. Each day stores `leave_type` and `leave_paid`.

**Monthly register and salary (`monthlyRegister`, `salaryCalculation`)**
- An unmarked past working day counts as Absent.
- Deduction days: Absent and LWP = 1, Half Day = 0.5, before joining = 1. Weekly offs, holidays and paid leave = 0.
- Per-day salary = gross ÷ days in the month. Net = gross − attendance deduction − other deductions.

**Documents (`documentTypes`)**
- 7 required types. PDF only (checked by the `%PDF-` header), max 5 MB.
- Stored as bytea in `employee_documents`. Several files per type are allowed.

**Employee code**
- `EMP` + a 4-digit id (`employeeCode()` SQL helper). It is not stored.
- `biometric_id` defaults to the id, and leading zeros are ignored when matching.

## Module map

| Feature | Frontend | Backend | Current behavior to preserve |
| --- | --- | --- | --- |
| Dashboard | [Dashboard.jsx](Frontend/src/pages/Dashboard.jsx) | [dashboard.js](Backend/routes/dashboard.js) | Headcount, today's statuses (Present, Half Day, Absent, Leave), pending leave, payroll totals, missing documents, late and early counts. |
| Employees | [Employees.jsx](Frontend/src/pages/Employees.jsx) | [employees.js](Backend/routes/employees.js) | Click a row for the detail modal with documents (upload, view, delete). Edit loads the full detail first. Emails, PAN, Aadhaar and biometric ID are unique. Delete cascades to all related records. |
| Attendance | [Attendance.jsx](Frontend/src/pages/Attendance.jsx) | [attendance.js](Backend/routes/attendance.js) (also holidays) | One row per employee per date. Leave rows cannot be edited. "Mark unmarked present" uses 10:00–18:30. "Mark absentees" calls `/attendance/process`. Biometric import never overwrites Manual or Leave rows. Click an employee for the monthly modal. |
| Leave | [Leaves.jsx](Frontend/src/pages/Leaves.jsx) | [leaves.js](Backend/routes/leaves.js) | Shows balances for the chosen employee. Maternity is hidden for non-female employees. Requests cannot overlap non-rejected ones. Decisions apply to Pending only and are stored in history. |
| Payroll | [Payroll.jsx](Frontend/src/pages/Payroll.jsx) | [payroll.js](Backend/routes/payroll.js) | Generate builds drafts for all employees. A draft is recalculated from attendance on save and on pay. Paid records are frozen (409) and keep a `summary` jsonb snapshot. Click a row for the breakdown. |
| Automation | [n8n/](n8n/) workflows | [automation.js](Backend/routes/automation.js) | `/api/automation/*` needs the `X-API-Key` header equal to `AUTOMATION_API_KEY`. It returns 503 if the key is unset. Events go to `N8N_WEBHOOK_URL` with `X-Webhook-Secret`. |

**Webhook events**
- Leave: `leave.requested`, `leave.approved`, `leave.rejected`
- Payroll: `payroll.generated`, `payroll.paid`
- Attendance: `attendance.absent_marked`, `attendance.biometric_imported`

The payload is `{ event, occurred_at, data }`. The email templates in [01-notifications.json](n8n/01-notifications.json) read `data` fields, so update them if payloads change. The workflow JSONs were generated by a script, so edit them in n8n and re-export.

## Change checklist

**UI and layout**
- Start with the page.
- Reuse `ui.jsx`, `register.jsx` and existing CSS classes before adding new patterns.

**Fields, statuses and API**
- Check the UI payload, `validation.js`, route SQL, `schema.sql` constraints, `rules.js`, and dashboard and n8n consumers.
- Wire formats: dates are `YYYY-MM-DD`, months are `YYYY-MM`, times are `HH:mm`.
- The backend `today()` uses the server's local time. Run it in IST (`TZ=Asia/Kolkata` in docker compose).

**Schema**
- There is no migration runner. For the demo DB, delete `Backend/.demo-db` and run `npm.cmd run db:seed`.
- For Docker, run `docker compose down -v`.
- Plan a migration before touching real data.

**Verify**
- Run `npm.cmd test` in [Backend](Backend). [app.test.js](Backend/app.test.js) uses in-memory PGlite and covers rules, employees and documents, attendance and biometric, leave, payroll and automation.
- For UI changes, run `npm.cmd run build` in [Frontend](Frontend).

**Local wiring**
- Vite runs on `127.0.0.1:5173` and proxies `/api` and `/db-health` to Express on `127.0.0.1:5000`.
- Express serves the production build.
- [docker-compose.yml](docker-compose.yml) runs the app with PostgreSQL 17.
- Node v25 on this machine; use `npm.cmd` in PowerShell.

**Scope:** There is no login. Only `/api/automation/` may be exposed (for n8n). Do not expose the app publicly or enter real HR data until access controls exist.
