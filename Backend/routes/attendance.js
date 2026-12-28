import express from 'express';
import {
  choice, clockTime, found, HttpError, idParam, isoDate, queryValue, recordId, today,
} from '../validation.js';

export const attendanceStatuses = ['Present', 'Remote', 'Half Day', 'Absent', 'On Leave'];
const offDuty = new Set(['Absent', 'On Leave']);
const select = `SELECT a.id, a.employee_id, e.first_name, e.last_name, e.department,
  to_char(a.attendance_date, 'YYYY-MM-DD') AS attendance_date,
  to_char(a.check_in, 'HH24:MI') AS check_in, to_char(a.check_out, 'HH24:MI') AS check_out, a.status
  FROM smart_hr.attendance a JOIN smart_hr.employees e ON e.id = a.employee_id`;

export function attendanceRoutes(db) {
  const router = express.Router();
  router.param('id', idParam('attendance ID'));

  router.get('/', async (req, res) => {
    const date = isoDate(queryValue(req, 'date') ?? today(), 'Date');
    const { rows } = await db.query(
      `${select} WHERE a.attendance_date = $1 ORDER BY e.last_name, e.first_name, e.id`, [date],
    );
    res.json(rows);
  });

  router.put('/', async (req, res) => {
    const body = req.body ?? {};
    const employeeId = recordId(body.employee_id, 'employee');
    const date = isoDate(body.attendance_date, 'Attendance date');
    const status = choice(body.status, 'Status', attendanceStatuses);
    const checkIn = offDuty.has(status) ? null : clockTime(body.check_in, 'Check-in time');
    const checkOut = offDuty.has(status) ? null : clockTime(body.check_out, 'Check-out time');
    if (checkOut && !checkIn) throw new HttpError(400, 'Add a check-in time before check-out.');
    if (checkOut && checkOut <= checkIn) throw new HttpError(400, 'Check-out must be after check-in.');

    const { rows } = await db.query(
      `INSERT INTO smart_hr.attendance (employee_id, attendance_date, check_in, check_out, status)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (employee_id, attendance_date) DO UPDATE
       SET check_in = EXCLUDED.check_in, check_out = EXCLUDED.check_out, status = EXCLUDED.status
       RETURNING id`, [employeeId, date, checkIn, checkOut, status],
    );
    const saved = await db.query(`${select} WHERE a.id = $1`, [rows[0].id]);
    res.json(saved.rows[0]);
  });

  router.delete('/:id', async (req, res) => {
    const { rows } = await db.query(
      'DELETE FROM smart_hr.attendance WHERE id = $1 RETURNING id', [req.recordId],
    );
    found(rows, 'Attendance record');
    res.sendStatus(204);
  });

  return router;
}
