// Business rules for attendance, leave, and salary. Change timings or quotas here.

export const office = {
  start: '10:00',
  lateAfter: '10:30',
  lunchStart: '13:30',
  lunchEnd: '14:30',
  end: '18:30',
  earlyGoingFrom: '17:30',
};

export const weeklyOffDays = new Set([0, 6]);

export const leavePolicy = {
  Casual: { quota: 5, needsApproval: true, counts: 'working' },
  Medical: { quota: 18, needsApproval: false, counts: 'working' },
  Paid: { quota: 5, needsApproval: true, counts: 'working' },
  Maternity: { quota: 182, needsApproval: true, counts: 'calendar', gender: 'Female' },
};
export const leaveTypes = Object.keys(leavePolicy);

export const documentTypes = [
  'Aadhaar card', 'PAN card', 'Resume', 'Educational certificates',
  'Experience / relieving letter', 'Bank passbook / cancelled cheque', 'Passport photo',
];

export function evaluatePunches(checkIn, checkOut) {
  if (!checkIn) return { status: 'Absent', late_mark: false, early_going: false, half_day_type: null };
  const late = checkIn > office.lateAfter;
  const earlyGoing = Boolean(checkOut && checkOut >= office.earlyGoingFrom && checkOut < office.end);
  let halfDay = null;
  if (checkIn >= office.lunchStart) halfDay = 'After Lunch';
  else if (checkOut && checkOut <= office.lunchEnd) halfDay = 'Before Lunch';
  else if (late) halfDay = 'Late Mark';
  else if (checkOut && checkOut < office.earlyGoingFrom) halfDay = 'Left Early';
  return {
    status: halfDay ? 'Half Day' : 'Present',
    late_mark: late,
    early_going: earlyGoing,
    half_day_type: halfDay,
  };
}

export function addDays(iso, days) {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function eachDay(start, end) {
  const days = [];
  for (let day = start; day <= end; day = addDays(day, 1)) days.push(day);
  return days;
}

export const isWeeklyOff = (iso) => weeklyOffDays.has(new Date(`${iso}T00:00:00Z`).getUTCDay());

export function monthDays(month) {
  const [year, number] = month.split('-').map(Number);
  const count = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return eachDay(`${month}-01`, `${month}-${String(count).padStart(2, '0')}`);
}

// Returns the leave days in order, flagging which ones count against the quota.
export function leaveDays(type, start, end, holidays) {
  const calendar = leavePolicy[type].counts === 'calendar';
  return eachDay(start, end).map((date) => {
    const working = !isWeeklyOff(date) && !holidays.has(date);
    return { date, working, counted: calendar || working };
  });
}

const round2 = (value) => Math.round(value * 100) / 100;

/**
 * Builds the day-by-day register for one employee and month.
 * Unmarked past working days count as absent; today and future days are not deducted.
 */
export function monthRegister({ month, joining, records, holidays, today }) {
  const summary = {
    days_in_month: 0, present: 0, half_days: 0, absent: 0, paid_leave: 0, unpaid_leave: 0,
    weekly_off: 0, holidays: 0, not_joined: 0, upcoming: 0, late_marks: 0, early_goings: 0,
    deduction_days: 0,
  };
  const days = monthDays(month).map((date) => {
    const record = records.get(date) ?? null;
    let type;
    let deduction = 0;
    if (date < joining) {
      type = 'Not Joined';
      deduction = 1;
      summary.not_joined += 1;
    } else if (holidays.has(date)) {
      type = 'Holiday';
      summary.holidays += 1;
    } else if (isWeeklyOff(date)) {
      type = 'Weekly Off';
      summary.weekly_off += 1;
    } else if (record) {
      type = record.status;
      if (record.status === 'Present') summary.present += 1;
      else if (record.status === 'Half Day') {
        deduction = 0.5;
        summary.half_days += 1;
      } else if (record.status === 'Absent') {
        deduction = 1;
        summary.absent += 1;
      } else if (record.leave_paid) summary.paid_leave += 1;
      else {
        deduction = 1;
        summary.unpaid_leave += 1;
      }
    } else if (date < today) {
      type = 'Absent';
      deduction = 1;
      summary.absent += 1;
    } else {
      type = date === today ? 'Not Marked' : 'Upcoming';
      summary.upcoming += 1;
    }
    if (record?.late_mark) summary.late_marks += 1;
    if (record?.early_going) summary.early_goings += 1;
    summary.days_in_month += 1;
    summary.deduction_days += deduction;
    return { date, type, deduction, unmarked: !record && type === 'Absent', record };
  });
  summary.payable_days = summary.days_in_month - summary.deduction_days;
  return { days, summary };
}

export function salaryCalculation(salary, summary, otherDeductions = 0) {
  const gross = round2(salary.basic_salary + salary.hra + salary.other_allowances);
  const perDay = summary.days_in_month ? gross / summary.days_in_month : 0;
  const attendanceDeduction = round2(Math.min(gross, perDay * summary.deduction_days));
  return {
    gross_salary: gross,
    per_day_salary: round2(perDay),
    attendance_deduction: attendanceDeduction,
    other_deductions: otherDeductions,
    net_salary: round2(gross - attendanceDeduction - otherDeductions),
  };
}
