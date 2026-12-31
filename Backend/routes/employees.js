import express from 'express';
import { documentTypes } from '../rules.js';
import { employeeCode, missingDocuments } from '../services.js';
import {
  amount, choice, found, HttpError, idParam, isoDate, optionalChoice, optionalCode, optionalDate,
  optionalEmail, optionalText, queryValue, requiredText,
} from '../validation.js';

export const maxPdfBytes = 5 * 1024 * 1024;
const genders = ['Male', 'Female', 'Other'];
const bloodGroups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const maritalStatuses = ['Single', 'Married', 'Divorced', 'Widowed'];
const phone = /^\+?\d{10,13}$/;
const dashes = { strip: /[\s-]/g };

const detailColumns = `e.id, ${employeeCode('e')} AS employee_code, e.first_name, e.last_name, e.email,
  e.department, e.job_title, to_char(e.date_of_joining, 'YYYY-MM-DD') AS date_of_joining, e.gender,
  to_char(e.date_of_birth, 'YYYY-MM-DD') AS date_of_birth, e.phone, e.personal_email, e.address,
  e.emergency_contact_name, e.emergency_contact_phone, e.pan_number, e.aadhaar_number,
  e.bank_account_number, e.bank_ifsc, e.blood_group, e.marital_status,
  e.basic_salary::float8 AS basic_salary, e.hra::float8 AS hra,
  e.other_allowances::float8 AS other_allowances,
  (e.basic_salary + e.hra + e.other_allowances)::float8 AS gross_salary,
  e.biometric_id, COALESCE(e.biometric_id, e.id::text) AS device_id`;

const listColumns = `e.id, ${employeeCode('e')} AS employee_code, e.first_name, e.last_name, e.email,
  e.department, e.job_title, e.phone, e.gender, to_char(e.date_of_joining, 'YYYY-MM-DD') AS date_of_joining,
  (e.basic_salary + e.hra + e.other_allowances)::float8 AS gross_salary,
  COALESCE(e.biometric_id, e.id::text) AS device_id,
  (SELECT count(DISTINCT d.document_type)::int FROM smart_hr.employee_documents d
   WHERE d.employee_id = e.id) AS documents_uploaded`;

const money = (value, label) => amount(value === '' || value == null ? 0 : value, label);

function employeeValues(body = {}) {
  const email = requiredText(body.email, 'Work email', 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Enter a valid work email address.');
  const biometric = optionalCode(body.biometric_id, 'biometric ID (digits only)', /^\d{1,20}$/);
  return {
    first_name: requiredText(body.first_name, 'First name', 80),
    last_name: requiredText(body.last_name, 'Last name', 80),
    email,
    department: requiredText(body.department, 'Department', 100),
    job_title: requiredText(body.job_title, 'Job title', 100),
    date_of_joining: isoDate(body.date_of_joining, 'Date of joining'),
    gender: choice(body.gender, 'Gender', genders),
    date_of_birth: optionalDate(body.date_of_birth, 'Date of birth'),
    phone: optionalCode(body.phone, 'phone number', phone, dashes),
    personal_email: optionalEmail(body.personal_email, 'Personal email'),
    address: optionalText(body.address, 'Address', 500),
    emergency_contact_name: optionalText(body.emergency_contact_name, 'Emergency contact name', 100),
    emergency_contact_phone: optionalCode(body.emergency_contact_phone, 'emergency contact phone', phone, dashes),
    pan_number: optionalCode(body.pan_number, 'PAN number (e.g. ABCDE1234F)', /^[A-Z]{5}\d{4}[A-Z]$/, { upper: true }),
    aadhaar_number: optionalCode(body.aadhaar_number, 'Aadhaar number (12 digits)', /^\d{12}$/),
    bank_account_number: optionalCode(body.bank_account_number, 'bank account number (9-18 digits)', /^\d{9,18}$/),
    bank_ifsc: optionalCode(body.bank_ifsc, 'IFSC code (e.g. SBIN0001234)', /^[A-Z]{4}0[A-Z0-9]{6}$/, { upper: true }),
    blood_group: optionalChoice(body.blood_group, 'Blood group', bloodGroups),
    marital_status: optionalChoice(body.marital_status, 'Marital status', maritalStatuses),
    basic_salary: money(body.basic_salary, 'Basic salary'),
    hra: money(body.hra, 'HRA'),
    other_allowances: money(body.other_allowances, 'Other allowances'),
    biometric_id: biometric && biometric.replace(/^0+(?=\d)/, ''),
  };
}

async function employeeDetail(db, id) {
  const [employee, documents] = await Promise.all([
    db.query(`SELECT ${detailColumns} FROM smart_hr.employees e WHERE e.id = $1`, [id]),
    db.query(
      `SELECT id, document_type, file_name, file_size, to_char(uploaded_at, 'YYYY-MM-DD') AS uploaded_on
       FROM smart_hr.employee_documents WHERE employee_id = $1 ORDER BY document_type, uploaded_at DESC, id DESC`,
      [id],
    ),
  ]);
  const uploaded = new Set(documents.rows.map(({ document_type: type }) => type));
  return {
    ...found(employee.rows, 'Employee'),
    documents: documents.rows,
    missing_documents: documentTypes.filter((type) => !uploaded.has(type)),
  };
}

export function employeeRoutes(db) {
  const router = express.Router();
  router.param('id', idParam('employee ID'));

  router.get('/', async (_req, res) => {
    const { rows } = await db.query(
      `SELECT ${listColumns} FROM smart_hr.employees e ORDER BY e.last_name, e.first_name, e.id`,
    );
    res.json(rows.map((row) => ({ ...row, documents_missing: documentTypes.length - row.documents_uploaded })));
  });

  router.get('/:id', async (req, res) => {
    res.json(await employeeDetail(db, req.recordId));
  });

  router.post('/', async (req, res) => {
    const values = employeeValues(req.body);
    const columns = Object.keys(values);
    const { rows } = await db.query(
      `INSERT INTO smart_hr.employees (${columns.join(', ')})
       VALUES (${columns.map((_, index) => `$${index + 1}`).join(', ')}) RETURNING id`,
      Object.values(values),
    );
    res.location(`/api/employees/${rows[0].id}`).status(201).json(await employeeDetail(db, rows[0].id));
  });

  router.put('/:id', async (req, res) => {
    const values = employeeValues(req.body);
    const columns = Object.keys(values);
    const { rows } = await db.query(
      `UPDATE smart_hr.employees SET ${columns.map((column, index) => `${column} = $${index + 1}`).join(', ')}
       WHERE id = $${columns.length + 1} RETURNING id`,
      [...Object.values(values), req.recordId],
    );
    found(rows, 'Employee');
    res.json(await employeeDetail(db, req.recordId));
  });

  router.delete('/:id', async (req, res) => {
    const { rows } = await db.query(
      'DELETE FROM smart_hr.employees WHERE id = $1 RETURNING id', [req.recordId],
    );
    found(rows, 'Employee');
    res.sendStatus(204);
  });

  router.post(
    '/:id/documents',
    express.raw({ type: 'application/pdf', limit: maxPdfBytes }),
    async (req, res) => {
      const type = choice(queryValue(req, 'type'), 'Document type', documentTypes);
      const content = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (!content.length || content.subarray(0, 5).toString('latin1') !== '%PDF-') {
        throw new HttpError(400, 'Upload a PDF file.');
      }
      let name = optionalText(queryValue(req, 'name'), 'File name', 200) ?? `${type}.pdf`;
      if (!/\.pdf$/i.test(name)) name = `${name.slice(0, 196)}.pdf`;
      const employee = await db.query('SELECT id FROM smart_hr.employees WHERE id = $1', [req.recordId]);
      found(employee.rows, 'Employee');
      const { rows } = await db.query(
        `INSERT INTO smart_hr.employee_documents (employee_id, document_type, file_name, file_size, content)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, document_type, file_name, file_size, to_char(uploaded_at, 'YYYY-MM-DD') AS uploaded_on`,
        [req.recordId, type, name, content.length, new Uint8Array(content)],
      );
      res.status(201).json(rows[0]);
    },
  );

  return router;
}

export function documentRoutes(db) {
  const router = express.Router();
  router.param('id', idParam('document ID'));

  router.get('/missing', async (_req, res) => {
    res.json(await missingDocuments(db));
  });

  router.get('/:id/file', async (req, res) => {
    const { rows } = await db.query(
      'SELECT file_name, content FROM smart_hr.employee_documents WHERE id = $1', [req.recordId],
    );
    const document = found(rows, 'Document');
    const ascii = document.file_name.replace(/[^\x20-\x7e]|["\\]/g, '_');
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(document.file_name)}`,
      'X-Content-Type-Options': 'nosniff',
    });
    res.send(Buffer.from(document.content));
  });

  router.delete('/:id', async (req, res) => {
    const { rows } = await db.query(
      'DELETE FROM smart_hr.employee_documents WHERE id = $1 RETURNING id', [req.recordId],
    );
    found(rows, 'Document');
    res.sendStatus(204);
  });

  return router;
}
