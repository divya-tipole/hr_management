import { useState } from 'react';
import { api, currentMonth, formatDate, formatMonth, fullName, money } from '../api.js';
import {
  DayTable, LeaveList, SalaryCalculation, SummaryGrid, deductionRules,
} from '../components/register.jsx';
import {
  DetailModal, ErrorPanel, FormModal, Icon, PageHeader, Person, StatCard, StatusBadge, TableMessage, useLoader,
} from '../components/ui.jsx';

function Breakdown({ employee, month, onClose }) {
  const { data, error, reload } = useLoader(
    () => api(`/payroll/breakdown?employee_id=${employee.id}&month=${month}`), [employee.id, month],
  );
  const record = data?.record;
  return (
    <DetailModal
      title={`${fullName(employee)} · ${formatMonth(month)}`}
      description={`${employee.employee_code} · ${employee.job_title}`}
      onClose={onClose}
    >
      {error && <ErrorPanel message={error} onRetry={reload} />}
      {!data && !error && <p className="muted" role="status">Calculating salary...</p>}
      {data && (
        <div className="detail-stack">
          <p className="hint">
            {record
              ? <>Payroll status <StatusBadge status={record.status} />{record.status === 'Paid' ? ` · paid on ${formatDate(record.paid_on)} · amounts are frozen.` : ' · draft is recalculated from attendance whenever it is saved or paid.'}</>
              : 'Preview only — payroll has not been generated for this month yet.'}
          </p>
          <div className="two-column">
            <section>
              <h3>Salary calculation</h3>
              <SalaryCalculation salary={data.salary} summary={data.summary} calculation={data.calculation} />
            </section>
            <section>
              <h3>Attendance summary</h3>
              <SummaryGrid summary={data.summary} />
              <h3 className="spaced">Leaves</h3>
              <LeaveList leaves={data.leaves} />
            </section>
          </div>
          <p className="hint">{deductionRules}</p>
          <DayTable days={data.days} />
        </div>
      )}
    </DetailModal>
  );
}

export default function Payroll({ notify }) {
  const [month, setMonth] = useState(currentMonth);
  const people = useLoader(() => api('/employees'), []);
  const payroll = useLoader(() => api(`/payroll?month=${encodeURIComponent(month)}`), [month]);
  const [editing, setEditing] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [busy, setBusy] = useState(false);

  const records = payroll.data ?? [];
  const byEmployee = new Map(records.map((record) => [record.employee_id, record]));
  const lastDay = `${month}-31`;
  const rows = (people.data ?? [])
    .filter((employee) => employee.date_of_joining <= lastDay || byEmployee.has(employee.id))
    .map((employee) => ({ employee, record: byEmployee.get(employee.id) }));
  const total = (key) => records.reduce((sum, record) => sum + record[key], 0);
  const paid = records.filter(({ status }) => status === 'Paid').length;
  const ready = Boolean(people.data && payroll.data) && !payroll.loading;

  async function run(work) {
    setBusy(true);
    try {
      await work();
    } catch (actionError) {
      notify(actionError.message, 'error');
    } finally {
      setBusy(false);
      await payroll.reload();
    }
  }

  function generate() {
    run(async () => {
      const result = await api('/payroll/generate', { method: 'POST', body: { month } });
      notify(`Payroll generated for ${result.generated} employee(s)${result.skipped_paid ? `, ${result.skipped_paid} already paid` : ''}.`);
    });
  }

  async function save(values) {
    const { employee } = editing;
    await api('/payroll', { method: 'PUT', body: { ...values, employee_id: employee.id, pay_month: month } });
    setEditing(null);
    notify(`Payroll saved for ${fullName(employee)}.`);
    await payroll.reload();
  }

  function create(employee) {
    run(async () => {
      await api('/payroll', { method: 'PUT', body: { employee_id: employee.id, pay_month: month } });
      notify(`Payroll calculated for ${fullName(employee)}.`);
    });
  }

  function markPaid(record) {
    if (!window.confirm(`Mark salary paid to ${fullName(record)}? It is recalculated from the latest attendance first, then locked.`)) return;
    run(async () => {
      const saved = await api(`/payroll/${record.id}/pay`, { method: 'PATCH' });
      notify(`${money(saved.net_salary)} marked paid to ${fullName(record)}.`);
    });
  }

  function remove(record) {
    if (!window.confirm(`Remove the draft payroll for ${fullName(record)}?`)) return;
    run(async () => {
      await api(`/payroll/${record.id}`, { method: 'DELETE' });
      notify('Draft payroll removed.');
    });
  }

  const loadError = people.error || payroll.error;
  return (
    <>
      <PageHeader eyebrow="Compensation" title="Payroll" description="Salary minus attendance deductions (absent, half day, late mark, leave without pay). Click an employee for the full calculation.">
        <label className="month-picker">
          <span className="sr-only">Payroll month</span>
          <input type="month" value={month} onChange={(event) => event.target.value && setMonth(event.target.value)} />
        </label>
        <button className="button primary" type="button" disabled={!ready || busy} onClick={generate}>
          <Icon name="play" />Generate payroll
        </button>
      </PageHeader>
      {loadError && <ErrorPanel message={loadError} onRetry={() => { people.reload(); payroll.reload(); }} />}

      <section className="stat-grid" aria-label={`Payroll summary for ${formatMonth(month)}`}>
        <StatCard icon="wallet" label="Gross salary" value={money(total('gross_salary'))} detail={`${records.length} payroll records`} />
        <StatCard icon="x" tone="red" label="Deductions" value={money(total('attendance_deduction') + total('other_deductions'))} detail={`${money(total('attendance_deduction'))} attendance`} />
        <StatCard icon="spark" tone="purple" label="Net payable" value={money(total('net_salary'))} />
        <StatCard icon="check" tone="green" label="Paid" value={`${paid} / ${rows.length}`} detail={`${rows.length - paid} remaining`} />
      </section>

      <section className="panel" aria-labelledby="payroll-heading">
        <div className="panel-header"><h2 id="payroll-heading">{formatMonth(month)}</h2></div>
        <div className="table-scroll">
          <table aria-busy={!ready}>
            <thead>
              <tr>
                <th scope="col">Employee</th>
                <th scope="col" className="numeric">Gross</th>
                <th scope="col" className="numeric">Payable days</th>
                <th scope="col" className="numeric">Attendance cut</th>
                <th scope="col" className="numeric">Other cut</th>
                <th scope="col" className="numeric">Net salary</th>
                <th scope="col">Status</th>
                <th scope="col"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ employee, record }) => (
                <tr key={employee.id} className="clickable" onClick={() => setViewing(employee)}>
                  <td>
                    <button className="row-link" type="button" aria-label={`Salary breakdown for ${fullName(employee)}`}>
                      <Person person={employee} detail={`${employee.employee_code} · ${employee.job_title}`} />
                    </button>
                  </td>
                  <td className="numeric">{money(record?.gross_salary ?? employee.gross_salary)}</td>
                  <td className="numeric">{record ? `${record.summary.payable_days} / ${record.summary.days_in_month}` : '—'}</td>
                  <td className="numeric">{record ? `− ${money(record.attendance_deduction)}` : '—'}</td>
                  <td className="numeric">{record ? `− ${money(record.other_deductions)}` : '—'}</td>
                  <td className="numeric"><strong>{record ? money(record.net_salary) : '—'}</strong></td>
                  <td>
                    {record ? <StatusBadge status={record.status} /> : <span className="muted">Not generated</span>}
                    {record?.paid_on && <small className="cell-note">on {formatDate(record.paid_on)}</small>}
                  </td>
                  <td className="row-actions" onClick={(event) => event.stopPropagation()}>
                    {!record && (
                      <button className="button ghost" type="button" disabled={!ready || busy} onClick={() => create(employee)}>Calculate</button>
                    )}
                    {record?.status === 'Draft' && (
                      <>
                        <button className="button ghost" type="button" disabled={busy} aria-label={`Edit other deductions for ${fullName(employee)}`} onClick={() => setEditing({ employee, record })}>
                          Edit
                        </button>
                        <button className="button ghost success" type="button" disabled={busy} aria-label={`Mark salary paid for ${fullName(employee)}`} onClick={() => markPaid(record)}>
                          Pay
                        </button>
                        <button className="button ghost danger" type="button" disabled={busy} aria-label={`Remove draft payroll for ${fullName(employee)}`} onClick={() => remove(record)}>
                          Remove
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
              {!people.data && !loadError && <TableMessage colSpan={8}>Loading payroll...</TableMessage>}
              {people.data && !rows.length && <TableMessage colSpan={8}>No employees had joined by this month.</TableMessage>}
            </tbody>
          </table>
        </div>
      </section>

      {editing && (
        <FormModal
          title="Other deductions"
          description={`${fullName(editing.employee)} · ${formatMonth(month)} · e.g. advance, PF, TDS`}
          submitLabel="Save and recalculate"
          onClose={() => setEditing(null)}
          onSubmit={save}
        >
          <label>
            <span>Other deductions (₹)</span>
            <input
              type="number" name="other_deductions" min="0" max="99999999.99" step="0.01" inputMode="decimal" required autoFocus
              defaultValue={editing.record.other_deductions}
            />
          </label>
          <p className="hint">
            Attendance deduction ({money(editing.record.attendance_deduction)}) is calculated automatically and refreshed on save.
          </p>
        </FormModal>
      )}
      {viewing && <Breakdown employee={viewing} month={month} onClose={() => setViewing(null)} />}
    </>
  );
}
