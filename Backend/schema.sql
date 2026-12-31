CREATE SCHEMA IF NOT EXISTS smart_hr;

CREATE TABLE IF NOT EXISTS smart_hr.employees (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    first_name varchar(80) NOT NULL,
    last_name varchar(80) NOT NULL,
    email varchar(254) NOT NULL UNIQUE,
    department varchar(100) NOT NULL,
    job_title varchar(100) NOT NULL,
    date_of_joining date NOT NULL,
    gender varchar(10) NOT NULL CHECK (gender IN ('Male', 'Female', 'Other')),
    date_of_birth date,
    phone varchar(15),
    personal_email varchar(254),
    address varchar(500),
    emergency_contact_name varchar(100),
    emergency_contact_phone varchar(15),
    pan_number varchar(10) UNIQUE,
    aadhaar_number varchar(12) UNIQUE,
    bank_account_number varchar(18),
    bank_ifsc varchar(11),
    blood_group varchar(3) CHECK (blood_group IN ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-')),
    marital_status varchar(10) CHECK (marital_status IN ('Single', 'Married', 'Divorced', 'Widowed')),
    basic_salary numeric(12, 2) NOT NULL DEFAULT 0 CHECK (basic_salary >= 0),
    hra numeric(12, 2) NOT NULL DEFAULT 0 CHECK (hra >= 0),
    other_allowances numeric(12, 2) NOT NULL DEFAULT 0 CHECK (other_allowances >= 0),
    -- Enrollment number on the eSSL device; when empty, the numeric employee ID is used.
    biometric_id varchar(20) UNIQUE
);

CREATE TABLE IF NOT EXISTS smart_hr.employee_documents (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    employee_id integer NOT NULL REFERENCES smart_hr.employees(id) ON DELETE CASCADE,
    document_type varchar(40) NOT NULL CHECK (document_type IN (
        'Aadhaar card', 'PAN card', 'Resume', 'Educational certificates',
        'Experience / relieving letter', 'Bank passbook / cancelled cheque', 'Passport photo'
    )),
    file_name varchar(200) NOT NULL,
    file_size integer NOT NULL CHECK (file_size > 0),
    content bytea NOT NULL,
    uploaded_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS employee_documents_employee ON smart_hr.employee_documents (employee_id);

CREATE TABLE IF NOT EXISTS smart_hr.holidays (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    holiday_date date NOT NULL UNIQUE,
    name varchar(100) NOT NULL
);

CREATE TABLE IF NOT EXISTS smart_hr.leave_requests (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    employee_id integer NOT NULL REFERENCES smart_hr.employees(id) ON DELETE CASCADE,
    leave_type varchar(20) NOT NULL CHECK (leave_type IN ('Casual', 'Medical', 'Paid', 'Maternity')),
    start_date date NOT NULL,
    end_date date NOT NULL,
    -- Working days for Casual/Medical/Paid, calendar days for Maternity.
    leave_days integer NOT NULL CHECK (leave_days > 0),
    paid_days integer NOT NULL DEFAULT 0 CHECK (paid_days >= 0),
    lwp_days integer NOT NULL DEFAULT 0 CHECK (lwp_days >= 0),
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

CREATE TABLE IF NOT EXISTS smart_hr.attendance (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    employee_id integer NOT NULL REFERENCES smart_hr.employees(id) ON DELETE CASCADE,
    attendance_date date NOT NULL,
    check_in time,
    check_out time,
    status varchar(20) NOT NULL CHECK (status IN ('Present', 'Half Day', 'Absent', 'Leave')),
    late_mark boolean NOT NULL DEFAULT false,
    early_going boolean NOT NULL DEFAULT false,
    half_day_type varchar(20)
        CHECK (half_day_type IN ('Before Lunch', 'After Lunch', 'Late Mark', 'Left Early')),
    leave_request_id integer REFERENCES smart_hr.leave_requests(id) ON DELETE SET NULL,
    leave_type varchar(20),
    leave_paid boolean,
    source varchar(20) NOT NULL DEFAULT 'Manual' CHECK (source IN ('Manual', 'Biometric', 'Leave', 'System')),
    remarks varchar(200),
    UNIQUE (employee_id, attendance_date),
    CHECK (check_out IS NULL OR (check_in IS NOT NULL AND check_out > check_in))
);

CREATE TABLE IF NOT EXISTS smart_hr.biometric_punches (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    biometric_id varchar(20) NOT NULL,
    punch_time timestamp NOT NULL,
    imported_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (biometric_id, punch_time)
);

CREATE TABLE IF NOT EXISTS smart_hr.payroll (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    employee_id integer NOT NULL REFERENCES smart_hr.employees(id) ON DELETE CASCADE,
    pay_month date NOT NULL CHECK (pay_month = date_trunc('month', pay_month)::date),
    basic_salary numeric(12, 2) NOT NULL CHECK (basic_salary >= 0),
    hra numeric(12, 2) NOT NULL DEFAULT 0 CHECK (hra >= 0),
    other_allowances numeric(12, 2) NOT NULL DEFAULT 0 CHECK (other_allowances >= 0),
    gross_salary numeric(12, 2) GENERATED ALWAYS AS (basic_salary + hra + other_allowances) STORED,
    attendance_deduction numeric(12, 2) NOT NULL DEFAULT 0 CHECK (attendance_deduction >= 0),
    other_deductions numeric(12, 2) NOT NULL DEFAULT 0 CHECK (other_deductions >= 0),
    net_salary numeric(12, 2) GENERATED ALWAYS AS (
        basic_salary + hra + other_allowances - attendance_deduction - other_deductions
    ) STORED,
    summary jsonb NOT NULL DEFAULT '{}',
    status varchar(20) NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft', 'Paid')),
    paid_at timestamptz,
    UNIQUE (employee_id, pay_month),
    CHECK (basic_salary + hra + other_allowances - attendance_deduction - other_deductions >= 0)
);
