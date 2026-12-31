import express from 'express';
import { evaluatePunches } from '../rules.js';
import {
  attendanceSelect, employeeSummary, importBiometric, leaveBalances, monthlyAttendance, processAbsences,
} from '../services.js';
import {
  choice, clockTime, found, HttpError, idParam, isoDate, optionalText, payMonth, queryValue, recordId,
  today,
} from '../validation.js';

const requestedStatuses = ['Auto', 'Present', 'Half Day', 'Absent'];
const manualHalfDays = ['Before Lunch', 'After Lunch'];
export const biometricBody = express.text({
  type: ['text/plain', 'text/csv', 'application/octet-stream'], limit: '5mb',
});

function attendanceValues(body) {
  const requested = body.status ? choice(body.status, 'Status', requestedStatuses) : 'Auto';
  const empty = { check_in: null, check_out: null, late_mark: false, early_going: false, half_day_type: null };
  if (requested === 'Absent') return { ...empty, status: 'Absent' };

  const checkIn = clockTime(body.check_in, 'In time');
  const checkOut = clockTime(body.check_out, 'Out time');
  if (checkOut && !checkIn) throw new HttpError(400, 'Add an in time before the out time.');
  if (checkOut && checkOut <= checkIn) throw new HttpError(400, 'Out time must be after in time.');
  if (!checkIn) {
    if (requested === 'Present') return { ...empty, status: 'Present' };
    if (requested === 'Half Day') {
      return { ...empty, status: 'Half Day', half_day_type: choice(body.half_day_type, 'Half day', manualHalfDays) };
    }
    throw new HttpError(400, 'Enter an in time, or mark the employee absent.');
  }
  const evaluated = evaluatePunches(checkIn, checkOut);
  const values = { ...evaluated, check_in: checkIn, check_out: checkOut };
  if (requested === 'Half Day' && evaluated.status === 'Present') {
    return { ...values, status: 'Half Day', half_day_type: choice(body.half_day_type, 'Half day', manualHalfDays) };
  }
  return values;
}

export function attendanceRoutes(db, notify) {
  const router = express.Router();
  router.param('id', idParam('attendance ID'));

  router.get('/', async (req, res) => {
    const date = isoDate(queryValue(req, 'date') ?? today(), 'Date');
    const { rows } = await db.query(
      `${attendanceSelect} WHERE a.attendance_date = $1 ORDER BY e.last_name, e.first_name, e.id`, [date],
    );
    res.json(rows);
  });

  router.get('/monthly', async (req, res) => {
    const employee = await employeeSummary(db, recordId(queryValue(req, 'employee_id'), 'employee'));
    const month = payMonth(queryValue(req, 'month') ?? today().slice(0, 7)).slice(0, 7);
    const [register, balances] = await Promise.all([
      monthlyAttendance(db, employee, month),
      leaveBalances(db, employee, Number(month.slice(0, 4))),
    ]);
    res.json({ employee, month, ...register, balances });
  });

  router.put('/', async (req, res) => {
    const body = req.body ?? {};
    const employee = await employeeSummary(db, recordId(body.employee_id, 'employee'));
    const date = isoDate(body.attendance_date, 'Attendance date');
    if (date < employee.date_of_joining) throw new HttpError(400, 'This date is before the employee joined.');
    const values = attendanceValues(body);
    const remarks = optionalText(body.remarks, 'Remarks', 200);

    const existing = await db.query(
      'SELECT status FROM smart_hr.attendance WHERE employee_id = $1 AND attendance_date = $2',
      [employee.id, date],
    );
    if (existing.rows[0]?.status === 'Leave') {
      throw new HttpError(409, 'Approved leave covers this day. Attendance cannot be changed.');
    }
    const { rows } = await db.query(
      `INSERT INTO smart_hr.attendance (employee_id, attendance_date, check_in, check_out, status,
         late_mark, early_going, half_day_type, source, remarks)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'Manual', $9)
       ON CONFLICT (employee_id, attendance_date) DO UPDATE
       SET check_in = EXCLUDED.check_in, check_out = EXCLUDED.check_out, status = EXCLUDED.status,
           late_mark = EXCLUDED.late_mark, early_going = EXCLUDED.early_going,
           half_day_type = EXCLUDED.half_day_type, source = 'Manual', remarks = EXCLUDED.remarks,
           leave_request_id = NULL, leave_type = NULL, leave_paid = NULL
       RETURNING id`,
      [employee.id, date, values.check_in, values.check_out, values.status, values.late_mark,
        values.early_going, values.half_day_type, remarks],
    );
    const saved = await db.query(`${attendanceSelect} WHERE a.id = $1`, [rows[0].id]);
    res.json(saved.rows[0]);
  });

  router.delete('/:id', async (req, res) => {
    const { rows } = await db.query(
      `DELETE FROM smart_hr.attendance WHERE id = $1 AND status <> 'Leave' RETURNING id`, [req.recordId],
    );
    if (!rows.length) {
      const existing = await db.query('SELECT id FROM smart_hr.attendance WHERE id = $1', [req.recordId]);
      found(existing.rows, 'Attendance record');
      throw new HttpError(409, 'Approved leave covers this day. Attendance cannot be cleared.');
    }
    res.sendStatus(204);
  });

  router.post('/process', async (req, res) => {
    const date = isoDate(req.body?.date ?? today(), 'Date');
    const result = await processAbsences(db, date);
    if (result.marked) notify('attendance.absent_marked', result);
    res.json(result);
  });

  router.post('/biometric', biometricBody, async (req, res) => {
    const result = await importBiometric(db, req.body);
    notify('attendance.biometric_imported', result);
    res.json(result);
  });

  return router;
}

export function holidayRoutes(db) {
  const router = express.Router();
  router.param('id', idParam('holiday ID'));

  router.get('/', async (req, res) => {
    const year = Number(queryValue(req, 'year') ?? today().slice(0, 4));
    if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new HttpError(400, 'Invalid year.');
    const { rows } = await db.query(
      `SELECT id, to_char(holiday_date, 'YYYY-MM-DD') AS holiday_date, name FROM smart_hr.holidays
       WHERE extract(year FROM holiday_date) = $1 ORDER BY holiday_date`, [year],
    );
    res.json(rows);
  });

  router.post('/', async (req, res) => {
    const body = req.body ?? {};
    const date = isoDate(body.holiday_date, 'Holiday date');
    const name = optionalText(body.name, 'Holiday name', 100);
    if (!name) throw new HttpError(400, 'Holiday name is required.');
    const { rows } = await db.query(
      `INSERT INTO smart_hr.holidays (holiday_date, name) VALUES ($1, $2)
       RETURNING id, to_char(holiday_date, 'YYYY-MM-DD') AS holiday_date, name`, [date, name],
    );
    res.status(201).json(rows[0]);
  });

  router.delete('/:id', async (req, res) => {
    const { rows } = await db.query('DELETE FROM smart_hr.holidays WHERE id = $1 RETURNING id', [req.recordId]);
    found(rows, 'Holiday');
    res.sendStatus(204);
  });

  return router;
}
