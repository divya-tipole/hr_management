import { normalizeBiometricId, parseAttendanceLog } from './biometric.js';
import {
  documentTypes, evaluatePunches, isWeeklyOff, leaveDays, leavePolicy, leaveTypes, monthDays,
  monthRegister, salaryCalculation,
} from './rules.js';
import { found, HttpError, today } from './validation.js';

export const employeeCode = (alias) => `'EMP' || lpad(${alias}.id::text, 4, '0')`;

export const attendanceSelect = `SELECT a.id, a.employee_id, e.first_name, e.last_name, e.department,
  ${employeeCode('e')} AS employee_code,
  to_char(a.attendance_date, 'YYYY-MM-DD') AS attendance_date,
  to_char(a.check_in, 'HH24:MI') AS check_in, to_char(a.check_out, 'HH24:MI') AS check_out, a.status,
  a.late_mark, a.early_going, a.half_day_type, a.leave_request_id, a.leave_type, a.leave_paid,
  a.source, a.remarks
  FROM smart_hr.attendance a JOIN smart_hr.employees e ON e.id = a.employee_id`;

export const leaveSelect = `SELECT l.id, l.employee_id, e.first_name, e.last_name, e.email, e.department,
  ${employeeCode('e')} AS employee_code, l.leave_type,
  to_char(l.start_date, 'YYYY-MM-DD') AS start_date, to_char(l.end_date, 'YYYY-MM-DD') AS end_date,
  l.leave_days AS days, l.paid_days, l.lwp_days, l.reason, l.status,
  to_char(l.created_at, 'YYYY-MM-DD') AS requested_on,
  h.comment AS decision_comment, to_char(h.decided_at, 'YYYY-MM-DD') AS decided_on
  FROM smart_hr.leave_requests l
  JOIN smart_hr.employees e ON e.id = l.employee_id
  LEFT JOIN LATERAL (
    SELECT comment, decided_at FROM smart_hr.leave_approval_history
    WHERE leave_request_id = l.id ORDER BY decided_at DESC, id DESC LIMIT 1
  ) h ON true`;

export const payrollSelect = `SELECT p.id, p.employee_id, e.first_name, e.last_name, e.email,
  e.department, e.job_title, ${employeeCode('e')} AS employee_code,
  to_char(p.pay_month, 'YYYY-MM') AS pay_month, p.basic_salary::float8 AS basic_salary,
  p.hra::float8 AS hra, p.other_allowances::float8 AS other_allowances,
  p.gross_salary::float8 AS gross_salary, p.attendance_deduction::float8 AS attendance_deduction,
  p.other_deductions::float8 AS other_deductions, p.net_salary::float8 AS net_salary, p.summary,
  p.status, to_char(p.paid_at, 'YYYY-MM-DD') AS paid_on
  FROM smart_hr.payroll p JOIN smart_hr.employees e ON e.id = p.employee_id`;

const salaryColumns = `id, first_name, last_name, email, department, job_title, gender,
  ${employeeCode('e')} AS employee_code, to_char(date_of_joining, 'YYYY-MM-DD') AS date_of_joining,
  basic_salary::float8 AS basic_salary, hra::float8 AS hra, other_allowances::float8 AS other_allowances`;

export async function employeeSummary(db, id) {
  const { rows } = await db.query(`SELECT ${salaryColumns} FROM smart_hr.employees e WHERE id = $1`, [id]);
  return found(rows, 'Employee');
}

export async function holidayMap(db, from, to) {
  const { rows } = await db.query(
    `SELECT to_char(holiday_date, 'YYYY-MM-DD') AS date, name FROM smart_hr.holidays
     WHERE holiday_date BETWEEN $1 AND $2`, [from, to],
  );
  return new Map(rows.map(({ date, name }) => [date, name]));
}

export async function leaveBalances(db, employee, year) {
  const { rows } = await db.query(
    `SELECT leave_type,
       COALESCE(sum(paid_days) FILTER (WHERE status = 'Approved'), 0)::int AS used,
       COALESCE(sum(lwp_days) FILTER (WHERE status = 'Approved'), 0)::int AS lwp,
       COALESCE(sum(leave_days) FILTER (WHERE status = 'Pending'), 0)::int AS pending
     FROM smart_hr.leave_requests
     WHERE employee_id = $1 AND extract(year FROM start_date) = $2
     GROUP BY leave_type`, [employee.id, year],
  );
  const usage = new Map(rows.map((row) => [row.leave_type, row]));
  return leaveTypes.map((type) => {
    const policy = leavePolicy[type];
    const { used = 0, lwp = 0, pending = 0 } = usage.get(type) ?? {};
    return {
      leave_type: type,
      quota: policy.quota,
      unit: policy.counts === 'calendar' ? 'calendar days' : 'working days',
      needs_approval: policy.needsApproval,
      eligible: !policy.gender || policy.gender === employee.gender,
      used,
      lwp,
      pending,
      remaining: Math.max(policy.quota - used, 0),
    };
  });
}

/** Approves a leave inside a transaction: splits paid/LWP days and writes attendance rows. */
export async function approveLeave(tx, leave) {
  const holidays = await holidayMap(tx, leave.start_date, leave.end_date);
  const days = leaveDays(leave.leave_type, leave.start_date, leave.end_date, holidays);
  const { rows } = await tx.query(
    `SELECT COALESCE(sum(paid_days), 0)::int AS used FROM smart_hr.leave_requests
     WHERE employee_id = $1 AND leave_type = $2 AND status = 'Approved' AND id <> $3
       AND extract(year FROM start_date) = extract(year FROM $4::date)`,
    [leave.employee_id, leave.leave_type, leave.id, leave.start_date],
  );
  const remaining = Math.max(leavePolicy[leave.leave_type].quota - rows[0].used, 0);
  const paid = Math.min(leave.leave_days, remaining);
  await tx.query(
    `UPDATE smart_hr.leave_requests SET status = 'Approved', paid_days = $1, lwp_days = $2 WHERE id = $3`,
    [paid, leave.leave_days - paid, leave.id],
  );

  const dates = [];
  const paidFlags = [];
  let counted = 0;
  for (const day of days) {
    if (day.counted) counted += 1;
    if (day.working) {
      dates.push(day.date);
      paidFlags.push(counted <= paid);
    }
  }
  // Approved leave fills empty or Absent days only; days already worked stay intact.
  await tx.query(
    `INSERT INTO smart_hr.attendance AS a
       (employee_id, attendance_date, status, leave_request_id, leave_type, leave_paid, source)
     SELECT $1, x.day, 'Leave', $2, $3, x.paid, 'Leave'
     FROM unnest($4::date[], $5::boolean[]) AS x(day, paid)
     ON CONFLICT (employee_id, attendance_date) DO UPDATE
     SET status = 'Leave', check_in = NULL, check_out = NULL, late_mark = false, early_going = false,
         half_day_type = NULL, leave_request_id = EXCLUDED.leave_request_id,
         leave_type = EXCLUDED.leave_type, leave_paid = EXCLUDED.leave_paid, source = 'Leave', remarks = NULL
     WHERE a.status = 'Absent'`,
    [leave.employee_id, leave.id, leave.leave_type, dates, paidFlags],
  );
  return { paid_days: paid, lwp_days: leave.leave_days - paid };
}

export async function monthlyAttendance(db, employee, month) {
  const days = monthDays(month);
  const [first, last] = [days[0], days.at(-1)];
  const [attendance, holidays, leaves] = await Promise.all([
    db.query(`${attendanceSelect} WHERE a.employee_id = $1 AND a.attendance_date BETWEEN $2 AND $3`,
      [employee.id, first, last]),
    holidayMap(db, first, last),
    db.query(`${leaveSelect} WHERE l.employee_id = $1 AND l.start_date <= $3 AND l.end_date >= $2
      ORDER BY l.start_date, l.id`, [employee.id, first, last]),
  ]);
  const records = new Map(attendance.rows.map((row) => [row.attendance_date, row]));
  const register = monthRegister({
    month, joining: employee.date_of_joining, records, holidays, today: today(),
  });
  for (const day of register.days) if (day.type === 'Holiday') day.holiday = holidays.get(day.date);
  return { ...register, leaves: leaves.rows };
}

export async function payrollBreakdown(db, employee, month, otherDeductions = 0) {
  const register = await monthlyAttendance(db, employee, month);
  return { ...register, calculation: salaryCalculation(employee, register.summary, otherDeductions) };
}

/** Creates or refreshes a draft payroll from salary and attendance. Paid records are never changed. */
export async function savePayrollDraft(db, employeeId, month, otherDeductions) {
  const employee = await employeeSummary(db, employeeId);
  const lastDay = monthDays(month).at(-1);
  if (employee.date_of_joining > lastDay) throw new HttpError(400, 'This employee joined after the selected month.');
  const existing = await db.query(
    `SELECT status, other_deductions::float8 AS other_deductions FROM smart_hr.payroll
     WHERE employee_id = $1 AND pay_month = $2`, [employeeId, `${month}-01`],
  );
  if (existing.rows[0]?.status === 'Paid') throw new HttpError(409, 'Paid payroll records cannot be changed.');
  const other = otherDeductions ?? existing.rows[0]?.other_deductions ?? 0;
  const { summary, calculation } = await payrollBreakdown(db, employee, month, other);
  if (calculation.net_salary < 0) {
    throw new HttpError(400, 'Other deductions cannot be more than the salary left after attendance deductions.');
  }
  const { rows } = await db.query(
    `INSERT INTO smart_hr.payroll AS p (employee_id, pay_month, basic_salary, hra, other_allowances,
       attendance_deduction, other_deductions, summary)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (employee_id, pay_month) DO UPDATE
     SET basic_salary = EXCLUDED.basic_salary, hra = EXCLUDED.hra,
         other_allowances = EXCLUDED.other_allowances,
         attendance_deduction = EXCLUDED.attendance_deduction,
         other_deductions = EXCLUDED.other_deductions, summary = EXCLUDED.summary
     WHERE p.status = 'Draft'
     RETURNING id`,
    [employeeId, `${month}-01`, employee.basic_salary, employee.hra, employee.other_allowances,
      calculation.attendance_deduction, other,
      JSON.stringify({ ...summary, per_day_salary: calculation.per_day_salary })],
  );
  if (!rows.length) throw new HttpError(409, 'Paid payroll records cannot be changed.');
  return payrollById(db, rows[0].id);
}

export async function payrollById(db, id) {
  const { rows } = await db.query(`${payrollSelect} WHERE p.id = $1`, [id]);
  return found(rows, 'Payroll record');
}

export async function generatePayroll(db, month) {
  const lastDay = monthDays(month).at(-1);
  const { rows } = await db.query(
    'SELECT id FROM smart_hr.employees WHERE date_of_joining <= $1 ORDER BY id', [lastDay],
  );
  const result = { month, generated: 0, skipped_paid: 0 };
  for (const { id } of rows) {
    try {
      await savePayrollDraft(db, id, month);
      result.generated += 1;
    } catch (error) {
      if (error.status !== 409) throw error;
      result.skipped_paid += 1;
    }
  }
  return result;
}

/** Marks every employee without attendance on a past/current working day as Absent. */
export async function processAbsences(db, date) {
  if (date > today()) throw new HttpError(400, 'Attendance cannot be processed for a future date.');
  const holidays = await holidayMap(db, date, date);
  if (holidays.has(date)) return { date, marked: 0, absentees: [], skipped: `Holiday: ${holidays.get(date)}` };
  if (isWeeklyOff(date)) return { date, marked: 0, absentees: [], skipped: 'Weekly off' };
  const { rows } = await db.query(
    `WITH marked AS (
       INSERT INTO smart_hr.attendance (employee_id, attendance_date, status, source)
       SELECT id, $1, 'Absent', 'System' FROM smart_hr.employees WHERE date_of_joining <= $1
       ON CONFLICT (employee_id, attendance_date) DO NOTHING
       RETURNING employee_id
     )
     SELECT e.id, e.first_name, e.last_name, e.email, ${employeeCode('e')} AS employee_code
     FROM marked m JOIN smart_hr.employees e ON e.id = m.employee_id ORDER BY e.id`, [date],
  );
  return { date, marked: rows.length, absentees: rows, skipped: null };
}

/** Imports an eSSL log. Manual entries and approved leave are never overwritten by device data. */
export async function importBiometric(db, text) {
  if (typeof text !== 'string' || !text.trim()) throw new HttpError(400, 'Upload a non-empty attendance log file.');
  const { punches, skipped } = parseAttendanceLog(text);
  if (!punches.length) {
    throw new HttpError(400, 'No punches were found. Upload the attlog.dat or CSV exported from the eSSL device.');
  }
  const inserted = await db.query(
    `INSERT INTO smart_hr.biometric_punches (biometric_id, punch_time)
     SELECT * FROM unnest($1::varchar[], $2::timestamp[])
     ON CONFLICT (biometric_id, punch_time) DO NOTHING RETURNING id`,
    [punches.map((p) => p.biometric_id), punches.map((p) => p.punch_time)],
  );

  const people = await db.query(
    `SELECT id, biometric_id, to_char(date_of_joining, 'YYYY-MM-DD') AS date_of_joining FROM smart_hr.employees`,
  );
  const byDevice = new Map(people.rows.map((row) => [normalizeBiometricId(row.biometric_id ?? row.id), row]));
  const keys = new Map();
  const unknown = new Set();
  for (const { biometric_id: id, punch_time: time } of punches) {
    if (!byDevice.has(id)) unknown.add(id);
    else keys.set(`${id}|${time.slice(0, 10)}`, [id, time.slice(0, 10)]);
  }

  const result = {
    lines_read: punches.length,
    skipped_lines: skipped,
    new_punches: inserted.rows.length,
    days_updated: 0,
    days_kept: 0,
    unknown_ids: [...unknown].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })),
  };
  if (!keys.size) return result;
  const { rows } = await db.query(
    `SELECT biometric_id, punch_time::date::text AS day,
       to_char(min(punch_time), 'HH24:MI') AS first_punch, to_char(max(punch_time), 'HH24:MI') AS last_punch
     FROM smart_hr.biometric_punches
     WHERE (biometric_id, punch_time::date) IN (SELECT * FROM unnest($1::varchar[], $2::date[]))
     GROUP BY biometric_id, punch_time::date`,
    [[...keys.values()].map(([id]) => id), [...keys.values()].map(([, day]) => day)],
  );
  for (const row of rows) {
    const employee = byDevice.get(row.biometric_id);
    if (row.day < employee.date_of_joining) continue;
    const checkOut = row.last_punch > row.first_punch ? row.last_punch : null;
    const punch = evaluatePunches(row.first_punch, checkOut);
    const saved = await db.query(
      `INSERT INTO smart_hr.attendance AS a (employee_id, attendance_date, check_in, check_out, status,
         late_mark, early_going, half_day_type, source)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'Biometric')
       ON CONFLICT (employee_id, attendance_date) DO UPDATE
       SET check_in = EXCLUDED.check_in, check_out = EXCLUDED.check_out, status = EXCLUDED.status,
           late_mark = EXCLUDED.late_mark, early_going = EXCLUDED.early_going,
           half_day_type = EXCLUDED.half_day_type, source = 'Biometric'
       WHERE a.source IN ('Biometric', 'System')
       RETURNING id`,
      [employee.id, row.day, row.first_punch, checkOut, punch.status, punch.late_mark,
        punch.early_going, punch.half_day_type],
    );
    if (saved.rows.length) result.days_updated += 1;
    else result.days_kept += 1;
  }
  return result;
}

export async function missingDocuments(db) {
  const { rows } = await db.query(
    `SELECT e.id, e.first_name, e.last_name, e.email, e.personal_email, ${employeeCode('e')} AS employee_code,
       COALESCE(array_agg(DISTINCT d.document_type) FILTER (WHERE d.id IS NOT NULL), '{}') AS uploaded
     FROM smart_hr.employees e LEFT JOIN smart_hr.employee_documents d ON d.employee_id = e.id
     GROUP BY e.id ORDER BY e.id`,
  );
  return rows
    .map(({ uploaded, ...employee }) => ({
      ...employee,
      missing: documentTypes.filter((type) => !uploaded.includes(type)),
    }))
    .filter(({ missing }) => missing.length);
}
