import { createHash, timingSafeEqual } from 'node:crypto';
import express from 'express';
import {
  generatePayroll, importBiometric, missingDocuments, processAbsences,
} from '../services.js';
import { HttpError, isoDate, payMonth, today } from '../validation.js';
import { biometricBody } from './attendance.js';

const digest = (value) => createHash('sha256').update(value).digest();

function previousMonth() {
  const [year, month] = today().slice(0, 7).split('-').map(Number);
  return month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, '0')}`;
}

/** Endpoints for n8n. Every request must send the X-API-Key header matching AUTOMATION_API_KEY. */
export function automationRoutes(db, notify, key) {
  const router = express.Router();

  router.use((req, _res, next) => {
    if (!key) throw new HttpError(503, 'Automation API is disabled. Set AUTOMATION_API_KEY on the backend.');
    if (!timingSafeEqual(digest(req.get('x-api-key') ?? ''), digest(key))) {
      throw new HttpError(401, 'Invalid or missing X-API-Key header.');
    }
    next();
  });

  router.post('/attendance/process', async (req, res) => {
    const result = await processAbsences(db, isoDate(req.body?.date ?? today(), 'Date'));
    if (result.marked) notify('attendance.absent_marked', result);
    res.json(result);
  });

  router.post('/attendance/biometric', biometricBody, async (req, res) => {
    const result = await importBiometric(db, req.body);
    notify('attendance.biometric_imported', result);
    res.json(result);
  });

  router.post('/payroll/generate', async (req, res) => {
    const month = payMonth(req.body?.month ?? previousMonth()).slice(0, 7);
    const result = await generatePayroll(db, month);
    notify('payroll.generated', result);
    res.json(result);
  });

  router.get('/documents/missing', async (_req, res) => {
    res.json(await missingDocuments(db));
  });

  return router;
}
