import express from 'express';
import { transaction } from '../database.js';
import {
  choice, daysBetween, found, HttpError, idParam, isoDate, optionalText, queryValue, recordId,
  requiredText,
} from '../validation.js';

const leaveTypes = ['Casual', 'Sick', 'Earned', 'Unpaid'];
const leaveStatuses = ['Pending', 'Approved', 'Rejected'];

export const leaveSelect = `SELECT l.id, l.employee_id, e.first_name, e.last_name, e.department,
  l.leave_type, to_char(l.start_date, 'YYYY-MM-DD') AS start_date,
  to_char(l.end_date, 'YYYY-MM-DD') AS end_date, (l.end_date - l.start_date + 1)::int AS days,
  l.reason, l.status, to_char(l.created_at, 'YYYY-MM-DD') AS requested_on,
  h.comment AS decision_comment, to_char(h.decided_at, 'YYYY-MM-DD') AS decided_on
  FROM smart_hr.leave_requests l
  JOIN smart_hr.employees e ON e.id = l.employee_id
  LEFT JOIN LATERAL (
    SELECT comment, decided_at FROM smart_hr.leave_approval_history
    WHERE leave_request_id = l.id ORDER BY decided_at DESC, id DESC LIMIT 1
  ) h ON true`;

async function leaveById(db, id) {
  const { rows } = await db.query(`${leaveSelect} WHERE l.id = $1`, [id]);
  return found(rows, 'Leave request');
}

export function leaveRoutes(db) {
  const router = express.Router();
  router.param('id', idParam('leave request ID'));

  router.get('/', async (req, res) => {
    const status = queryValue(req, 'status');
    const params = status ? [choice(status, 'Status', leaveStatuses)] : [];
    const { rows } = await db.query(
      `${leaveSelect} ${status ? 'WHERE l.status = $1' : ''}
       ORDER BY CASE l.status WHEN 'Pending' THEN 0 ELSE 1 END, l.start_date DESC, l.id DESC`, params,
    );
    res.json(rows);
  });

  router.post('/', async (req, res) => {
    const body = req.body ?? {};
    const employeeId = recordId(body.employee_id, 'employee');
    const leaveType = choice(body.leave_type, 'Leave type', leaveTypes);
    const start = isoDate(body.start_date, 'Start date');
    const end = isoDate(body.end_date, 'End date');
    const reason = requiredText(body.reason, 'Reason', 500);
    const span = daysBetween(start, end);
    if (span < 0) throw new HttpError(400, 'End date cannot be before start date.');
    if (span >= 60) throw new HttpError(400, 'A single leave request can cover at most 60 days.');

    const overlap = await db.query(
      `SELECT 1 FROM smart_hr.leave_requests
       WHERE employee_id = $1 AND status <> 'Rejected' AND start_date <= $3 AND end_date >= $2 LIMIT 1`,
      [employeeId, start, end],
    );
    if (overlap.rows.length) {
      throw new HttpError(409, 'This employee already has leave requested for those dates.');
    }

    const { rows } = await db.query(
      `INSERT INTO smart_hr.leave_requests (employee_id, leave_type, start_date, end_date, reason)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`, [employeeId, leaveType, start, end, reason],
    );
    res.location(`/api/leaves/${rows[0].id}`).status(201).json(await leaveById(db, rows[0].id));
  });

  router.patch('/:id/decision', async (req, res) => {
    const body = req.body ?? {};
    const status = choice(body.status, 'Decision', ['Approved', 'Rejected']);
    const comment = optionalText(body.comment, 'Comment', 500);

    await transaction(db, async (tx) => {
      const { rows } = await tx.query(
        `UPDATE smart_hr.leave_requests SET status = $1 WHERE id = $2 AND status = 'Pending'
         RETURNING employee_id, start_date::text AS start_date, end_date::text AS end_date`,
        [status, req.recordId],
      );
      if (!rows.length) {
        const existing = await tx.query('SELECT status FROM smart_hr.leave_requests WHERE id = $1', [req.recordId]);
        const leave = found(existing.rows, 'Leave request');
        throw new HttpError(409, `This leave request was already ${leave.status.toLowerCase()}.`);
      }
      await tx.query(
        `INSERT INTO smart_hr.leave_approval_history (leave_request_id, decision, comment)
         VALUES ($1, $2, $3)`, [req.recordId, status, comment],
      );
      if (status === 'Approved') {
        const leave = rows[0];
        // Approved leave fills empty or Absent days only; days already worked stay intact.
        await tx.query(
          `INSERT INTO smart_hr.attendance AS a (employee_id, attendance_date, status)
           SELECT $1, day::date, 'On Leave'
           FROM generate_series($2::date, $3::date, interval '1 day') AS day
           ON CONFLICT (employee_id, attendance_date) DO UPDATE
           SET status = 'On Leave', check_in = NULL, check_out = NULL
           WHERE a.status = 'Absent'`, [leave.employee_id, leave.start_date, leave.end_date],
        );
      }
    });

    res.json(await leaveById(db, req.recordId));
  });

  return router;
}
