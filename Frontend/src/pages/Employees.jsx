import { useRef, useState } from 'react';
import {
  api, documentUrl, formatDate, fullName, maxPdfBytes, money, upload,
} from '../api.js';
import {
  DetailList, DetailModal, ErrorPanel, FormModal, Icon, PageHeader, Person, StatusBadge, TableMessage,
  useLoader,
} from '../components/ui.jsx';

const documentTypes = [
  'Aadhaar card', 'PAN card', 'Resume', 'Educational certificates',
  'Experience / relieving letter', 'Bank passbook / cancelled cheque', 'Passport photo',
];
const genders = ['Male', 'Female', 'Other'];
const bloodGroups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const maritalStatuses = ['Single', 'Married', 'Divorced', 'Widowed'];

function Select({ name, label, options, value, required = false }) {
  return (
    <label>
      <span>{label}</span>
      <select name={name} defaultValue={value ?? ''} required={required}>
        <option value="">{required ? 'Select' : 'Not set'}</option>
        {options.map((option) => <option key={option}>{option}</option>)}
      </select>
    </label>
  );
}

function SalaryFields({ employee }) {
  const [values, setValues] = useState({
    basic_salary: employee.basic_salary ?? '',
    hra: employee.hra ?? '',
    other_allowances: employee.other_allowances ?? '',
  });
  const gross = Object.values(values).reduce((sum, value) => sum + (Number(value) || 0), 0);
  const field = (name, label, required = false) => (
    <label>
      <span>{label}</span>
      <input
        type="number" name={name} min="0" max="99999999.99" step="0.01" inputMode="decimal" required={required}
        value={values[name]} onChange={(event) => setValues((current) => ({ ...current, [name]: event.target.value }))}
      />
    </label>
  );
  return (
    <>
      {field('basic_salary', 'Basic (₹ / month)', true)}
      {field('hra', 'HRA (₹ / month)')}
      {field('other_allowances', 'Other allowances (₹ / month)')}
      <div className="net-preview span-3"><span>Gross monthly salary</span><strong>{money(gross)}</strong></div>
    </>
  );
}

function EmployeeFields({ employee, departments }) {
  const text = (name, label, { wrapperClass, ...props } = {}) => (
    <label className={wrapperClass}>
      <span>{label}</span>
      <input name={name} defaultValue={employee[name] ?? ''} {...props} />
    </label>
  );
  return (
    <>
      <h3 className="form-section">Job details</h3>
      <div className="form-grid three">
        {text('first_name', 'First name', { maxLength: 80, required: true, autoFocus: true })}
        {text('last_name', 'Last name', { maxLength: 80, required: true })}
        {text('email', 'Work email', { type: 'email', maxLength: 254, required: true })}
        {text('department', 'Department', { list: 'department-options', maxLength: 100, required: true })}
        {text('job_title', 'Job title', { maxLength: 100, required: true })}
        {text('date_of_joining', 'Date of joining', { type: 'date', required: true })}
        <datalist id="department-options">
          {departments.map((department) => <option key={department} value={department} />)}
        </datalist>
      </div>

      <h3 className="form-section">Personal details</h3>
      <div className="form-grid three">
        <Select name="gender" label="Gender" options={genders} value={employee.gender} required />
        {text('date_of_birth', 'Date of birth', { type: 'date' })}
        {text('phone', 'Mobile number', { type: 'tel', placeholder: '9876543210', maxLength: 16 })}
        {text('personal_email', 'Personal email', { type: 'email', maxLength: 254 })}
        <Select name="blood_group" label="Blood group" options={bloodGroups} value={employee.blood_group} />
        <Select name="marital_status" label="Marital status" options={maritalStatuses} value={employee.marital_status} />
        {text('emergency_contact_name', 'Emergency contact name', { maxLength: 100 })}
        {text('emergency_contact_phone', 'Emergency contact phone', { type: 'tel', maxLength: 16 })}
        <label className="span-3">
          <span>Address</span>
          <textarea name="address" rows={2} maxLength={500} defaultValue={employee.address ?? ''} />
        </label>
      </div>

      <h3 className="form-section">ID & bank details</h3>
      <div className="form-grid three">
        {text('pan_number', 'PAN number', { placeholder: 'ABCDE1234F', maxLength: 10, autoCapitalize: 'characters' })}
        {text('aadhaar_number', 'Aadhaar number', { placeholder: '12 digits', maxLength: 14, inputMode: 'numeric' })}
        {text('biometric_id', 'Biometric device ID', { placeholder: 'Blank = employee number', maxLength: 20, inputMode: 'numeric' })}
        {text('bank_account_number', 'Bank account number', { maxLength: 18, inputMode: 'numeric' })}
        {text('bank_ifsc', 'IFSC code', { placeholder: 'SBIN0001234', maxLength: 11, autoCapitalize: 'characters' })}
      </div>

      <h3 className="form-section">Monthly salary</h3>
      <div className="form-grid three">
        <SalaryFields employee={employee} />
      </div>
    </>
  );
}

function DocumentRow({ type, documents, busy, onUpload, onDelete }) {
  const input = useRef(null);
  return (
    <li>
      <div>
        <strong>{type}</strong>
        {documents.length ? (
          <ul className="doc-files">
            {documents.map((document) => (
              <li key={document.id}>
                <Icon name="file" />
                <span>{document.file_name}<small> · {Math.max(1, Math.round(document.file_size / 1024))} KB · {formatDate(document.uploaded_on)}</small></span>
                <a className="button ghost" href={documentUrl(document.id)} target="_blank" rel="noreferrer">View</a>
                <button className="button ghost danger" type="button" disabled={busy} onClick={() => onDelete(document)}>Delete</button>
              </li>
            ))}
          </ul>
        ) : <small className="cell-note">Not uploaded</small>}
      </div>
      <div className="doc-actions">
        <StatusBadge status={documents.length ? 'Approved' : 'Pending'} label={documents.length ? 'Uploaded' : 'Missing'} />
        <input
          ref={input} type="file" accept="application/pdf,.pdf" hidden
          onChange={(event) => { onUpload(type, event.target.files[0]); event.target.value = ''; }}
        />
        <button className="button secondary" type="button" disabled={busy} aria-label={`Upload ${type} PDF`} onClick={() => input.current?.click()}>
          <Icon name="upload" />{documents.length ? 'Add PDF' : 'Upload PDF'}
        </button>
      </div>
    </li>
  );
}

function EmployeeDetail({ id, notify, onEdit, onChanged, onClose }) {
  const { data: employee, error, reload } = useLoader(() => api(`/employees/${id}`), [id]);
  const [busy, setBusy] = useState(false);

  async function run(work, message) {
    setBusy(true);
    try {
      await work();
      notify(message);
      await Promise.all([reload(), onChanged()]);
    } catch (actionError) {
      notify(actionError.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  function uploadDocument(type, file) {
    if (!file) return;
    if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
      notify('Only PDF files can be uploaded.', 'error');
      return;
    }
    if (file.size > maxPdfBytes) {
      notify('PDF must be 5 MB or smaller.', 'error');
      return;
    }
    const query = `type=${encodeURIComponent(type)}&name=${encodeURIComponent(file.name)}`;
    run(() => upload(`/employees/${id}/documents?${query}`, file, 'application/pdf'), `${type} uploaded.`);
  }

  function deleteDocument(document) {
    if (!window.confirm(`Delete ${document.file_name}?`)) return;
    run(() => api(`/documents/${document.id}`, { method: 'DELETE' }), 'Document deleted.');
  }

  return (
    <DetailModal
      title={employee ? fullName(employee) : 'Employee'}
      description={employee && `${employee.employee_code} · ${employee.job_title}, ${employee.department}`}
      onClose={onClose}
      actions={employee && <button className="button primary" type="button" onClick={() => onEdit(employee)}>Edit details</button>}
    >
      {error && <ErrorPanel message={error} onRetry={reload} />}
      {!employee && !error && <p className="muted" role="status">Loading employee...</p>}
      {employee && (
        <div className="detail-sections">
          <section>
            <h3>Job</h3>
            <DetailList items={[
              ['Employee ID', employee.employee_code], ['Work email', employee.email],
              ['Department', employee.department], ['Job title', employee.job_title],
              ['Date of joining', formatDate(employee.date_of_joining)], ['Biometric device ID', employee.device_id],
            ]}
            />
          </section>
          <section>
            <h3>Personal</h3>
            <DetailList items={[
              ['Gender', employee.gender], ['Date of birth', employee.date_of_birth && formatDate(employee.date_of_birth)],
              ['Mobile', employee.phone], ['Personal email', employee.personal_email],
              ['Blood group', employee.blood_group], ['Marital status', employee.marital_status],
              ['Emergency contact', [employee.emergency_contact_name, employee.emergency_contact_phone].filter(Boolean).join(' · ')],
              ['Address', employee.address],
            ]}
            />
          </section>
          <section>
            <h3>ID & bank</h3>
            <DetailList items={[
              ['PAN', employee.pan_number], ['Aadhaar', employee.aadhaar_number],
              ['Bank account', employee.bank_account_number], ['IFSC', employee.bank_ifsc],
            ]}
            />
          </section>
          <section>
            <h3>Salary (monthly)</h3>
            <DetailList items={[
              ['Basic', money(employee.basic_salary)], ['HRA', money(employee.hra)],
              ['Other allowances', money(employee.other_allowances)], ['Gross', money(employee.gross_salary)],
            ]}
            />
          </section>
          <section className="span-all">
            <h3>
              Documents{' '}
              <small className="muted">
                ({documentTypes.length - employee.missing_documents.length} of {documentTypes.length} uploaded · PDF only, max 5 MB)
              </small>
            </h3>
            <ul className="doc-list">
              {documentTypes.map((type) => (
                <DocumentRow
                  key={type}
                  type={type}
                  documents={employee.documents.filter(({ document_type: documentType }) => documentType === type)}
                  busy={busy}
                  onUpload={uploadDocument}
                  onDelete={deleteDocument}
                />
              ))}
            </ul>
          </section>
        </div>
      )}
    </DetailModal>
  );
}

export default function Employees({ notify }) {
  const { data, error, loading, reload } = useLoader(() => api('/employees'), []);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const employees = data ?? [];
  const departments = [...new Set(employees.map(({ department }) => department))].sort();
  const term = search.trim().toLowerCase();
  const matches = employees.filter((employee) =>
    `${employee.employee_code} ${fullName(employee)} ${employee.email} ${employee.department} ${employee.job_title} ${employee.phone ?? ''}`
      .toLowerCase().includes(term));

  async function openEditor(employee) {
    setBusyId(employee.id);
    try {
      setEditing(await api(`/employees/${employee.id}`));
    } catch (loadError) {
      notify(loadError.message, 'error');
    } finally {
      setBusyId(null);
    }
  }

  async function save(values) {
    const isEdit = Boolean(editing.id);
    const saved = await api(isEdit ? `/employees/${editing.id}` : '/employees', {
      method: isEdit ? 'PUT' : 'POST',
      body: values,
    });
    setEditing(null);
    notify(isEdit ? 'Employee updated.' : `Employee ${saved.employee_code} added. Upload their documents next.`);
    await reload();
    if (!isEdit) setViewing(saved.id);
  }

  async function remove(employee) {
    const message = `Delete ${fullName(employee)}? Their documents, attendance, leave, and payroll records will also be deleted.`;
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
      <PageHeader eyebrow="People" title="Employees" description="Profiles, personal details, salary, and documents. Click an employee to see everything.">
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
              placeholder="Search by ID, name, email, department, role, or mobile"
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
                <th scope="col">Mobile</th>
                <th scope="col" className="numeric">Gross salary</th>
                <th scope="col">Documents</th>
                <th scope="col"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {matches.map((employee) => (
                <tr key={employee.id} className="clickable" onClick={() => setViewing(employee.id)}>
                  <td>
                    <button className="row-link" type="button" aria-label={`View ${fullName(employee)}`}>
                      <Person person={employee} detail={`${employee.employee_code} · ${employee.email}`} />
                    </button>
                  </td>
                  <td><span className="tag">{employee.department}</span><small className="cell-note">{employee.job_title}</small></td>
                  <td className="nowrap">{employee.phone ?? '—'}</td>
                  <td className="numeric">{money(employee.gross_salary)}</td>
                  <td>
                    <StatusBadge
                      status={employee.documents_missing ? 'Pending' : 'Approved'}
                      label={`${employee.documents_uploaded} / ${documentTypes.length} uploaded`}
                    />
                  </td>
                  <td className="row-actions" onClick={(event) => event.stopPropagation()}>
                    <button className="button ghost" type="button" disabled={busyId === employee.id} aria-label={`Edit ${fullName(employee)}`} onClick={() => openEditor(employee)}>
                      Edit
                    </button>
                    <button
                      className="button ghost danger"
                      type="button"
                      aria-label={`Delete ${fullName(employee)}`}
                      disabled={busyId === employee.id}
                      onClick={() => remove(employee)}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
              {data && !matches.length && (
                <TableMessage colSpan={6}>{employees.length ? 'No employees match your search.' : 'No employees yet.'}</TableMessage>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {viewing && !editing && (
        <EmployeeDetail
          id={viewing}
          notify={notify}
          onEdit={setEditing}
          onChanged={reload}
          onClose={() => setViewing(null)}
        />
      )}

      {editing && (
        <FormModal
          wide
          title={editing.id ? 'Edit employee' : 'Add employee'}
          description={editing.id ? `${editing.employee_code} · ${fullName(editing)}` : 'The employee ID (EMP0001…) is generated automatically.'}
          submitLabel="Save employee"
          onClose={() => setEditing(null)}
          onSubmit={save}
        >
          <EmployeeFields employee={editing} departments={departments} />
        </FormModal>
      )}
    </>
  );
}
