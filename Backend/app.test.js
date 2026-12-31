import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from './app.js';
import { seedDemo } from './database.js';
import { evaluatePunches } from './rules.js';
import { createNotifier } from './webhooks.js';

async function startApp(t, options = {}) {
  const db = new PGlite();
  t.after(() => db.close());
  await seedDemo(db);
  await seedDemo(db);
  const events = [];
  const server = createApp(db, {
    notify: (event, data) => events.push({ event, data }),
    automationKey: 'test-key',
    ...options,
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const send = (method, path, body, headers = {}) => fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const get = async (path) => (await fetch(`${base}${path}`)).json();
  return { base, send, get, events };
}

const person = {
  first_name: '  Anya ',
  last_name: "D'Souza",
  email: 'ANYA@example.com',
  department: 'Engineering',
  job_title: 'Developer',
  date_of_joining: '2021-03-01',
  gender: 'Female',
  phone: '98765 43210',
  pan_number: 'abcde1234f',
  aadhaar_number: '1234 5678 9012',
  bank_ifsc: 'sbin0001234',
  basic_salary: '31000',
  hra: '',
  other_allowances: 0,
  biometric_id: '0077',
};

test('punch rules: late mark, early going, and half days', () => {
  const cases = [
    ['10:30', '18:30', 'Present', false, false, null],
    ['10:31', '18:30', 'Half Day', true, false, 'Late Mark'],
    ['10:00', '17:30', 'Present', false, true, null],
    ['10:00', '17:29', 'Half Day', false, false, 'Left Early'],
    ['10:00', '14:30', 'Half Day', false, false, 'Before Lunch'],
    ['13:30', '18:30', 'Half Day', true, false, 'After Lunch'],
    ['09:50', null, 'Present', false, false, null],
    [null, null, 'Absent', false, false, null],
  ];
  for (const [checkIn, checkOut, status, late, early, halfDay] of cases) {
    assert.deepEqual(evaluatePunches(checkIn, checkOut), {
      status, late_mark: late, early_going: early, half_day_type: halfDay,
    }, `${checkIn}-${checkOut}`);
  }
});

test('employee profile with salary and PDF documents', async (t) => {
  const { base, send, get } = await startApp(t);

  const initial = await get('/employees');
  assert.equal(initial.length, 4);
  assert.ok(initial.every(({ employee_code: code }) => /^EMP\d{4}$/.test(code)));

  const created = await send('POST', '/employees', person);
  assert.equal(created.status, 201);
  const employee = await created.json();
  assert.equal(employee.first_name, 'Anya');
  assert.equal(employee.email, 'anya@example.com');
  assert.equal(employee.pan_number, 'ABCDE1234F');
  assert.equal(employee.aadhaar_number, '123456789012');
  assert.equal(employee.phone, '9876543210');
  assert.equal(employee.gross_salary, 31000);
  assert.equal(employee.biometric_id, '77');
  assert.equal(employee.missing_documents.length, 7);
  assert.equal((await send('POST', '/employees', person)).status, 409);
  assert.equal((await send('POST', '/employees', { ...person, email: 'x@example.com', pan_number: 'BAD' })).status, 400);
  const duplicateAadhaar = await send('POST', '/employees', { ...person, email: 'y@example.com', pan_number: '', biometric_id: '' });
  assert.equal(duplicateAadhaar.status, 409);
  assert.match((await duplicateAadhaar.json()).error, /Aadhaar/);

  const upload = (body, type = 'Resume', contentType = 'application/pdf') => fetch(
    `${base}/employees/${employee.id}/documents?type=${encodeURIComponent(type)}&name=cv`,
    { method: 'POST', headers: { 'Content-Type': contentType }, body },
  );
  const pdf = '%PDF-1.4\n% demo\n';
  const uploaded = await upload(pdf);
  assert.equal(uploaded.status, 201);
  const document = await uploaded.json();
  assert.equal(document.file_name, 'cv.pdf');
  assert.equal((await upload('not a pdf')).status, 400);
  assert.equal((await upload(pdf, 'Driving licence')).status, 400);

  const file = await fetch(`${base}/documents/${document.id}/file`);
  assert.equal(file.headers.get('content-type'), 'application/pdf');
  assert.equal(await file.text(), pdf);
  const detail = await get(`/employees/${employee.id}`);
  assert.equal(detail.documents.length, 1);
  assert.ok(!detail.missing_documents.includes('Resume'));
  const missing = await get('/documents/missing');
  assert.equal(missing.find(({ id }) => id === employee.id).missing.length, 6);

  const changed = await send('PUT', `/employees/${employee.id}`, { ...person, job_title: 'Team Lead', basic_salary: 40000 });
  assert.equal((await changed.json()).gross_salary, 40000);
  assert.equal((await send('DELETE', `/employees/${employee.id}`)).status, 204);
  assert.equal((await fetch(`${base}/documents/${document.id}/file`)).status, 404);
  assert.deepEqual(await get('/employees'), initial);
});

test('attendance, leave quotas, biometric import, and salary deduction', async (t) => {
  const { base, send, get, events } = await startApp(t);
  const employee = await (await send('POST', '/employees', person)).json();
  const mark = (date, body) => send('PUT', '/attendance', { employee_id: employee.id, attendance_date: date, ...body });
  const saved = async (date, body) => {
    const response = await mark(date, body);
    assert.equal(response.status, 200, date);
    return response.json();
  };

  // March 2021 starts on a Monday; gross 31,000 over 31 days gives 1,000 per day.
  assert.equal((await saved('2021-03-01', { check_in: '09:55', check_out: '18:40' })).status, 'Present');
  const late = await saved('2021-03-02', { check_in: '10:45', check_out: '18:30' });
  assert.deepEqual([late.status, late.late_mark, late.half_day_type], ['Half Day', true, 'Late Mark']);
  const early = await saved('2021-03-03', { check_in: '10:00', check_out: '17:45' });
  assert.deepEqual([early.status, early.early_going], ['Present', true]);
  assert.equal((await saved('2021-03-04', { check_in: '10:00', check_out: '13:00' })).half_day_type, 'Before Lunch');
  assert.equal((await saved('2021-03-05', { status: 'Absent' })).status, 'Absent');
  assert.equal((await saved('2021-03-08', { check_in: '10:00', check_out: '16:00' })).half_day_type, 'Left Early');
  assert.equal((await saved('2021-03-09', { check_in: '14:35', check_out: '18:30' })).half_day_type, 'After Lunch');
  assert.equal((await mark('2021-03-10', { check_in: '18:00', check_out: '09:00' })).status, 400);
  assert.equal((await mark('2021-02-26', { status: 'Absent' })).status, 400);
  assert.equal((await send('POST', '/holidays', { holiday_date: '2021-03-12', name: 'Test Holiday' })).status, 201);
  assert.equal((await send('POST', '/holidays', { holiday_date: '2021-03-12', name: 'Again' })).status, 409);

  const leave = (body) => send('POST', '/leaves', {
    employee_id: employee.id, reason: 'Needed', ...body,
  });
  const medical = await leave({ leave_type: 'Medical', start_date: '2021-03-10', end_date: '2021-03-11' });
  assert.equal(medical.status, 201);
  const medicalLeave = await medical.json();
  assert.deepEqual([medicalLeave.status, medicalLeave.days, medicalLeave.paid_days], ['Approved', 2, 2]);
  const casual = await (await leave({ leave_type: 'Casual', start_date: '2021-03-15', end_date: '2021-03-22' })).json();
  assert.deepEqual([casual.status, casual.days], ['Pending', 6]);
  assert.equal((await leave({ leave_type: 'Paid', start_date: '2021-03-22', end_date: '2021-03-23' })).status, 409);
  assert.equal((await leave({ leave_type: 'Paid', start_date: '2021-03-13', end_date: '2021-03-14' })).status, 400);
  const decided = await send('PATCH', `/leaves/${casual.id}/decision`, { status: 'Approved', comment: 'Ok' });
  const approved = await decided.json();
  assert.deepEqual([approved.paid_days, approved.lwp_days, approved.decision_comment], [5, 1, 'Ok']);
  assert.equal((await send('PATCH', `/leaves/${casual.id}/decision`, { status: 'Rejected' })).status, 409);
  assert.equal((await mark('2021-03-22', { status: 'Absent' })).status, 409);
  const kabir = (await get('/employees')).find(({ email }) => email === 'kabir@example.com');
  const maternity = await send('POST', '/leaves', {
    employee_id: kabir.id, leave_type: 'Maternity', start_date: '2030-01-01', end_date: '2030-01-02', reason: 'x',
  });
  assert.equal(maternity.status, 400);

  const balances = (await get(`/leaves/balances?employee_id=${employee.id}&year=2021`)).balances;
  const casualBalance = balances.find(({ leave_type: type }) => type === 'Casual');
  assert.deepEqual([casualBalance.used, casualBalance.lwp, casualBalance.remaining], [5, 1, 0]);
  assert.equal(balances.find(({ leave_type: type }) => type === 'Medical').remaining, 16);
  assert.deepEqual(events.map(({ event }) => event), ['leave.approved', 'leave.requested', 'leave.approved']);

  const log = [
    'User ID\tDate Time',
    '     77\t2021-03-23 09:50:00\t1\t0\t1\t0',
    '     77\t2021-03-23 18:35:10\t1\t1\t1\t0',
    '0077,24/03/2021,10:50',
    '0077,24/03/2021,18:31',
    '77\t2021-03-05 10:00:00',
    '999\t2021-03-23 09:00:00',
  ].join('\r\n');
  const importLog = () => fetch(`${base}/attendance/biometric`, {
    method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: log,
  });
  const imported = await (await importLog()).json();
  assert.deepEqual(
    [imported.lines_read, imported.skipped_lines, imported.new_punches, imported.days_updated, imported.days_kept, imported.unknown_ids],
    [6, 1, 6, 2, 1, ['999']],
  );
  assert.equal((await (await importLog()).json()).new_punches, 0);

  const processed = await (await send('POST', '/attendance/process', { date: '2021-03-25' })).json();
  assert.equal(processed.marked, 1);
  assert.equal((await (await send('POST', '/attendance/process', { date: '2021-03-27' })).json()).skipped, 'Weekly off');
  assert.equal((await send('POST', '/attendance/process', { date: '2099-01-01' })).status, 400);

  const monthly = await get(`/attendance/monthly?employee_id=${employee.id}&month=2021-03`);
  assert.equal(monthly.days.length, 31);
  assert.equal(monthly.leaves.length, 2);
  assert.equal(monthly.days.find(({ date }) => date === '2021-03-12').holiday, 'Test Holiday');
  assert.equal(monthly.days.find(({ date }) => date === '2021-03-24').record.half_day_type, 'Late Mark');
  assert.deepEqual(monthly.summary, {
    days_in_month: 31, present: 3, half_days: 5, absent: 6, paid_leave: 7, unpaid_leave: 1,
    weekly_off: 8, holidays: 1, not_joined: 0, upcoming: 0, late_marks: 3, early_goings: 1,
    deduction_days: 9.5, payable_days: 21.5,
  });

  const breakdown = await get(`/payroll/breakdown?employee_id=${employee.id}&month=2021-03`);
  assert.equal(breakdown.record, null);
  assert.deepEqual(breakdown.calculation, {
    gross_salary: 31000, per_day_salary: 1000, attendance_deduction: 9500, other_deductions: 0, net_salary: 21500,
  });
  const draft = await (await send('PUT', '/payroll', { employee_id: employee.id, pay_month: '2021-03', other_deductions: 500 })).json();
  assert.deepEqual([draft.attendance_deduction, draft.net_salary, draft.status], [9500, 21000, 'Draft']);
  assert.equal((await send('PUT', '/payroll', { employee_id: employee.id, pay_month: '2021-03', other_deductions: 30000 })).status, 400);
  assert.deepEqual(await (await send('POST', '/payroll/generate', { month: '2021-03' })).json(), {
    month: '2021-03', generated: 1, skipped_paid: 0,
  });
  const paid = await (await send('PATCH', `/payroll/${draft.id}/pay`)).json();
  assert.deepEqual([paid.status, paid.net_salary, paid.other_deductions], ['Paid', 21000, 500]);
  assert.equal((await send('PUT', '/payroll', { employee_id: employee.id, pay_month: '2021-03' })).status, 409);
  assert.equal((await send('DELETE', `/payroll/${draft.id}`)).status, 409);
  assert.equal((await send('POST', '/payroll/generate', { month: '2021-03' }).then((r) => r.json())).skipped_paid, 1);
  assert.equal((await get(`/payroll/breakdown?employee_id=${employee.id}&month=2021-03`)).calculation.net_salary, 21000);
  assert.ok(events.some(({ event, data }) => event === 'payroll.paid' && data.email === 'anya@example.com'));

  const dashboard = await get('/dashboard?date=2021-03-02&month=2021-03');
  assert.equal(dashboard.employees, 5);
  assert.equal(dashboard.attendance['Half Day'], 1);
  assert.equal(dashboard.late_marks, 1);
  assert.deepEqual(dashboard.payroll, { records: 1, paid: 1, net_total: 21000 });
});

test('automation API requires the n8n key', async (t) => {
  const { send } = await startApp(t);
  assert.equal((await send('GET', '/automation/documents/missing')).status, 401);
  assert.equal((await send('GET', '/automation/documents/missing', undefined, { 'X-API-Key': 'nope' })).status, 401);
  const missing = await send('GET', '/automation/documents/missing', undefined, { 'X-API-Key': 'test-key' });
  assert.equal(missing.status, 200);
  assert.equal((await missing.json()).length, 4);
  const generated = await send('POST', '/automation/payroll/generate', { month: '2021-03' }, { 'X-API-Key': 'test-key' });
  assert.deepEqual(await generated.json(), { month: '2021-03', generated: 0, skipped_paid: 0 });

  const disabled = await startApp(t, { automationKey: undefined });
  assert.equal((await disabled.send('GET', '/automation/documents/missing', undefined, { 'X-API-Key': '' })).status, 503);
});

test('notifier posts events to the n8n webhook with the shared secret', async (t) => {
  const received = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      received.push({ secret: req.headers['x-webhook-secret'], body: JSON.parse(body) });
      res.end();
    });
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));

  createNotifier({ url: `http://127.0.0.1:${server.address().port}/hook`, secret: 's3cret' })('leave.requested', { id: 1 });
  while (!received.length) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(received[0].secret, 's3cret');
  assert.equal(received[0].body.event, 'leave.requested');
  assert.deepEqual(received[0].body.data, { id: 1 });
  createNotifier({ url: '' })('ignored', {});
});
