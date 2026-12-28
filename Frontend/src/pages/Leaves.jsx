import { useState } from 'react';
import { api, formatDate, fullName, localDate } from '../api.js';
import {
  ErrorPanel, FormModal, Icon, PageHeader, Person, StatusBadge, TableMessage, useLoader,
} from '../components/ui.jsx';

const leaveTypes = ['Casual', 'Sick', 'Earned', 'Unpaid'];
const filters = ['Pending', 'Approved', 'Rejected', 'All'];

function LeaveFields({ employees }) {
  const [start, setStart] = useState(localDate);
  return (
    <div className="form-grid">
      <label className="span-2">
        <span>Employee</span>
        <select name="employee_id" required defaultValue="">
          <option value="" disabled>Select an employee</option>
          {employees.map((employee) => (
            <option key={employee.id} value={employee.id}>{fullName(employee)} · {employee.department}</option>
          ))}
        </select>
      </label>
      <label className="span-2">
        <span>Leave type</span>
        <select name="leave_type" defaultValue="Casual">
          {leaveTypes.map((type) => <option key={type}>{type}</option>)}
        </select>
      </label>
      <label><span>From</span><input type="date" name="start_date" value={start} onChange={(event) => setStart(event.target.value)} required /></label>
      <label><span>To</span><input type="date" name="end_date" defaultValue={start} min={start} required /></label>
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
    await api('/leaves', { method: 'POST', body: values });
    setRequesting(false);
    setFilter('Pending');
    notify('Leave request submitted.');
    await leaves.reload();
  }

  async function decide(values) {
    const { leave, status } = decision;
    await api(`/leaves/${leave.id}/decision`, { method: 'PATCH', body: { status, comment: values.comment } });
    setDecision(null);
    notify(`Leave ${status.toLowerCase()} for ${fullName(leave)}.`);
    await leaves.reload();
  }

  return (
    <>
      <PageHeader eyebrow="Time off" title="Leave management" description="Submit leave requests and approve or reject them.">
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
                  <td><Person person={{ ...leave, id: leave.employee_id }} detail={leave.department} /></td>
                  <td><span className="tag">{leave.leave_type}</span><small className="cell-note">{leave.days} {leave.days === 1 ? 'day' : 'days'}</small></td>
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
          description="Approved leave is automatically added to attendance."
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
