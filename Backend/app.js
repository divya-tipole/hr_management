import { fileURLToPath } from 'node:url';
import express from 'express';
import { attendanceRoutes, holidayRoutes } from './routes/attendance.js';
import { automationRoutes } from './routes/automation.js';
import { dashboardRoutes } from './routes/dashboard.js';
import { documentRoutes, employeeRoutes } from './routes/employees.js';
import { leaveRoutes } from './routes/leaves.js';
import { payrollRoutes } from './routes/payroll.js';
import { HttpError } from './validation.js';
import { createNotifier } from './webhooks.js';

const frontend = fileURLToPath(new URL('../Frontend/dist/', import.meta.url));

const duplicates = [
  [/email/i, 'That email address already belongs to an employee.'],
  [/pan_number/i, 'That PAN number already belongs to an employee.'],
  [/aadhaar/i, 'That Aadhaar number already belongs to an employee.'],
  [/biometric_id/i, 'That biometric ID is already assigned to another employee.'],
  [/holiday/i, 'A holiday already exists on that date.'],
];

function errorResponse(error) {
  if (error instanceof HttpError) return [error.status, error.message];
  if (error.type === 'entity.parse.failed') return [400, 'Invalid JSON body.'];
  if (error.type === 'entity.too.large') {
    return [413, error.limit >= 1024 * 1024
      ? `File is too large. The limit is ${Math.round(error.limit / (1024 * 1024))} MB.`
      : 'Request body is too large.'];
  }
  switch (error.code) {
    case '23505': {
      const detail = `${error.constraint ?? ''} ${error.detail ?? ''} ${error.message}`;
      return [409, duplicates.find(([pattern]) => pattern.test(detail))?.[1] ?? 'A matching record already exists.'];
    }
    case '23503': return [400, 'The selected employee does not exist.'];
    case '23514': return [400, 'One or more values are not allowed.'];
    case '42P01': return [503, 'HR tables are missing. Apply Backend/schema.sql to this database.'];
    default: return undefined;
  }
}

export function createApp(db, {
  notify = createNotifier(),
  automationKey = process.env.AUTOMATION_API_KEY,
} = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use('/api', express.json({ limit: '8kb' }), (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  app.get('/db-health', async (_req, res) => {
    try {
      const { rows } = await db.query('SELECT NOW() AS time');
      res.json({ status: 'Database connected', time: rows[0].time });
    } catch (error) {
      console.error('Database health check failed:', error.message);
      res.status(503).json({ status: 'Database connection failed' });
    }
  });

  app.use('/api/dashboard', dashboardRoutes(db));
  app.use('/api/employees', employeeRoutes(db));
  app.use('/api/documents', documentRoutes(db));
  app.use('/api/attendance', attendanceRoutes(db, notify));
  app.use('/api/holidays', holidayRoutes(db));
  app.use('/api/leaves', leaveRoutes(db, notify));
  app.use('/api/payroll', payrollRoutes(db, notify));
  app.use('/api/automation', automationRoutes(db, notify, automationKey));
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Endpoint not found.' }));
  app.use(express.static(frontend));
  app.get('/', (_req, res) => {
    res.sendFile(fileURLToPath(new URL('../Frontend/dist/index.html', import.meta.url)));
  });

  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    const known = errorResponse(error);
    if (known) return res.status(known[0]).json({ error: known[1] });
    console.error('Request failed:', error.message);
    res.status(500).json({ error: 'Request failed. Check the backend logs.' });
  });

  return app;
}
