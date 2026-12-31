import { useState } from 'react';
import { api, formatDate, formatMonth, fullName, localDate, money, currentMonth } from '../api.js';
import {
  ErrorPanel, Icon, PageHeader, Person, StatCard, statusTone, useLoader,
} from '../components/ui.jsx';

const attendanceStatuses = ['Present', 'Half Day', 'Absent', 'Leave'];

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export default function Dashboard() {
  const [{ date, month }] = useState(() => ({ date: localDate(), month: currentMonth() }));
  const { data, error, reload } = useLoader(
    () => api(`/dashboard?date=${date}&month=${month}`), [date, month],
  );

  const header = (
    <PageHeader
      eyebrow={formatDate(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
      title={`Technophiles Den`}
      description="Here is what is happening across your team today."
    >
      <a className="button primary" href="#attendance"><Icon name="clock" />Mark attendance</a>
    </PageHeader>
  );

  if (!data) {
    return (
      <>
        {header}
        {error ? <ErrorPanel message={error} onRetry={reload} /> : <p className="muted" role="status">Loading dashboard...</p>}
      </>
    );
  }

  const working = ['Present', 'Half Day'].reduce((sum, key) => sum + (data.attendance[key] ?? 0), 0);
  const marked = Object.values(data.attendance).reduce((sum, count) => sum + count, 0);
  const segments = [
    ...attendanceStatuses.map((label) => ({ label, count: data.attendance[label] ?? 0 })),
    { label: 'Not marked', count: Math.max(data.employees - marked, 0) },
  ];
  const largestDepartment = Math.max(1, ...data.department_breakdown.map(({ count }) => count));
  const rate = data.employees ? Math.round((working / data.employees) * 100) : 0;

  return (
    <>
      {header}
      {error && <ErrorPanel message={error} onRetry={reload} />}
      <section className="stat-grid" aria-label="Key metrics">
        <StatCard
          icon="users"
          label="Total employees"
          value={data.employees}
          detail={`${data.departments} departments · ${data.documents.employees_missing} with missing documents`}
        />
        <StatCard
          icon="clock"
          tone="green"
          label="Working today"
          value={`${working} / ${data.employees}`}
          detail={`${rate}% · ${data.late_marks} late · ${data.early_goings} early going`}
        />
        <StatCard icon="calendar" tone="amber" label="Pending leave" value={data.leave.pending} detail={`${data.leave.on_leave} on leave today`} />
        <StatCard
          icon="wallet"
          tone="purple"
          label={`Net payroll · ${formatMonth(data.month)}`}
          value={money(data.payroll.net_total)}
          detail={`${data.payroll.paid} of ${data.payroll.records} paid`}
        />
      </section>

      <div className="dashboard-grid">
        <section className="panel" aria-labelledby="attendance-heading">
          <div className="panel-header">
            <h2 id="attendance-heading">Today's attendance</h2>
            <a className="text-link" href="#attendance">Open register <Icon name="arrow" /></a>
          </div>
          <div className="panel-body">
            <div className="stacked-bar" role="img" aria-label={segments.map(({ label, count }) => `${label}: ${count}`).join(', ')}>
              {segments.filter(({ count }) => count).map(({ label, count }) => (
                <span key={label} className={`tone-${statusTone[label]}`} style={{ flexGrow: count }} />
              ))}
            </div>
            <ul className="legend">
              {segments.map(({ label, count }) => (
                <li key={label}><span className={`dot tone-${statusTone[label]}`} />{label}<strong>{count}</strong></li>
              ))}
            </ul>
          </div>
        </section>

        <section className="panel" aria-labelledby="department-heading">
          <div className="panel-header">
            <h2 id="department-heading">Departments</h2>
            <a className="text-link" href="#employees">View people <Icon name="arrow" /></a>
          </div>
          <ul className="bar-list panel-body">
            {data.department_breakdown.map(({ department, count }) => (
              <li key={department}>
                <div><span>{department}</span><strong>{count}</strong></div>
                <span className="bar"><span style={{ width: `${(count / largestDepartment) * 100}%` }} /></span>
              </li>
            ))}
            {!data.department_breakdown.length && <li className="muted">No employees yet.</li>}
          </ul>
        </section>

        <section className="panel span-2" aria-labelledby="pending-heading">
          <div className="panel-header">
            <h2 id="pending-heading">Leave requests awaiting approval</h2>
            <a className="text-link" href="#leave">Review all <Icon name="arrow" /></a>
          </div>
          <ul className="activity-list">
            {data.pending_leaves.map((leave) => (
              <li key={leave.id}>
                <Person person={{ ...leave, id: leave.employee_id }} detail={leave.department} />
                <div>
                  <strong>{leave.leave_type} leave · {leave.days} {leave.days === 1 ? 'day' : 'days'}</strong>
                  <small>{formatDate(leave.start_date)} – {formatDate(leave.end_date)}</small>
                </div>
                <a className="button secondary" href="#leave" aria-label={`Review leave for ${fullName(leave)}`}>Review</a>
              </li>
            ))}
            {!data.pending_leaves.length && <li className="muted">No pending requests. You're all caught up!</li>}
          </ul>
        </section>
      </div>
    </>
  );
}
