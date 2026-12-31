import express from 'express';
import {
  employeeSummary, generatePayroll, payrollBreakdown, payrollById, payrollSelect, savePayrollDraft,
} from '../services.js';
import {
  amount, found, HttpError, idParam, payMonth, queryValue, recordId, today,
} from '../validation.js';

const month = (value) => payMonth(value ?? today().slice(0, 7)).slice(0, 7);

async function rejectPaid(db, id) {
  const { rows } = await db.query('SELECT status FROM smart_hr.payroll WHERE id = $1', [id]);
  found(rows, 'Payroll record');
  throw new HttpError(409, 'Paid payroll records cannot be changed.');
}

export function payrollRoutes(db, notify) {
  const router = express.Router();
  router.param('id', idParam('payroll ID'));

  router.get('/', async (req, res) => {
    const { rows } = await db.query(
      `${payrollSelect} WHERE p.pay_month = $1 ORDER BY e.last_name, e.first_name, e.id`,
      [`${month(queryValue(req, 'month'))}-01`],
    );
    res.json(rows);
  });

  // Live attendance-based calculation; paid records keep their frozen amounts and summary.
  router.get('/breakdown', async (req, res) => {
    const employee = await employeeSummary(db, recordId(queryValue(req, 'employee_id'), 'employee'));
    const selected = month(queryValue(req, 'month'));
    const { rows } = await db.query(
      `${payrollSelect} WHERE p.employee_id = $1 AND p.pay_month = $2`, [employee.id, `${selected}-01`],
    );
    const record = rows[0] ?? null;
    const live = await payrollBreakdown(db, employee, selected, record?.other_deductions ?? 0);
    const frozen = record?.status === 'Paid';
    res.json({
      employee,
      month: selected,
      record,
      days: live.days,
      leaves: live.leaves,
      summary: frozen ? record.summary : live.summary,
      calculation: frozen
        ? {
          gross_salary: record.gross_salary,
          per_day_salary: record.summary.per_day_salary,
          attendance_deduction: record.attendance_deduction,
          other_deductions: record.other_deductions,
          net_salary: record.net_salary,
        }
        : live.calculation,
      salary: frozen
        ? { basic_salary: record.basic_salary, hra: record.hra, other_allowances: record.other_allowances }
        : { basic_salary: employee.basic_salary, hra: employee.hra, other_allowances: employee.other_allowances },
    });
  });

  router.post('/generate', async (req, res) => {
    const result = await generatePayroll(db, month(req.body?.month));
    notify('payroll.generated', result);
    res.json(result);
  });

  router.put('/', async (req, res) => {
    const body = req.body ?? {};
    const employeeId = recordId(body.employee_id, 'employee');
    const other = body.other_deductions === undefined || body.other_deductions === ''
      ? undefined
      : amount(body.other_deductions, 'Other deductions');
    res.json(await savePayrollDraft(db, employeeId, month(body.pay_month), other));
  });

  router.patch('/:id/pay', async (req, res) => {
    const current = await payrollById(db, req.recordId);
    if (current.status === 'Paid') throw new HttpError(409, 'Paid payroll records cannot be changed.');
    // Refresh the draft so payment uses the latest attendance and salary.
    await savePayrollDraft(db, current.employee_id, current.pay_month);
    const { rows } = await db.query(
      `UPDATE smart_hr.payroll SET status = 'Paid', paid_at = now()
       WHERE id = $1 AND status = 'Draft' RETURNING id`, [req.recordId],
    );
    if (!rows.length) await rejectPaid(db, req.recordId);
    const record = await payrollById(db, req.recordId);
    notify('payroll.paid', record);
    res.json(record);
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
