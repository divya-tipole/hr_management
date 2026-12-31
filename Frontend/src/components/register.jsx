import { formatDate, money } from '../api.js';
import { StatusBadge } from './ui.jsx';

const summaryItems = [
  ['present', 'Present', 'green'],
  ['half_days', 'Half days', 'amber'],
  ['absent', 'Absent', 'red'],
  ['paid_leave', 'Paid leave', 'purple'],
  ['unpaid_leave', 'Leave without pay', 'red'],
  ['late_marks', 'Late marks', 'amber'],
  ['early_goings', 'Early going', 'blue'],
  ['weekly_off', 'Weekly off', 'gray'],
  ['holidays', 'Holidays', 'blue'],
  ['not_joined', 'Before joining', 'gray'],
  ['upcoming', 'Upcoming / today', 'gray'],
  ['deduction_days', 'Deduction days', 'red'],
  ['payable_days', 'Payable days', 'green'],
];

export function SummaryGrid({ summary }) {
  return (
    <ul className="summary-grid" aria-label="Month summary">
      {summaryItems.filter(([key]) => key !== 'not_joined' || summary[key]).map(([key, label, tone]) => (
        <li key={key} className={`tone-${tone}`}><span>{label}</span><strong>{summary[key] ?? 0}</strong></li>
      ))}
    </ul>
  );
}

export function LeaveBalances({ balances }) {
  return (
    <ul className="balance-list" aria-label="Leave balances">
      {balances.filter(({ eligible }) => eligible).map((balance) => (
        <li key={balance.leave_type}>
          <strong>{balance.leave_type}</strong>
          <span>{balance.remaining} / {balance.quota} left</span>
          <small>
            {balance.used} used{balance.lwp ? ` · ${balance.lwp} LWP` : ''}{balance.pending ? ` · ${balance.pending} pending` : ''}
            {!balance.needs_approval && ' · no approval needed'}
          </small>
        </li>
      ))}
    </ul>
  );
}

function dayLabel(day) {
  if (day.type === 'Leave') {
    const paid = day.record?.leave_paid;
    return { status: paid ? 'Leave' : 'LWP', label: `${day.record?.leave_type ?? ''} leave${paid ? '' : ' (LWP)'}` };
  }
  if (day.type === 'Holiday') return { status: 'Holiday', label: day.holiday ? `Holiday · ${day.holiday}` : 'Holiday' };
  if (day.unmarked) return { status: 'Absent', label: 'Absent (no punch)' };
  if (day.type === 'Half Day') return { status: 'Half Day', label: `Half day · ${day.record?.half_day_type ?? ''}` };
  return { status: day.type, label: day.type };
}

export function DayTable({ days }) {
  return (
    <div className="table-scroll compact">
      <table>
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">Status</th>
            <th scope="col">In</th>
            <th scope="col">Out</th>
            <th scope="col">Flags</th>
            <th scope="col" className="numeric">Deduction</th>
          </tr>
        </thead>
        <tbody>
          {days.map((day) => {
            const { status, label } = dayLabel(day);
            return (
              <tr key={day.date}>
                <td className="nowrap">{formatDate(day.date, { weekday: 'short', day: 'numeric', month: 'short' })}</td>
                <td><StatusBadge status={status} label={label} /></td>
                <td>{day.record?.check_in ?? '—'}</td>
                <td>{day.record?.check_out ?? '—'}</td>
                <td><Flags record={day.record} /></td>
                <td className="numeric">{day.deduction ? `${day.deduction} day` : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function Flags({ record }) {
  if (!record?.late_mark && !record?.early_going) return <span className="muted">—</span>;
  return (
    <span className="flag-list">
      {record.late_mark && <StatusBadge status="Late" />}
      {record.early_going && <StatusBadge status="Early going" />}
    </span>
  );
}

export function LeaveList({ leaves }) {
  if (!leaves.length) return <p className="muted">No leave in this month.</p>;
  return (
    <ul className="plain-list">
      {leaves.map((leave) => (
        <li key={leave.id}>
          <strong>{leave.leave_type} leave</strong> · {formatDate(leave.start_date)} – {formatDate(leave.end_date)}
          {' '}· {leave.days} {leave.days === 1 ? 'day' : 'days'} <StatusBadge status={leave.status} />
          {leave.status === 'Approved' && leave.lwp_days > 0 && (
            <small className="cell-note">{leave.paid_days} paid, {leave.lwp_days} without pay (quota exhausted)</small>
          )}
        </li>
      ))}
    </ul>
  );
}

export function SalaryCalculation({ salary, summary, calculation }) {
  const lines = [
    ['Basic salary', money(salary.basic_salary)],
    ['HRA', money(salary.hra)],
    ['Other allowances', money(salary.other_allowances)],
    ['Gross salary', money(calculation.gross_salary), 'total'],
    [`Per-day salary (gross ÷ ${summary.days_in_month} days)`, money(calculation.per_day_salary)],
    [`Attendance deduction (${summary.deduction_days} days)`, `− ${money(calculation.attendance_deduction)}`, 'minus'],
    ['Other deductions', `− ${money(calculation.other_deductions)}`, 'minus'],
    ['Net salary', money(calculation.net_salary), 'net'],
  ];
  return (
    <dl className="calc-list">
      {lines.map(([label, value, kind]) => (
        <div key={label} className={kind}><dt>{label}</dt><dd>{value}</dd></div>
      ))}
    </dl>
  );
}

export const deductionRules = 'Absent and leave-without-pay days deduct 1 day, half days 0.5 day. '
  + 'Every late mark (in after 10:30) is a half day. Early going (out 17:30–18:30) is only marked. '
  + 'Unmarked past working days count as absent.';
