import { useState } from 'react';
import { api, formatDate, fullName, localDate, shiftDate } from '../api.js';
import {
  ErrorPanel, FormModal, Icon, PageHeader, Person, StatusBadge, TableMessage, statusTone, useLoader,
} from '../components/ui.jsx';

const statuses = ['Present', 'Remote', 'Half Day', 'Absent', 'On Leave'];
const offDuty = new Set(['Absent', 'On Leave']);

function AttendanceFields({ record }) {
  const [status, setStatus] = useState(record?.status ?? 'Present');
  const off = offDuty.has(status);
  return (
    <div className="form-grid">
      <label className="span-2">
        <span>Status</span>
        <select name="status" value={status} onChange={(event) => setStatus(event.target.value)}>
          {statuses.map((option) => <option key={option}>{option}</option>)}
        </select>
      </label>
      <label><span>Check-in</span><input type="time" name="check_in" defaultValue={record?.check_in ?? ''} disabled={off} /></label>
      <label><span>Check-out</span><input type="time" name="check_out" defaultValue={record?.check_out ?? ''} disabled={off} /></label>
      {off && <p className="hint span-2">Times are not recorded for {status.toLowerCase()} days.</p>}
    </div>
  );
}

export default function Attendance({ notify }) {
  const [date, setDate] = useState(localDate);
  const people = useLoader(() => api('/employees'), []);
  const attendance = useLoader(() => api(`/attendance?date=${encodeURIComponent(date)}`), [date]);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);

  const records = new Map((attendance.data ?? []).map((record) => [record.employee_id, record]));
  const rows = (people.data ?? []).map((employee) => ({ employee, record: records.get(employee.id) }));
  const counts = Object.fromEntries(statuses.map((status) => [status, 0]));
  let unmarked = 0;
  for (const { record } of rows) {
    if (record) counts[record.status] += 1;
    else unmarked += 1;
  }
  const ready = Boolean(people.data && attendance.data) && !attendance.loading;
  const isToday = date === localDate();

  async function save(values) {
    const { employee } = editing;
    await api('/attendance', {
      method: 'PUT',
      body: { ...values, employee_id: employee.id, attendance_date: date },
    });
    setEditing(null);
    notify(`Attendance saved for ${fullName(employee)}.`);
    await attendance.reload();
  }

  async function markRemaining() {
    const pending = rows.filter(({ record }) => !record);
    if (!window.confirm(`Mark ${pending.length} unmarked employee(s) as present for ${formatDate(date)}?`)) return;
    setBusy(true);
    try {
      await Promise.all(pending.map(({ employee }) => api('/attendance', {
        method: 'PUT',
        body: { employee_id: employee.id, attendance_date: date, status: 'Present' },
      })));
      notify(`${pending.length} employee(s) marked present.`);
    } catch (markError) {
      notify(markError.message, 'error');
    } finally {
      setBusy(false);
      await attendance.reload();
    }
  }

  async function clear(employee, record) {
    if (!window.confirm(`Clear attendance for ${fullName(employee)} on ${formatDate(date)}?`)) return;
    setBusy(true);
    try {
      await api(`/attendance/${record.id}`, { method: 'DELETE' });
      notify('Attendance cleared.');
      await attendance.reload();
    } catch (clearError) {
      notify(clearError.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  const loadError = people.error || attendance.error;
  return (
    <>
      <PageHeader eyebrow="Time tracking" title="Attendance" description="Record daily attendance, working hours, and time off.">
        <button className="button primary" type="button" disabled={!ready || busy || !unmarked} onClick={markRemaining}>
          <Icon name="check" />Mark unmarked present
        </button>
      </PageHeader>
      {loadError && <ErrorPanel message={loadError} onRetry={() => { people.reload(); attendance.reload(); }} />}

      <section className="panel" aria-label="Attendance register">
        <div className="panel-toolbar">
          <div className="date-switcher">
            <button className="icon-button" type="button" aria-label="Previous day" onClick={() => setDate((current) => shiftDate(current, -1))}>
              <Icon name="left" />
            </button>
            <label>
              <span className="sr-only">Attendance date</span>
              <input type="date" value={date} onChange={(event) => event.target.value && setDate(event.target.value)} />
            </label>
            <button className="icon-button" type="button" aria-label="Next day" onClick={() => setDate((current) => shiftDate(current, 1))}>
              <Icon name="right" />
            </button>
            {!isToday && <button className="button ghost" type="button" onClick={() => setDate(localDate())}>Today</button>}
          </div>
          <ul className="chip-list" aria-label="Attendance summary">
            {statuses.map((status) => (
              <li key={status} className={`chip tone-${statusTone[status]}`}>{status}<strong>{counts[status]}</strong></li>
            ))}
            <li className="chip tone-gray">Not marked<strong>{unmarked}</strong></li>
          </ul>
        </div>
        <div className="table-scroll">
          <table aria-busy={!ready}>
            <thead>
              <tr>
                <th scope="col">Employee</th>
                <th scope="col">Status</th>
                <th scope="col">Check-in</th>
                <th scope="col">Check-out</th>
                <th scope="col"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ employee, record }) => (
                <tr key={employee.id}>
                  <td><Person person={employee} detail={employee.department} /></td>
                  <td><StatusBadge status={record?.status ?? 'Not marked'} /></td>
                  <td>{record?.check_in ?? '—'}</td>
                  <td>{record?.check_out ?? '—'}</td>
                  <td className="row-actions">
                    <button
                      className="button ghost"
                      type="button"
                      disabled={!ready || busy}
                      aria-label={`${record ? 'Edit' : 'Mark'} attendance for ${fullName(employee)}`}
                      onClick={() => setEditing({ employee, record })}
                    >
                      {record ? 'Edit' : 'Mark'}
                    </button>
                    {record && (
                      <button
                        className="button ghost danger"
                        type="button"
                        disabled={!ready || busy}
                        aria-label={`Clear attendance for ${fullName(employee)}`}
                        onClick={() => clear(employee, record)}
                      >
                        Clear
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {!people.data && !loadError && <TableMessage colSpan={5}>Loading attendance...</TableMessage>}
              {people.data && !rows.length && <TableMessage colSpan={5}>Add employees to start tracking attendance.</TableMessage>}
            </tbody>
          </table>
        </div>
      </section>

      {editing && (
        <FormModal
          title={editing.record ? 'Edit attendance' : 'Mark attendance'}
          description={`${fullName(editing.employee)} · ${formatDate(date)}`}
          submitLabel="Save attendance"
          onClose={() => setEditing(null)}
          onSubmit={save}
        >
          <AttendanceFields record={editing.record} />
        </FormModal>
      )}
    </>
  );
}
