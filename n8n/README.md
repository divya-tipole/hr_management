# n8n automation for Smart HR

Import these workflows into your n8n server (**Workflows → Import from file**):

| File | Trigger | What it does |
| --- | --- | --- |
| `01-notifications.json` | Webhook (events from the backend) | Emails HR about new leave requests, payroll drafts, absentees and biometric imports. Emails employees their leave decision and payslip. |
| `02-daily-absentees.json` | Mon–Fri 23:00 | Marks everyone without attendance as Absent. Holidays and weekly offs are skipped by the backend. |
| `03-monthly-payroll.json` | 1st of each month, 09:00 | Creates or refreshes last month's payroll drafts from attendance and leave. |
| `04-document-reminders.json` | Monday 10:00 | Emails each employee the list of missing documents (CC to HR). |
| `05-biometric-upload.json` | n8n form | HR uploads the `attlog.dat` from the eSSL pendrive. Punches are imported into attendance. |

All schedules use the `Asia/Kolkata` time zone (workflow settings).

## 1. Backend settings

Add these to `Backend/.env` (or the `.env` used by docker compose) and restart the backend:

```dotenv
AUTOMATION_API_KEY=<long random string>
N8N_WEBHOOK_URL=https://<your-n8n>/webhook/smart-hr-events
N8N_WEBHOOK_SECRET=<another long random string>
```

- `AUTOMATION_API_KEY` turns on `/api/automation/*`. n8n must send it in the `X-API-Key` header.
- `N8N_WEBHOOK_URL` is the **Production URL** of the *Smart HR events* webhook node. It works after you activate workflow 01.
- The backend sends `N8N_WEBHOOK_SECRET` in the `X-Webhook-Secret` header. If the webhook call fails, the HR action still succeeds and the error is logged.

Generate a random value with:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## 2. Make the backend reachable from n8n

n8n runs on a different server, so it needs a URL for the backend. The app has **no login**, so expose **only** `/api/automation/` (reverse proxy rule, Cloudflare Tunnel, etc.). Keep the rest of the app on the office network.

Example nginx location:

```nginx
location /api/automation/ {
    proxy_pass http://127.0.0.1:5000;
    client_max_body_size 6m;
}
```

## 3. Credentials in n8n

Create these under **Credentials**, then open each imported node with a warning and select the credential:

| Credential type | Name | Values | Used by |
| --- | --- | --- | --- |
| Header Auth | Smart HR API key | Name `X-API-Key`, Value = `AUTOMATION_API_KEY` | HTTP Request nodes (02, 03, 04, 05) |
| Header Auth | Smart HR webhook secret | Name `X-Webhook-Secret`, Value = `N8N_WEBHOOK_SECRET` | *Smart HR events* webhook (01) |
| SMTP | Smart HR SMTP | Your mail server (for Gmail: `smtp.gmail.com`, port 465, SSL, app password) | All Send Email nodes |
| Basic Auth | Smart HR form login | Username and password for HR | Upload form (05) |

## 4. Replace placeholders

The workflows use the following placeholders. Change them in the nodes (or search and replace in the JSON before importing):

- `https://smart-hr.example.com`: the public backend URL from step 2.
- `hr@example.com`: the HR mailbox (the To/CC of HR emails and the sender).

Then **activate** all five workflows.

## eSSL biometric: daily routine

1. On each employee profile in Smart HR, set **Biometric device ID** to the user ID enrolled on the eSSL device. If it is left blank, the employee number (EMP0004 → `4`) is used.
2. On the device: **Menu → USB/Pendrive Manager → Download → Attendance Data**. This writes `attlog.dat` (some models write `<serial>_attlog.dat`) to the pendrive.
3. Upload the file using either option:
   - the n8n form (workflow 05, open its Production URL)
   - Smart HR → Attendance → **Import biometric file** (on the office network)
4. The first punch of the day becomes In time and the last punch becomes Out time. The office rules then set Present, Late mark, Early going or Half day.

Notes:
- Re-uploading the same or a cumulative file is safe, because duplicate punches are ignored.
- Days entered manually and approved leave are never overwritten by device data.
- If HR uploads after the 23:00 absentee run, an "Absent (System)" day is corrected by the punches.
- The HR email lists unknown device IDs, which are punches that do not match any employee.

Accepted formats:
- eSSL/ZKTeco `attlog.dat`: tab-separated `user_id  YYYY-MM-DD HH:MM:SS  ...`
- CSV/tab/semicolon: columns must be in order `ID, date time` or `ID, date, time`. Dates can be `YYYY-MM-DD` or `DD/MM/YYYY`. The header line is skipped automatically.

## API used by n8n

Every request must send the `X-API-Key` header.

| Method | Path | Body | Result |
| --- | --- | --- | --- |
| POST | `/api/automation/attendance/process` | `{ "date": "YYYY-MM-DD" }` (optional, default today) | `{ date, marked, absentees[], skipped }` |
| POST | `/api/automation/attendance/biometric` | raw file text (`text/plain`) | `{ lines_read, new_punches, days_updated, days_kept, unknown_ids[] }` |
| POST | `/api/automation/payroll/generate` | `{ "month": "YYYY-MM" }` (optional, default last month) | `{ month, generated, skipped_paid }` |
| GET | `/api/automation/documents/missing` | – | `[{ employee_code, first_name, email, personal_email, missing[] }]` |

Webhook events sent to n8n have the shape `{ event, occurred_at, data }`. The events are:
- `leave.requested`, `leave.approved`, `leave.rejected` (data is the leave)
- `payroll.generated`
- `payroll.paid` (data is the payroll record with the attendance summary)
- `attendance.absent_marked`
- `attendance.biometric_imported`
