import express from 'express';
import { isoDate, payMonth, queryValue, today } from '../validation.js';
import { leaveSelect } from './leaves.js';

export function dashboardRoutes(db) {
  const router = express.Router();

  router.get('/', async (req, res) => {
    const date = isoDate(queryValue(req, 'date') ?? today(), 'Date');
    const month = payMonth(queryValue(req, 'month') ?? date.slice(0, 7));
    const [people, attendance, leave, payroll, departments, pending] = await Promise.all([
      db.query(`SELECT count(*)::int AS employees, count(DISTINCT department)::int AS departments
        FROM smart_hr.employees`),
      db.query(`SELECT status, count(*)::int AS count FROM smart_hr.attendance
        WHERE attendance_date = $1 GROUP BY status`, [date]),
      db.query(`SELECT count(*) FILTER (WHERE status = 'Pending')::int AS pending,
        count(*) FILTER (WHERE status = 'Approved' AND $1::date BETWEEN start_date AND end_date)::int AS on_leave
        FROM smart_hr.leave_requests`, [date]),
      db.query(`SELECT count(*)::int AS records, count(*) FILTER (WHERE status = 'Paid')::int AS paid,
        COALESCE(sum(net_salary), 0)::float8 AS net_total
        FROM smart_hr.payroll WHERE pay_month = $1`, [month]),
      db.query(`SELECT department, count(*)::int AS count FROM smart_hr.employees
        GROUP BY department ORDER BY count DESC, department`),
      db.query(`${leaveSelect} WHERE l.status = 'Pending' ORDER BY l.start_date, l.id LIMIT 5`),
    ]);

    res.json({
      date,
      month: month.slice(0, 7),
      ...people.rows[0],
      attendance: Object.fromEntries(attendance.rows.map(({ status, count }) => [status, count])),
      leave: leave.rows[0],
      payroll: payroll.rows[0],
      department_breakdown: departments.rows,
      pending_leaves: pending.rows,
    });
  });

  return router;
}
