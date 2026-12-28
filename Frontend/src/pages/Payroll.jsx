import { useState } from 'react';
import { api, currentMonth, formatDate, formatMonth, fullName, money } from '../api.js';
import {
  ErrorPanel, FormModal, PageHeader, Person, StatCard, StatusBadge, TableMessage, useLoader,
} from '../components/ui.jsx';

function PayrollFields({ record }) {
  const [values, setValues] = useState({
    basic_salary: record?.basic_salary ?? '',
    allowances: record?.allowances ?? 0,
    deductions: record?.deductions ?? 0,
  });
  const net = ['basic_salary', 'allowances'].reduce((sum, key) => sum + (Number(values[key]) || 0), 0)
    - (Number(values.deductions) || 0);
  const field = (name, label, autoFocus = false) => (
    <label>
      <span>{label}</span>
      <input
        type="number"
        name={name}
        min="0"
        max="99999999.99"
        step="0.01"
        inputMode="decimal"
        required
        autoFocus={autoFocus}
        value={values[name]}
        onChange={(event) => setValues((current) => ({ ...current, [name]: event.target.value }))}
      />
    </label>
  );
  return (
    <div className="form-grid">
      <div className="span-2">{field('basic_salary', 'Basic salary (₹)', true)}</div>
      {field('allowances', 'Allowances (₹)')}
      {field('deductions', 'Deductions (₹)')}
      <div className={`net-preview span-2${net < 0 ? ' negative' : ''}`} aria-live="polite">
        <span>Net salary</span>
        <strong>{money(net)}</strong>
      </div>
    </div>
  );
}

export default function Payroll({ notify }) {
  const [month, setMonth] = useState(currentMonth);
  const people = useLoader(() => api('/employees'), []);
  const payroll = useLoader(() => api(`/payroll?month=${encodeURIComponent(month)}`), [month]);
  const [editing, setEditing] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const records = payroll.data ?? [];
  const byEmployee = new Map(records.map((record) => [record.employee_id, record]));
  const rows = (people.data ?? []).map((employee) => ({ employee, record: byEmployee.get(employee.id) }));
  const total = (key) => records.reduce((sum, record) => sum + record[key], 0);
  const paid = records.filter(({ status }) => status === 'Paid').length;
  const ready = Boolean(people.data && payroll.data) && !payroll.loading;

  async function save(values) {
    const { employee } = editing;
    await api('/payroll', { method: 'PUT', body: { ...values, employee_id: employee.id, pay_month: month } });
    setEditing(null);
    notify(`Payroll saved for ${fullName(employee)}.`);
    await payroll.reload();
  }

  async function act(record, label, request) {
    setBusyId(record.id);
    try {
      await request();
      notify(label);
      await payroll.reload();
    } catch (actionError) {
      notify(actionError.message, 'error');
    } finally {
      setBusyId(null);
    }
  }

  const markPaid = (record) => {
    if (!window.confirm(`Mark ${money(record.net_salary)} as paid to ${fullName(record)}? Paid records cannot be edited.`)) return;
    act(record, `Salary marked paid for ${fullName(record)}.`, () => api(`/payroll/${record.id}/pay`, { method: 'PATCH' }));
  };
  const remove = (record) => {
    if (!window.confirm(`Remove the draft payroll for ${fullName(record)}?`)) return;
    act(record, 'Draft payroll removed.', () => api(`/payroll/${record.id}`, { method: 'DELETE' }));
  };

  const loadError = people.error || payroll.error;
  return (
    <>
      <PageHeader eyebrow="Compensation" title="Payroll" description="Prepare monthly salaries and track payments.">
        <label className="month-picker">
          <span className="sr-only">Payroll month</span>
          <input type="month" value={month} onChange={(event) => event.target.value && setMonth(event.target.value)} />
        </label>
      </PageHeader>
      {loadError && <ErrorPanel message={loadError} onRetry={() => { people.reload(); payroll.reload(); }} />}

      <section className="stat-grid" aria-label={`Payroll summary for ${formatMonth(month)}`}>
        <StatCard icon="wallet" label="Gross pay" value={money(total('basic_salary') + total('allowances'))} detail={`${records.length} payroll records`} />
        <StatCard icon="x" tone="red" label="Deductions" value={money(total('deductions'))} />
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
                <th scope="col" className="numeric">Basic</th>
                <th scope="col" className="numeric">Allowances</th>
                <th scope="col" className="numeric">Deductions</th>
                <th scope="col" className="numeric">Net salary</th>
                <th scope="col">Status</th>
                <th scope="col"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ employee, record }) => (
                <tr key={employee.id}>
                  <td><Person person={employee} detail={employee.job_title} /></td>
                  <td className="numeric">{record ? money(record.basic_salary) : '—'}</td>
                  <td className="numeric">{record ? money(record.allowances) : '—'}</td>
                  <td className="numeric">{record ? money(record.deductions) : '—'}</td>
                  <td className="numeric"><strong>{record ? money(record.net_salary) : '—'}</strong></td>
                  <td>
                    {record ? <StatusBadge status={record.status} /> : <span className="muted">Not created</span>}
                    {record?.paid_on && <small className="cell-note">on {formatDate(record.paid_on)}</small>}
                  </td>
                  <td className="row-actions">
                    {(!record || record.status === 'Draft') && (
                      <button
                        className="button ghost"
                        type="button"
                        disabled={!ready || busyId !== null}
                        aria-label={`${record ? 'Edit' : 'Create'} payroll for ${fullName(employee)}`}
                        onClick={() => setEditing({ employee, record })}
                      >
                        {record ? 'Edit' : 'Create'}
                      </button>
                    )}
                    {record?.status === 'Draft' && (
                      <>
                        <button className="button ghost success" type="button" disabled={busyId !== null} aria-label={`Mark salary paid for ${fullName(employee)}`} onClick={() => markPaid(record)}>
                          Mark paid
                        </button>
                        <button className="button ghost danger" type="button" disabled={busyId !== null} aria-label={`Remove draft payroll for ${fullName(employee)}`} onClick={() => remove(record)}>
                          Remove
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
              {!people.data && !loadError && <TableMessage colSpan={7}>Loading payroll...</TableMessage>}
              {people.data && !rows.length && <TableMessage colSpan={7}>Add employees to start payroll.</TableMessage>}
            </tbody>
          </table>
        </div>
      </section>

      {editing && (
        <FormModal
          title={editing.record ? 'Edit payroll' : 'Create payroll'}
          description={`${fullName(editing.employee)} · ${formatMonth(month)}`}
          submitLabel="Save payroll"
          onClose={() => setEditing(null)}
          onSubmit={save}
        >
          <PayrollFields record={editing.record} />
        </FormModal>
      )}
    </>
  );
}
