import { useState } from 'react';
import { api, fullName } from '../api.js';
import {
  ErrorPanel, FormModal, Icon, PageHeader, Person, TableMessage, useLoader,
} from '../components/ui.jsx';

export default function Employees({ notify }) {
  const { data, error, loading, reload } = useLoader(() => api('/employees'), []);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const employees = data ?? [];
  const departments = [...new Set(employees.map(({ department }) => department))].sort();
  const term = search.trim().toLowerCase();
  const matches = employees.filter((employee) =>
    `${fullName(employee)} ${employee.email} ${employee.department} ${employee.job_title}`
      .toLowerCase().includes(term));

  async function save(values) {
    const isEdit = Boolean(editing.id);
    await api(isEdit ? `/employees/${editing.id}` : '/employees', {
      method: isEdit ? 'PUT' : 'POST',
      body: values,
    });
    setEditing(null);
    notify(isEdit ? 'Employee updated.' : 'Employee added.');
    await reload();
  }

  async function remove(employee) {
    const message = `Delete ${fullName(employee)}? Their attendance, leave, and payroll records will also be deleted.`;
    if (!window.confirm(message)) return;
    setBusyId(employee.id);
    try {
      await api(`/employees/${employee.id}`, { method: 'DELETE' });
      notify('Employee deleted.');
      await reload();
    } catch (deleteError) {
      notify(deleteError.message, 'error');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <PageHeader eyebrow="People" title="Employees" description="Manage employee profiles, departments, and roles.">
        <button className="button primary" type="button" disabled={!data} onClick={() => setEditing({})}>
          <Icon name="plus" />Add employee
        </button>
      </PageHeader>
      {error && <ErrorPanel message={error} onRetry={reload} />}

      <section className="panel" aria-label="Employee directory">
        <div className="panel-toolbar">
          <label className="search-field">
            <Icon name="search" />
            <span className="sr-only">Search employees</span>
            <input
              type="search"
              placeholder="Search by name, email, department, or role"
              value={search}
              disabled={!data}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <p className="muted" role="status">
            {data ? `${matches.length} of ${employees.length} employees` : loading && 'Loading employees...'}
          </p>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">Employee</th>
                <th scope="col">Department</th>
                <th scope="col">Job title</th>
                <th scope="col"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {matches.map((employee) => (
                <tr key={employee.id}>
                  <td><Person person={employee} detail={employee.email} /></td>
                  <td><span className="tag">{employee.department}</span></td>
                  <td>{employee.job_title}</td>
                  <td className="row-actions">
                    <button className="button ghost" type="button" aria-label={`Edit ${fullName(employee)}`} onClick={() => setEditing(employee)}>
                      Edit
                    </button>
                    <button
                      className="button ghost danger"
                      type="button"
                      aria-label={`Delete ${fullName(employee)}`}
                      disabled={busyId === employee.id}
                      onClick={() => remove(employee)}
                    >
                      {busyId === employee.id ? 'Deleting...' : 'Delete'}
                    </button>
                  </td>
                </tr>
              ))}
              {data && !matches.length && (
                <TableMessage colSpan={4}>{employees.length ? 'No employees match your search.' : 'No employees yet.'}</TableMessage>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {editing && (
        <FormModal
          title={editing.id ? 'Edit employee' : 'Add employee'}
          description={editing.id ? fullName(editing) : 'Create a new employee profile.'}
          submitLabel="Save employee"
          onClose={() => setEditing(null)}
          onSubmit={save}
        >
          <div className="form-grid">
            <label><span>First name</span><input name="first_name" defaultValue={editing.first_name} maxLength={80} required autoFocus /></label>
            <label><span>Last name</span><input name="last_name" defaultValue={editing.last_name} maxLength={80} required /></label>
            <label className="span-2"><span>Work email</span><input name="email" type="email" defaultValue={editing.email} maxLength={254} required /></label>
            <label><span>Department</span><input name="department" list="department-options" defaultValue={editing.department} maxLength={100} required /></label>
            <label><span>Job title</span><input name="job_title" defaultValue={editing.job_title} maxLength={100} required /></label>
            <datalist id="department-options">
              {departments.map((department) => <option key={department} value={department} />)}
            </datalist>
          </div>
        </FormModal>
      )}
    </>
  );
}
