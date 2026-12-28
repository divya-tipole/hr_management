import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from './app.js';
import { seedDemo } from './database.js';

test('seeded employee directory supports CRUD and rejects invalid requests', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await seedDemo(db);
  await seedDemo(db);

  const server = createApp(db).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const api = `${base}/api/employees`;
  const write = (method, body, path = '') => fetch(`${api}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const health = await fetch(`${base}/db-health`);
  assert.equal(health.status, 200);
  assert.equal((await health.json()).status, 'Database connected');

  const response = await fetch(api);
  assert.equal(response.status, 200);
  const initial = await response.json();
  assert.equal(initial.length, 4);
  assert.ok(initial.every(({ email }) => email.endsWith('@example.com')));

  const sample = {
    first_name: '  Anya ',
    last_name: "D'Souza",
    email: 'ANYA@example.com',
    department: 'Engineering',
    job_title: 'Developer',
  };
  const created = await write('POST', sample);
  assert.equal(created.status, 201);
  const employee = await created.json();
  assert.equal(employee.first_name, 'Anya');
  assert.equal(employee.email, 'anya@example.com');
  assert.equal((await write('POST', sample)).status, 409);
  assert.equal((await write('POST', { ...sample, email: 'invalid' })).status, 400);
  assert.equal((await fetch(`${api}/2147483648`)).status, 400);

  const changed = await write('PUT', { ...sample, job_title: 'Team Lead' }, `/${employee.id}`);
  assert.equal(changed.status, 200);
  const fetched = await fetch(`${api}/${employee.id}`);
  assert.equal((await fetched.json()).job_title, 'Team Lead');
  assert.equal((await fetch(`${api}/${employee.id}`, { method: 'DELETE' })).status, 204);
  assert.equal((await fetch(`${api}/${employee.id}`)).status, 404);
  assert.deepEqual(await (await fetch(api)).json(), initial);
});

test('attendance, leave approval, payroll, and dashboard workflows', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await seedDemo(db);

  const server = createApp(db).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const send = (method, path, body) => fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const employees = await (await fetch(`${base}/employees`)).json();
  const aarav = employees.find(({ email }) => email === 'aarav@example.com');

  const mark = (date, status, times = {}) => send('PUT', '/attendance', {
    employee_id: aarav.id, attendance_date: date, status, ...times,
  });
  assert.equal((await mark('2030-01-15', 'Present', { check_in: '09:00', check_out: '17:30' })).status, 200);
  const halfDay = await mark('2030-01-15', 'Half Day', { check_in: '09:00', check_out: '13:00' });
  assert.equal((await halfDay.json()).status, 'Half Day');
  const day = await (await fetch(`${base}/attendance?date=2030-01-15`)).json();
  assert.equal(day.length, 1);
  assert.equal((await mark('2030-01-16', 'Present', { check_in: '10:00', check_out: '09:00' })).status, 400);

  const leave = { employee_id: aarav.id, leave_type: 'Casual', start_date: '2030-02-01', end_date: '2030-02-03', reason: 'Trip' };
  const created = await send('POST', '/leaves', leave);
  assert.equal(created.status, 201);
  const request = await created.json();
  assert.equal(request.days, 3);
  assert.equal((await send('POST', '/leaves', { ...leave, start_date: '2030-02-03', end_date: '2030-02-04' })).status, 409);
  await mark('2030-02-02', 'Absent');
  await mark('2030-02-03', 'Present', { check_in: '09:00' });
  const decided = await send('PATCH', `/leaves/${request.id}/decision`, { status: 'Approved', comment: 'Enjoy' });
  assert.equal(decided.status, 200);
  assert.equal((await decided.json()).decision_comment, 'Enjoy');
  assert.equal((await send('PATCH', `/leaves/${request.id}/decision`, { status: 'Rejected' })).status, 409);
  const statusOn = async (date) => (await (await fetch(`${base}/attendance?date=${date}`)).json())
    .find(({ employee_id }) => employee_id === aarav.id)?.status;
  assert.equal(await statusOn('2030-02-01'), 'On Leave');
  assert.equal(await statusOn('2030-02-02'), 'On Leave');
  assert.equal(await statusOn('2030-02-03'), 'Present');

  const salary = { employee_id: aarav.id, pay_month: '2030-01', basic_salary: 50000, allowances: '5000.50', deductions: 2500 };
  const payroll = await send('PUT', '/payroll', salary);
  assert.equal(payroll.status, 200);
  const record = await payroll.json();
  assert.equal(record.net_salary, 52500.5);
  assert.equal((await send('PUT', '/payroll', { ...salary, deductions: 60000 })).status, 400);
  assert.equal((await (await send('PATCH', `/payroll/${record.id}/pay`)).json()).status, 'Paid');
  assert.equal((await send('PUT', '/payroll', salary)).status, 409);
  assert.equal((await send('DELETE', `/payroll/${record.id}`)).status, 409);

  const dashboard = await (await fetch(`${base}/dashboard?date=2030-01-15&month=2030-01`)).json();
  assert.equal(dashboard.employees, 4);
  assert.equal(dashboard.attendance['Half Day'], 1);
  assert.deepEqual(dashboard.payroll, { records: 1, paid: 1, net_total: 52500.5 });
});
