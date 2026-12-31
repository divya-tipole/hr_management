import { useRef, useState } from 'react';
import {
  api, currentMonth, formatDate, formatMonth, fullName, localDate, shiftDate, upload,
} from '../api.js';
import {
  DayTable, Flags, LeaveBalances, LeaveList, SummaryGrid, deductionRules,
} from '../components/register.jsx';
import {
  DetailModal, ErrorPanel, FormModal, Icon, PageHeader, Person, StatusBadge, TableMessage, statusTone,
  useLoader,
} from '../components/ui.jsx';

const chips = ['Present', 'Half Day', 'Absent', 'Leave'];
const sourceLabels = { Manual: 'Manual', Biometric: 'Biometric', Leave: 'Leave', System: 'Auto absent' };

function AttendanceFields({ record }) {
  const [status, setStatus] = useState(record && record.source === 'Manual' && !record.check_in ? record.status : 'Auto');
  const absent = status === 'Absent';
  return (
    <div className="form-grid">
      <label className="span-2">
        <span>Status</span>
        <select name="status" value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="Auto">Auto — calculate from in/out time</option>
          <option>Present</option>
          <option>Half Day</option>
          <option>Absent</option>
        </select>
      </label>
      <label><span>In time</span><input type="time" name="check_in" defaultValue={record?.check_in ?? ''} disabled={absent} required={status === 'Auto'} /></label>
      <label><span>Out time</span><input type="time" name="check_out" defaultValue={record?.check_out ?? ''} disabled={absent} /></label>
      {status === 'Half Day' && (
        <label className="span-2">
          <span>Half day</span>
          <select name="half_day_type" defaultValue={record?.half_day_type === 'After Lunch' ? 'After Lunch' : 'Before Lunch'}>
            <option value="Before Lunch">Before lunch (worked first half)</option>
            <option value="After Lunch">After lunch (worked second half)</option>
          </select>
        </label>
      )}
      <label className="span-2">
        <span>Remarks (optional)</span>
        <input name="remarks" maxLength={200} defaultValue={record?.remarks ?? ''} />
      </label>
      <p className="hint span-2">
        Office 10:00–18:30, lunch 13:30–14:30. In after 10:30 = late mark (half day). Out between 17:30 and 18:30 = early going (no cut).
        Out before 17:30 or in/out across lunch = half day.
      </p>
    </div>
  );
}

function MonthlyAttendance({ employee, onClose }) {
  const [month, setMonth] = useState(currentMonth);
  const { data, error, reload } = useLoader(
    () => api(`/attendance/monthly?employee_id=${employee.id}&month=${month}`), [employee.id, month],
  );
  return (
    <DetailModal
      title={`${fullName(employee)} · attendance`}
      description={`${employee.employee_code} · ${employee.department}`}
      onClose={onClose}
    >
      <div className="modal-toolbar">
        <div className="date-switcher">
          <button className="icon-button" type="button" aria-label="Previous month" onClick={() => setMonth((m) => shiftDate(`${m}-01`, -1).slice(0, 7))}>
            <Icon name="left" />
          </button>
          <label>
            <span className="sr-only">Month</span>
            <input type="month" value={month} onChange={(event) => event.target.value && setMonth(event.target.value)} />
          </label>
          <button className="icon-button" type="button" aria-label="Next month" onClick={() => setMonth((m) => shiftDate(`${m}-28`, 7).slice(0, 7))}>
            <Icon name="right" />
          </button>
        </div>
        <strong>{formatMonth(month)}</strong>
      </div>
      {error && <ErrorPanel message={error} onRetry={reload} />}
      {!data && !error && <p className="muted" role="status">Loading attendance...</p>}
      {data && data.month === month && (
        <div className="detail-stack">
          <SummaryGrid summary={data.summary} />
          <div className="two-column">
            <section>
              <h3>Leaves this month</h3>
              <LeaveList leaves={data.leaves} />
            </section>
            <section>
              <h3>Leave balance {month.slice(0, 4)}</h3>
              <LeaveBalances balances={data.balances} />
            </section>
          </div>
          <p className="hint">{deductionRules}</p>
          <DayTable days={data.days} />
        </div>
      )}
    </DetailModal>
  );
}

function Holidays({ notify, onClose, onChanged }) {
  const [year, setYear] = useState(() => Number(localDate().slice(0, 4)));
  const { data, error, reload } = useLoader(() => api(`/holidays?year=${year}`), [year]);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  async function add(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setFormError('');
    try {
      await api('/holidays', { method: 'POST', body: Object.fromEntries(new FormData(form)) });
      form.reset();
      notify('Holiday added.');
      await Promise.all([reload(), onChanged()]);
    } catch (addError) {
      setFormError(addError.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(holiday) {
    if (!window.confirm(`Remove ${holiday.name}?`)) return;
    setBusy(true);
    try {
      await api(`/holidays/${holiday.id}`, { method: 'DELETE' });
      notify('Holiday removed.');
      await Promise.all([reload(), onChanged()]);
    } catch (removeError) {
      notify(removeError.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <DetailModal title="Holiday master" description="Holidays are not deducted and are skipped when counting leave." onClose={onClose}>
      <div className="modal-toolbar">
        <div className="date-switcher">
          <button className="icon-button" type="button" aria-label="Previous year" onClick={() => setYear((y) => y - 1)}><Icon name="left" /></button>
          <strong>{year}</strong>
          <button className="icon-button" type="button" aria-label="Next year" onClick={() => setYear((y) => y + 1)}><Icon name="right" /></button>
        </div>
      </div>
      <form className="inline-form" onSubmit={add}>
        <label><span>Date</span><input type="date" name="holiday_date" required /></label>
        <label><span>Name</span><input name="name" maxLength={100} required placeholder="e.g. Diwali" /></label>
        <button className="button primary" type="submit" disabled={busy}><Icon name="plus" />Add holiday</button>
      </form>
      {formError && <p className="form-error inline" role="alert">{formError}</p>}
      {error && <ErrorPanel message={error} onRetry={reload} />}
      <ul className="plain-list">
        {(data ?? []).map((holiday) => (
          <li key={holiday.id} className="split">
            <span><strong>{formatDate(holiday.holiday_date, { weekday: 'short', day: 'numeric', month: 'short' })}</strong> · {holiday.name}</span>
            <button className="button ghost danger" type="button" disabled={busy} onClick={() => remove(holiday)}>Remove</button>
          </li>
        ))}
        {data && !data.length && <li className="muted">No holidays for {year}.</li>}
      </ul>
    </DetailModal>
  );
}

export default function Attendance({ notify }) {
  const [date, setDate] = useState(localDate);
  const people = useLoader(() => api('/employees'), []);
  const attendance = useLoader(() => api(`/attendance?date=${encodeURIComponent(date)}`), [date]);
  const [editing, setEditing] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [showHolidays, setShowHolidays] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef(null);

  const records = new Map((attendance.data ?? []).map((record) => [record.employee_id, record]));
  const rows = (people.data ?? [])
    .filter((employee) => employee.date_of_joining <= date)
    .map((employee) => ({ employee, record: records.get(employee.id) }));
  const counts = Object.fromEntries(chips.map((status) => [status, 0]));
  let unmarked = 0;
  let late = 0;
  let early = 0;
  for (const { record } of rows) {
    if (record) counts[record.status] += 1;
    else unmarked += 1;
    if (record?.late_mark) late += 1;
    if (record?.early_going) early += 1;
  }
  const ready = Boolean(people.data && attendance.data) && !attendance.loading;
  const isToday = date === localDate();
  const future = date > localDate();

  async function run(work) {
    setBusy(true);
    try {
      await work();
    } catch (runError) {
      notify(runError.message, 'error');
    } finally {
      setBusy(false);
      await attendance.reload();
    }
  }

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

  function markRemaining() {
    const pending = rows.filter(({ record }) => !record);
    if (!window.confirm(`Mark ${pending.length} unmarked employee(s) present (10:00–18:30) for ${formatDate(date)}?`)) return;
    run(async () => {
      await Promise.all(pending.map(({ employee }) => api('/attendance', {
        method: 'PUT',
        body: { employee_id: employee.id, attendance_date: date, check_in: '10:00', check_out: '18:30' },
      })));
      notify(`${pending.length} employee(s) marked present.`);
    });
  }

  function processAbsentees() {
    if (!window.confirm(`Mark everyone without a punch on ${formatDate(date)} as absent?`)) return;
    run(async () => {
      const result = await api('/attendance/process', { method: 'POST', body: { date } });
      notify(result.skipped ? `No change: ${result.skipped}.` : `${result.marked} employee(s) marked absent.`);
    });
  }

  function importBiometric(file) {
    if (!file) return;
    run(async () => {
      const result = await upload('/attendance/biometric', file, 'text/plain');
      const unknown = result.unknown_ids.length ? ` Unknown device IDs: ${result.unknown_ids.join(', ')}.` : '';
      notify(`Biometric import: ${result.new_punches} new punches, ${result.days_updated} day(s) updated, ${result.days_kept} manual/leave day(s) kept.${unknown}`);
    });
  }

  function clear(employee, record) {
    if (!window.confirm(`Clear attendance for ${fullName(employee)} on ${formatDate(date)}?`)) return;
    run(async () => {
      await api(`/attendance/${record.id}`, { method: 'DELETE' });
      notify('Attendance cleared.');
    });
  }

  const loadError = people.error || attendance.error;
  return (
    <>
      <PageHeader eyebrow="Time tracking" title="Attendance" description="Daily register from the eSSL biometric device or manual entry. Click an employee for the monthly view.">
        <input
          ref={fileInput} type="file" accept=".dat,.txt,.csv,text/plain,text/csv" hidden
          onChange={(event) => { importBiometric(event.target.files[0]); event.target.value = ''; }}
        />
        <button className="button secondary" type="button" disabled={busy} onClick={() => fileInput.current?.click()}>
          <Icon name="fingerprint" />Import biometric file
        </button>
        <button className="button secondary" type="button" onClick={() => setShowHolidays(true)}>
          <Icon name="sun" />Holidays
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
          <div className="toolbar-actions">
            <button className="button secondary" type="button" disabled={!ready || busy || !unmarked || future} onClick={processAbsentees}>
              <Icon name="play" />Mark absentees
            </button>
            <button className="button primary" type="button" disabled={!ready || busy || !unmarked || future} onClick={markRemaining}>
              <Icon name="check" />Mark unmarked present
            </button>
          </div>
        </div>
        <div className="panel-toolbar slim">
          <ul className="chip-list" aria-label="Attendance summary">
            {chips.map((status) => (
              <li key={status} className={`chip tone-${statusTone[status]}`}>{status}<strong>{counts[status]}</strong></li>
            ))}
            <li className="chip tone-gray">Not marked<strong>{unmarked}</strong></li>
            <li className="chip tone-amber">Late marks<strong>{late}</strong></li>
            <li className="chip tone-blue">Early going<strong>{early}</strong></li>
          </ul>
        </div>
        <div className="table-scroll">
          <table aria-busy={!ready}>
            <thead>
              <tr>
                <th scope="col">Employee</th>
                <th scope="col">Status</th>
                <th scope="col">In</th>
                <th scope="col">Out</th>
                <th scope="col">Flags</th>
                <th scope="col">Source</th>
                <th scope="col"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ employee, record }) => (
                <tr key={employee.id} className="clickable" onClick={() => setViewing(employee)}>
                  <td>
                    <button className="row-link" type="button" aria-label={`Monthly attendance for ${fullName(employee)}`}>
                      <Person person={employee} detail={`${employee.employee_code} · ${employee.department}`} />
                    </button>
                  </td>
                  <td>
                    <StatusBadge status={record?.status ?? 'Not marked'} label={record?.status === 'Leave' && !record.leave_paid ? 'Leave (LWP)' : undefined} />
                    {record?.half_day_type && <small className="cell-note">{record.half_day_type}</small>}
                    {record?.leave_type && <small className="cell-note">{record.leave_type} leave</small>}
                  </td>
                  <td>{record?.check_in ?? '—'}</td>
                  <td>{record?.check_out ?? '—'}</td>
                  <td><Flags record={record} /></td>
                  <td>
                    {record ? <span className="tag">{sourceLabels[record.source]}</span> : '—'}
                    {record?.remarks && <small className="cell-note">{record.remarks}</small>}
                  </td>
                  <td className="row-actions" onClick={(event) => event.stopPropagation()}>
                    {record?.status !== 'Leave' && (
                      <button
                        className="button ghost"
                        type="button"
                        disabled={!ready || busy}
                        aria-label={`${record ? 'Edit' : 'Mark'} attendance for ${fullName(employee)}`}
                        onClick={() => setEditing({ employee, record })}
                      >
                        {record ? 'Edit' : 'Mark'}
                      </button>
                    )}
                    {record && record.status !== 'Leave' && (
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
              {!people.data && !loadError && <TableMessage colSpan={7}>Loading attendance...</TableMessage>}
              {people.data && !rows.length && <TableMessage colSpan={7}>No employees had joined by this date.</TableMessage>}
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
      {viewing && <MonthlyAttendance employee={viewing} onClose={() => setViewing(null)} />}
      {showHolidays && <Holidays notify={notify} onClose={() => setShowHolidays(false)} onChanged={attendance.reload} />}
    </>
  );
}
