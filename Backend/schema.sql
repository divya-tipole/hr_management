CREATE SCHEMA IF NOT EXISTS smart_hr;

CREATE TABLE IF NOT EXISTS smart_hr.employees (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    first_name varchar(80) NOT NULL,
    last_name varchar(80) NOT NULL,
    email varchar(254) NOT NULL UNIQUE,
    department varchar(100) NOT NULL,
    job_title varchar(100) NOT NULL
);

CREATE TABLE IF NOT EXISTS smart_hr.attendance (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    employee_id integer NOT NULL REFERENCES smart_hr.employees(id) ON DELETE CASCADE,
    attendance_date date NOT NULL,
    check_in time,
    check_out time,
    status varchar(20) NOT NULL
        CHECK (status IN ('Present', 'Remote', 'Half Day', 'Absent', 'On Leave')),
    UNIQUE (employee_id, attendance_date),
    CHECK (check_out IS NULL OR (check_in IS NOT NULL AND check_out > check_in))
);

CREATE TABLE IF NOT EXISTS smart_hr.leave_requests (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    employee_id integer NOT NULL REFERENCES smart_hr.employees(id) ON DELETE CASCADE,
    leave_type varchar(20) NOT NULL CHECK (leave_type IN ('Casual', 'Sick', 'Earned', 'Unpaid')),
    start_date date NOT NULL,
    end_date date NOT NULL,
    reason varchar(500) NOT NULL,
    status varchar(20) NOT NULL DEFAULT 'Pending'
        CHECK (status IN ('Pending', 'Approved', 'Rejected')),
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (end_date >= start_date)
);

CREATE INDEX IF NOT EXISTS leave_requests_employee_dates
    ON smart_hr.leave_requests (employee_id, start_date, end_date);

CREATE TABLE IF NOT EXISTS smart_hr.leave_approval_history (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    leave_request_id integer NOT NULL REFERENCES smart_hr.leave_requests(id) ON DELETE CASCADE,
    decision varchar(20) NOT NULL CHECK (decision IN ('Approved', 'Rejected')),
    comment varchar(500),
    decided_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS smart_hr.payroll (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    employee_id integer NOT NULL REFERENCES smart_hr.employees(id) ON DELETE CASCADE,
    pay_month date NOT NULL CHECK (pay_month = date_trunc('month', pay_month)::date),
    basic_salary numeric(12, 2) NOT NULL CHECK (basic_salary >= 0),
    allowances numeric(12, 2) NOT NULL DEFAULT 0 CHECK (allowances >= 0),
    deductions numeric(12, 2) NOT NULL DEFAULT 0 CHECK (deductions >= 0),
    net_salary numeric(12, 2) GENERATED ALWAYS AS (basic_salary + allowances - deductions) STORED,
    status varchar(20) NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft', 'Paid')),
    paid_at timestamptz,
    UNIQUE (employee_id, pay_month),
    CHECK (basic_salary + allowances - deductions >= 0)
);
