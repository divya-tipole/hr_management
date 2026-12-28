import express from 'express';
import { found, HttpError, idParam, requiredText } from '../validation.js';

const columns = 'id, first_name, last_name, email, department, job_title';

function employeeValues(body = {}) {
  const email = requiredText(body.email, 'Email', 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Enter a valid email address.');
  return [
    requiredText(body.first_name, 'First name', 80),
    requiredText(body.last_name, 'Last name', 80),
    email,
    requiredText(body.department, 'Department', 100),
    requiredText(body.job_title, 'Job title', 100),
  ];
}

export function employeeRoutes(db) {
  const router = express.Router();
  router.param('id', idParam('employee ID'));

  router.get('/', async (_req, res) => {
    const { rows } = await db.query(
      `SELECT ${columns} FROM smart_hr.employees ORDER BY last_name, first_name, id`,
    );
    res.json(rows);
  });

  router.get('/:id', async (req, res) => {
    const { rows } = await db.query(
      `SELECT ${columns} FROM smart_hr.employees WHERE id = $1`, [req.recordId],
    );
    res.json(found(rows, 'Employee'));
  });

  router.post('/', async (req, res) => {
    const { rows } = await db.query(
      `INSERT INTO smart_hr.employees (first_name, last_name, email, department, job_title)
       VALUES ($1, $2, $3, $4, $5) RETURNING ${columns}`, employeeValues(req.body),
    );
    res.location(`/api/employees/${rows[0].id}`).status(201).json(rows[0]);
  });

  router.put('/:id', async (req, res) => {
    const { rows } = await db.query(
      `UPDATE smart_hr.employees
       SET first_name = $1, last_name = $2, email = $3, department = $4, job_title = $5
       WHERE id = $6 RETURNING ${columns}`, [...employeeValues(req.body), req.recordId],
    );
    res.json(found(rows, 'Employee'));
  });

  router.delete('/:id', async (req, res) => {
    const { rows } = await db.query(
      'DELETE FROM smart_hr.employees WHERE id = $1 RETURNING id', [req.recordId],
    );
    found(rows, 'Employee');
    res.sendStatus(204);
  });

  return router;
}
