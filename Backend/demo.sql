-- Fictional sample data. Safe to run more than once.

INSERT INTO smart_hr.employees (
    first_name, last_name, email, department, job_title, date_of_joining, gender, date_of_birth,
    phone, personal_email, address, emergency_contact_name, emergency_contact_phone,
    pan_number, aadhaar_number, bank_account_number, bank_ifsc, blood_group, marital_status,
    basic_salary, hra, other_allowances
)
VALUES
    ('Aarav', 'Demo', 'aarav@example.com', 'Engineering', 'Software Engineer', '2023-04-03', 'Male', '1995-06-14',
     '9876500001', 'aarav.personal@example.com', '12 Demo Street, Pune', 'Rohan Demo', '9876500011',
     'AAAPD1234A', '100000000001', '000111222333', 'DEMO0000001', 'B+', 'Single', 45000, 18000, 5000),
    ('Diya', 'Demo', 'diya@example.com', 'Human Resources', 'HR Coordinator', '2022-11-14', 'Female', '1993-02-22',
     '9876500002', 'diya.personal@example.com', '34 Sample Road, Mumbai', 'Anil Demo', '9876500012',
     'AAAPD1234B', '100000000002', '000111222334', 'DEMO0000001', 'O+', 'Married', 32000, 12800, 3000),
    ('Kabir', 'Demo', 'kabir@example.com', 'Finance', 'Payroll Analyst', '2024-01-08', 'Male', '1997-09-05',
     '9876500003', NULL, '56 Example Lane, Nashik', 'Sara Demo', '9876500013',
     'AAAPD1234C', '100000000003', '000111222335', 'DEMO0000001', 'A+', 'Single', 36000, 14400, 3500),
    ('Meera', 'Demo', 'meera@example.com', 'Operations', 'Operations Associate', '2024-06-17', 'Female', '1996-12-30',
     '9876500004', 'meera.personal@example.com', '78 Test Nagar, Nagpur', 'Vikram Demo', '9876500014',
     NULL, NULL, NULL, NULL, 'AB+', 'Married', 26000, 10400, 2500)
ON CONFLICT (email) DO NOTHING;

INSERT INTO smart_hr.holidays (holiday_date, name)
SELECT make_date(y, v.month, v.day), v.name
FROM generate_series(extract(year FROM CURRENT_DATE)::int - 1, extract(year FROM CURRENT_DATE)::int + 1) AS y
CROSS JOIN (VALUES
    (1, 26, 'Republic Day'),
    (5, 1, 'Maharashtra Day'),
    (8, 15, 'Independence Day'),
    (10, 2, 'Gandhi Jayanti'),
    (12, 25, 'Christmas')
) AS v(month, day, name)
ON CONFLICT (holiday_date) DO NOTHING;

-- Leave requests are placed relative to the current week so the demo always has recent and upcoming leave.
INSERT INTO smart_hr.leave_requests (employee_id, leave_type, start_date, end_date, leave_days, paid_days, reason, status)
SELECT e.id, v.leave_type, s.start_date, s.start_date + v.length - 1, w.days,
    CASE WHEN v.status = 'Approved' THEN w.days ELSE 0 END, v.reason, v.status
FROM (VALUES
    ('meera@example.com', 'Medical', -1, 2, 2, 'Recovering from seasonal flu.', 'Approved'),
    ('aarav@example.com', 'Casual', -3, 3, 2, 'Family function out of town.', 'Approved'),
    ('aarav@example.com', 'Casual', 1, 0, 2, 'Sister''s wedding preparations.', 'Pending'),
    ('diya@example.com', 'Paid', 2, 0, 5, 'Planned family vacation.', 'Pending'),
    ('kabir@example.com', 'Casual', -2, 0, 1, 'Personal bank errand.', 'Rejected')
) AS v(email, leave_type, week_offset, weekday_offset, length, reason, status)
JOIN smart_hr.employees e ON e.email = v.email
CROSS JOIN LATERAL (
    SELECT (date_trunc('week', CURRENT_DATE)::date + v.week_offset * 7 + v.weekday_offset) AS start_date
) s
CROSS JOIN LATERAL (
    SELECT count(*)::int AS days
    FROM generate_series(s.start_date, s.start_date + v.length - 1, interval '1 day') AS d
    WHERE extract(isodow FROM d) < 6
      AND NOT EXISTS (SELECT 1 FROM smart_hr.holidays h WHERE h.holiday_date = d::date)
) w
WHERE w.days > 0
  AND NOT EXISTS (SELECT 1 FROM smart_hr.leave_requests l WHERE l.employee_id = e.id AND l.reason = v.reason);

INSERT INTO smart_hr.leave_approval_history (leave_request_id, decision, comment)
SELECT l.id, l.status, v.comment
FROM smart_hr.leave_requests l
JOIN (VALUES
    ('Recovering from seasonal flu.', 'Auto-approved: medical leave does not need approval.'),
    ('Family function out of town.', 'Enjoy the function.'),
    ('Personal bank errand.', 'Payroll closing day. Please choose another date.')
) AS v(reason, comment) ON v.reason = l.reason
WHERE l.status IN ('Approved', 'Rejected')
  AND NOT EXISTS (SELECT 1 FROM smart_hr.leave_approval_history h WHERE h.leave_request_id = l.id);

INSERT INTO smart_hr.attendance (employee_id, attendance_date, status, leave_request_id, leave_type, leave_paid, source)
SELECT l.employee_id, d::date, 'Leave', l.id, l.leave_type, true, 'Leave'
FROM smart_hr.leave_requests l
CROSS JOIN generate_series(l.start_date, l.end_date, interval '1 day') AS d
WHERE l.status = 'Approved'
  AND extract(isodow FROM d) < 6
  AND NOT EXISTS (SELECT 1 FROM smart_hr.holidays h WHERE h.holiday_date = d::date)
ON CONFLICT (employee_id, attendance_date) DO NOTHING;

-- Device-style attendance for last month and this month (until yesterday), with a repeatable mix of
-- normal days, late marks, early going, half days, and absences.
INSERT INTO smart_hr.attendance (employee_id, attendance_date, check_in, check_out, status, late_mark,
    early_going, half_day_type, source)
SELECT e.id, d::date, p.check_in, p.check_out, p.status, p.late_mark, p.early_going, p.half_day_type,
    CASE WHEN p.status = 'Absent' THEN 'System' ELSE 'Biometric' END
FROM smart_hr.employees e
CROSS JOIN generate_series(
    GREATEST(date_trunc('month', CURRENT_DATE) - interval '1 month', e.date_of_joining::timestamp),
    CURRENT_DATE - 1, interval '1 day'
) AS d
CROSS JOIN LATERAL (SELECT (e.id * 7 + extract(doy FROM d)::int) % 13 AS k) h
CROSS JOIN LATERAL (
    SELECT * FROM (VALUES
        (0, NULL::time, NULL::time, 'Absent', false, false, NULL),
        (1, '10:48'::time, '18:35'::time, 'Half Day', true, false, 'Late Mark'),
        (2, '10:05'::time, '17:50'::time, 'Present', false, true, NULL),
        (3, '09:58'::time, '13:20'::time, 'Half Day', false, false, 'Before Lunch'),
        (4, '14:25'::time, '18:40'::time, 'Half Day', true, false, 'After Lunch')
    ) AS v(k, check_in, check_out, status, late_mark, early_going, half_day_type)
    WHERE v.k = LEAST(h.k, 5)
    UNION ALL
    SELECT 5, '09:55'::time, '18:40'::time, 'Present', false, false, NULL WHERE h.k >= 5
) p
WHERE e.email LIKE '%@example.com'
  AND extract(isodow FROM d) < 6
  AND NOT EXISTS (SELECT 1 FROM smart_hr.holidays hd WHERE hd.holiday_date = d::date)
ON CONFLICT (employee_id, attendance_date) DO NOTHING;

-- Today's punches so far (only on working days).
INSERT INTO smart_hr.attendance (employee_id, attendance_date, check_in, status, late_mark, half_day_type, source)
SELECT e.id, CURRENT_DATE, v.check_in::time, v.status, v.late_mark, v.half_day_type, 'Biometric'
FROM (VALUES
    ('aarav@example.com', '09:52', 'Present', false, NULL),
    ('diya@example.com', '10:12', 'Present', false, NULL),
    ('kabir@example.com', '10:41', 'Half Day', true, 'Late Mark')
) AS v(email, check_in, status, late_mark, half_day_type)
JOIN smart_hr.employees e ON e.email = v.email
WHERE extract(isodow FROM CURRENT_DATE) < 6
  AND NOT EXISTS (SELECT 1 FROM smart_hr.holidays h WHERE h.holiday_date = CURRENT_DATE)
ON CONFLICT (employee_id, attendance_date) DO NOTHING;
