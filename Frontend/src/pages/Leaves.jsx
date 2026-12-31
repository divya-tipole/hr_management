import { useState } from 'react';
import { api, formatDate, fullName, localDate } from '../api.js';
import { LeaveBalances } from '../components/register.jsx';
import {
  ErrorPanel, FormModal, Icon, PageHeader, Person, StatusBadge, TableMessage, useLoader,
} from '../components/ui.jsx';

const leaveTypes = [
  { value: 'Casual', label: 'Casual leave (CL) · 5 days / year' },
  { value: 'Medical', label: 'Medical leave (ML) · 18 days / year · no approval needed' },
  { value: 'Paid', label: 'Paid leave (PL) · 5 days / year' },
  { value: 'Maternity', label: 'Maternity leave · 6 months (182 days), female employees' },
];
const filters = ['Pending', 'Approved', 'Rejected', 'All'];

function LeaveFields({ employees }) {
  const [employeeId, setEmployeeId] = useState('');
  const [type, setType] = useState('Casual');
  const [start, setStart] = useState(localDate);
  const employee = employees.find(({ id }) => String(id) === employeeId);
  const balances = useLoader(
    () => (employeeId ? api(`/leaves/balances?employee_id=${employeeId}&year=${start.slice(0, 4)}`) : null),
    [employeeId, start.slice(0, 4)],
  );
  const options = leaveTypes.filter(({ value }) => value !== 'Maternity' || !employee || employee.gender === 'Female');
  const leaveType = options.some(({ value }) => value === type) ? type : 'Casual';
  const selected = balances.data?.balances.find((balance) => balance.leave_type === leaveType);

  return (
    <div className="form-grid">
      <label className="span-2">
        <span>Employee</span>
        <select name="employee_id" required value={employeeId} onChange={(event) => setEmployeeId(event.target.value)}>
          <option value="" disabled>Select an employee</option>
          {employees.map((person) => (
            <option key={person.id} value={person.id}>{person.employee_code} · {fullName(person)} · {person.department}</option>
          ))}
        </select>
      </label>
      {balances.data && (
        <div className="span-2">
          <LeaveBalances balances={balances.data.balances} />
        </div>
      )}
      <label className="span-2">
        <span>Leave type</span>
        <select
          name="leave_type"
          value={leaveType}
          onChange={(event) => setType(event.target.value)}
        >
          {options.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label><span>From</span><input type="date" name="start_date" value={start} onChange={(event) => setStart(event.target.value || localDate())} required /></label>
      <label><span>To</span><input type="date" name="end_date" defaultValue={start} min={start} required /></label>
      {selected && selected.remaining === 0 && (
        <p className="form-warning span-2">No {leaveType.toLowerCase()} leave left this year. Approved days will be leave without pay (salary cut).</p>
      )}
      {selected && selected.remaining > 0 && (
        <p className="hint span-2">
          {selected.remaining} {selected.unit} left. Days beyond the balance become leave without pay.
          {leaveType === 'Medical' && ' Medical leave is approved automatically.'}
        </p>
      )}
      <label className="span-2">
        <span>Reason</span>
        <textarea name="reason" rows={3} maxLength={500} required placeholder="Briefly describe the reason for leave" />
      </label>
    </div>
  );
}

export default function Leaves({ notify }) {
  const leaves = useLoader(() => api('/leaves'), []);
  const people = useLoader(() => api('/employees'), []);
  const [filter, setFilter] = useState('Pending');
  const [requesting, setRequesting] = useState(false);
  const [decision, setDecision] = useState(null);

  const all = leaves.data ?? [];
  const count = (status) => (status === 'All' ? all.length : all.filter((leave) => leave.status === status).length);
  const shown = filter === 'All' ? all : all.filter((leave) => leave.status === filter);

  async function submitRequest(values) {
    const leave = await api('/leaves', { method: 'POST', body: values });
    setRequesting(false);
    setFilter(leave.status);
    notify(leave.status === 'Approved'
      ? `Medical leave recorded and approved automatically (${leave.paid_days} paid${leave.lwp_days ? `, ${leave.lwp_days} without pay` : ''}).`
      : 'Leave request submitted for approval.');
    await leaves.reload();
  }

  async function decide(values) {
    const { leave, status } = decision;
    const saved = await api(`/leaves/${leave.id}/decision`, { method: 'PATCH', body: { status, comment: values.comment } });
    setDecision(null);
    const lwp = status === 'Approved' && saved.lwp_days ? ` ${saved.lwp_days} day(s) are without pay.` : '';
    notify(`Leave ${status.toLowerCase()} for ${fullName(leave)}.${lwp}`);
    await leaves.reload();
  }

  return (
    <>
      <PageHeader eyebrow="Time off" title="Leave management" description="CL 5 · ML 18 (no approval) · PL 5 per calendar year · Maternity 6 months. Leave beyond the balance is without pay.">
        <button className="button primary" type="button" disabled={!people.data} onClick={() => setRequesting(true)}>
          <Icon name="plus" />Request leave
        </button>
      </PageHeader>
      {(leaves.error || people.error) && (
        <ErrorPanel message={leaves.error || people.error} onRetry={() => { leaves.reload(); people.reload(); }} />
      )}

      <section className="panel" aria-label="Leave requests">
        <div className="panel-toolbar">
          <div className="segmented" role="group" aria-label="Filter by status">
            {filters.map((option) => (
              <button key={option} type="button" aria-pressed={filter === option} onClick={() => setFilter(option)}>
                {option}<span>{count(option)}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">Employee</th>
                <th scope="col">Leave</th>
                <th scope="col">Dates</th>
                <th scope="col">Reason</th>
                <th scope="col">Status</th>
                <th scope="col"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((leave) => (
                <tr key={leave.id}>
                  <td><Person person={{ ...leave, id: leave.employee_id }} detail={`${leave.employee_code} · ${leave.department}`} /></td>
                  <td>
                    <span className="tag">{leave.leave_type}</span>
                    <small className="cell-note">
                      {leave.days} {leave.days === 1 ? 'day' : 'days'}
                      {leave.status === 'Approved' && ` · ${leave.paid_days} paid${leave.lwp_days ? `, ${leave.lwp_days} LWP` : ''}`}
                    </small>
                  </td>
                  <td className="nowrap">{formatDate(leave.start_date)}{leave.end_date !== leave.start_date && <> – {formatDate(leave.end_date)}</>}</td>
                  <td className="reason">{leave.reason}</td>
                  <td>
                    <StatusBadge status={leave.status} />
                    {leave.decision_comment && <small className="cell-note">“{leave.decision_comment}”</small>}
                  </td>
                  <td className="row-actions">
                    {leave.status === 'Pending' && (
                      <>
                        <button className="button ghost success" type="button" aria-label={`Approve leave for ${fullName(leave)}`} onClick={() => setDecision({ leave, status: 'Approved' })}>
                          Approve
                        </button>
                        <button className="button ghost danger" type="button" aria-label={`Reject leave for ${fullName(leave)}`} onClick={() => setDecision({ leave, status: 'Rejected' })}>
                          Reject
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
              {!leaves.data && !leaves.error && <TableMessage colSpan={6}>Loading leave requests...</TableMessage>}
              {leaves.data && !shown.length && (
                <TableMessage colSpan={6}>{filter === 'Pending' ? 'No pending requests. You are all caught up!' : 'No leave requests to show.'}</TableMessage>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {requesting && (
        <FormModal
          title="Request leave"
          description="Approved leave is added to attendance. Weekly offs and holidays are not counted (except maternity)."
          submitLabel="Submit request"
          onClose={() => setRequesting(false)}
          onSubmit={submitRequest}
        >
          <LeaveFields employees={people.data ?? []} />
        </FormModal>
      )}

      {decision && (
        <FormModal
          title={`${decision.status === 'Approved' ? 'Approve' : 'Reject'} leave`}
          description={`${fullName(decision.leave)} · ${decision.leave.leave_type} leave, ${decision.leave.days} ${decision.leave.days === 1 ? 'day' : 'days'}`}
          submitLabel={decision.status === 'Approved' ? 'Approve leave' : 'Reject leave'}
          onClose={() => setDecision(null)}
          onSubmit={decide}
        >
          <label>
            <span>Comment (optional)</span>
            <textarea name="comment" rows={3} maxLength={500} autoFocus placeholder="Add a note for the employee" />
          </label>
        </FormModal>
      )}
    </>
  );
}
