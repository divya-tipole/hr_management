import express from 'express';
import {
  amount, found, HttpError, idParam, payMonth, queryValue, recordId, today,
} from '../validation.js';

const select = `SELECT p.id, p.employee_id, e.first_name, e.last_name, e.department, e.job_title,
  to_char(p.pay_month, 'YYYY-MM') AS pay_month, p.basic_salary::float8 AS basic_salary,
  p.allowances::float8 AS allowances, p.deductions::float8 AS deductions,
  p.net_salary::float8 AS net_salary, p.status, to_char(p.paid_at, 'YYYY-MM-DD') AS paid_on
  FROM smart_hr.payroll p JOIN smart_hr.employees e ON e.id = p.employee_id`;

async function payrollById(db, id) {
  const { rows } = await db.query(`${select} WHERE p.id = $1`, [id]);
  return found(rows, 'Payroll record');
}

async function rejectPaid(db, id) {
  const { rows } = await db.query('SELECT status FROM smart_hr.payroll WHERE id = $1', [id]);
  found(rows, 'Payroll record');
  throw new HttpError(409, 'Paid payroll records cannot be changed.');
}

export function payrollRoutes(db) {
  const router = express.Router();
  router.param('id', idParam('payroll ID'));

  router.get('/', async (req, res) => {
    const month = payMonth(queryValue(req, 'month') ?? today().slice(0, 7));
    const { rows } = await db.query(
      `${select} WHERE p.pay_month = $1 ORDER BY e.last_name, e.first_name, e.id`, [month],
    );
    res.json(rows);
  });

  router.put('/', async (req, res) => {
    const body = req.body ?? {};
    const employeeId = recordId(body.employee_id, 'employee');
    const month = payMonth(body.pay_month);
    const basic = amount(body.basic_salary, 'Basic salary');
    const allowances = amount(body.allowances ?? 0, 'Allowances');
    const deductions = amount(body.deductions ?? 0, 'Deductions');
    if (basic + allowances - deductions < 0) {
      throw new HttpError(400, 'Deductions cannot be more than basic salary plus allowances.');
    }

    const { rows } = await db.query(
      `INSERT INTO smart_hr.payroll AS p (employee_id, pay_month, basic_salary, allowances, deductions)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (employee_id, pay_month) DO UPDATE
       SET basic_salary = EXCLUDED.basic_salary, allowances = EXCLUDED.allowances,
           deductions = EXCLUDED.deductions
       WHERE p.status = 'Draft'
       RETURNING id`, [employeeId, month, basic, allowances, deductions],
    );
    if (!rows.length) throw new HttpError(409, 'Paid payroll records cannot be changed.');
    res.json(await payrollById(db, rows[0].id));
  });

  router.patch('/:id/pay', async (req, res) => {
    const { rows } = await db.query(
      `UPDATE smart_hr.payroll SET status = 'Paid', paid_at = now()
       WHERE id = $1 AND status = 'Draft' RETURNING id`, [req.recordId],
    );
    if (!rows.length) await rejectPaid(db, req.recordId);
    res.json(await payrollById(db, req.recordId));
  });

  router.delete('/:id', async (req, res) => {
    const { rows } = await db.query(
      `DELETE FROM smart_hr.payroll WHERE id = $1 AND status = 'Draft' RETURNING id`, [req.recordId],
    );
    if (!rows.length) await rejectPaid(db, req.recordId);
    res.sendStatus(204);
  });

  return router;
}
