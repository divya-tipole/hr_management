import express from 'express';
import { transaction } from '../database.js';
import { leaveDays, leavePolicy, leaveTypes } from '../rules.js';
import {
  approveLeave, employeeSummary, holidayMap, leaveBalances, leaveSelect,
} from '../services.js';
import {
  choice, daysBetween, found, HttpError, idParam, isoDate, optionalText, queryValue, recordId,
  requiredText, today,
} from '../validation.js';

const leaveStatuses = ['Pending', 'Approved', 'Rejected'];
const autoApprovalComment = 'Auto-approved: medical leave does not need approval.';

async function leaveById(db, id) {
  const { rows } = await db.query(`${leaveSelect} WHERE l.id = $1`, [id]);
  return found(rows, 'Leave request');
}

export function leaveRoutes(db, notify) {
  const router = express.Router();
  router.param('id', idParam('leave request ID'));

  router.get('/', async (req, res) => {
    const filters = [];
    const params = [];
    const status = queryValue(req, 'status');
    const employee = queryValue(req, 'employee_id');
    if (status) {
      params.push(choice(status, 'Status', leaveStatuses));
      filters.push(`l.status = $${params.length}`);
    }
    if (employee) {
      params.push(recordId(employee, 'employee'));
      filters.push(`l.employee_id = $${params.length}`);
    }
    const { rows } = await db.query(
      `${leaveSelect} ${filters.length ? `WHERE ${filters.join(' AND ')}` : ''}
       ORDER BY CASE l.status WHEN 'Pending' THEN 0 ELSE 1 END, l.start_date DESC, l.id DESC`, params,
    );
    res.json(rows);
  });

  router.get('/balances', async (req, res) => {
    const employee = await employeeSummary(db, recordId(queryValue(req, 'employee_id'), 'employee'));
    const year = Number(queryValue(req, 'year') ?? today().slice(0, 4));
    if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new HttpError(400, 'Invalid year.');
    res.json({ employee, year, balances: await leaveBalances(db, employee, year) });
  });

  router.post('/', async (req, res) => {
    const body = req.body ?? {};
    const employee = await employeeSummary(db, recordId(body.employee_id, 'employee'));
    const type = choice(body.leave_type, 'Leave type', leaveTypes);
    const policy = leavePolicy[type];
    const start = isoDate(body.start_date, 'Start date');
    const end = isoDate(body.end_date, 'End date');
    const reason = requiredText(body.reason, 'Reason', 500);
    const span = daysBetween(start, end) + 1;
    if (span < 1) throw new HttpError(400, 'End date cannot be before start date.');
    if (policy.gender && policy.gender !== employee.gender) {
      throw new HttpError(400, `${type} leave is only available to ${policy.gender.toLowerCase()} employees.`);
    }
    if (start < employee.date_of_joining) throw new HttpError(400, 'Leave cannot start before the joining date.');
    if (type === 'Maternity') {
      if (span > policy.quota) throw new HttpError(400, `Maternity leave can cover at most ${policy.quota} days.`);
    } else {
      if (span > 60) throw new HttpError(400, 'A single leave request can cover at most 60 days.');
      if (start.slice(0, 4) !== end.slice(0, 4)) {
        throw new HttpError(400, 'Leave cannot cross into the next year. Submit one request per year.');
      }
    }
    const holidays = await holidayMap(db, start, end);
    const days = leaveDays(type, start, end, holidays).filter(({ counted }) => counted).length;
    if (!days) throw new HttpError(400, 'The selected dates are weekly offs or holidays.');

    const overlap = await db.query(
      `SELECT 1 FROM smart_hr.leave_requests
       WHERE employee_id = $1 AND status <> 'Rejected' AND start_date <= $3 AND end_date >= $2 LIMIT 1`,
      [employee.id, start, end],
    );
    if (overlap.rows.length) {
      throw new HttpError(409, 'This employee already has leave requested for those dates.');
    }

    const id = await transaction(db, async (tx) => {
      const { rows } = await tx.query(
        `INSERT INTO smart_hr.leave_requests (employee_id, leave_type, start_date, end_date, leave_days, reason)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`, [employee.id, type, start, end, days, reason],
      );
      if (!policy.needsApproval) {
        await approveLeave(tx, {
          id: rows[0].id, employee_id: employee.id, leave_type: type, start_date: start, end_date: end, leave_days: days,
        });
        await tx.query(
          `INSERT INTO smart_hr.leave_approval_history (leave_request_id, decision, comment)
           VALUES ($1, 'Approved', $2)`, [rows[0].id, autoApprovalComment],
        );
      }
      return rows[0].id;
    });
    const leave = await leaveById(db, id);
    notify(policy.needsApproval ? 'leave.requested' : 'leave.approved', leave);
    res.location(`/api/leaves/${id}`).status(201).json(leave);
  });

  router.patch('/:id/decision', async (req, res) => {
    const body = req.body ?? {};
    const status = choice(body.status, 'Decision', ['Approved', 'Rejected']);
    const comment = optionalText(body.comment, 'Comment', 500);

    await transaction(db, async (tx) => {
      const { rows } = await tx.query(
        `SELECT id, employee_id, leave_type, status, leave_days,
           start_date::text AS start_date, end_date::text AS end_date
         FROM smart_hr.leave_requests WHERE id = $1 FOR UPDATE`, [req.recordId],
      );
      const leave = found(rows, 'Leave request');
      if (leave.status !== 'Pending') {
        throw new HttpError(409, `This leave request was already ${leave.status.toLowerCase()}.`);
      }
      if (status === 'Approved') await approveLeave(tx, leave);
      else await tx.query(`UPDATE smart_hr.leave_requests SET status = 'Rejected' WHERE id = $1`, [leave.id]);
      await tx.query(
        `INSERT INTO smart_hr.leave_approval_history (leave_request_id, decision, comment)
         VALUES ($1, $2, $3)`, [req.recordId, status, comment],
      );
    });

    const leave = await leaveById(db, req.recordId);
    notify(`leave.${status.toLowerCase()}`, leave);
    res.json(leave);
  });

  return router;
}
