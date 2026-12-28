INSERT INTO smart_hr.employees (first_name, last_name, email, department, job_title)
VALUES
    ('Aarav', 'Demo', 'aarav@example.com', 'Engineering', 'Software Engineer'),
    ('Diya', 'Demo', 'diya@example.com', 'Human Resources', 'HR Coordinator'),
    ('Kabir', 'Demo', 'kabir@example.com', 'Finance', 'Payroll Analyst'),
    ('Meera', 'Demo', 'meera@example.com', 'Operations', 'Operations Associate')
ON CONFLICT (email) DO NOTHING;

INSERT INTO smart_hr.attendance (employee_id, attendance_date, check_in, check_out, status)
SELECT e.id, CURRENT_DATE + v.day_offset, v.check_in::time, v.check_out::time, v.status
FROM (VALUES
    ('aarav@example.com', 0, '09:28', '18:32', 'Present'),
    ('diya@example.com', 0, '09:46', NULL, 'Remote'),
    ('kabir@example.com', 0, '10:05', NULL, 'Present'),
    ('meera@example.com', 0, NULL, NULL, 'On Leave'),
    ('aarav@example.com', -1, '09:31', '18:20', 'Present'),
    ('diya@example.com', -1, '09:40', '18:05', 'Present'),
    ('kabir@example.com', -1, '09:55', '13:30', 'Half Day'),
    ('meera@example.com', -1, '09:15', '17:58', 'Present')
) AS v(email, day_offset, check_in, check_out, status)
JOIN smart_hr.employees e ON e.email = v.email
ON CONFLICT (employee_id, attendance_date) DO NOTHING;

INSERT INTO smart_hr.leave_requests (employee_id, leave_type, start_date, end_date, reason, status)
SELECT e.id, v.leave_type, CURRENT_DATE + v.start_offset, CURRENT_DATE + v.end_offset, v.reason, v.status
FROM (VALUES
    ('meera@example.com', 'Sick', 0, 1, 'Recovering from seasonal flu.', 'Approved'),
    ('aarav@example.com', 'Casual', 7, 8, 'Family function out of town.', 'Pending'),
    ('diya@example.com', 'Earned', 14, 18, 'Planned family vacation.', 'Pending'),
    ('kabir@example.com', 'Casual', -10, -10, 'Personal bank errand.', 'Rejected')
) AS v(email, leave_type, start_offset, end_offset, reason, status)
JOIN smart_hr.employees e ON e.email = v.email
WHERE NOT EXISTS (
    SELECT 1 FROM smart_hr.leave_requests l WHERE l.employee_id = e.id AND l.reason = v.reason
);

INSERT INTO smart_hr.leave_approval_history (leave_request_id, decision, comment)
SELECT l.id, l.status, v.comment
FROM smart_hr.leave_requests l
JOIN (VALUES
    ('Recovering from seasonal flu.', 'Get well soon.'),
    ('Personal bank errand.', 'Payroll closing day. Please choose another date.')
) AS v(reason, comment) ON v.reason = l.reason
WHERE l.status IN ('Approved', 'Rejected')
  AND NOT EXISTS (SELECT 1 FROM smart_hr.leave_approval_history h WHERE h.leave_request_id = l.id);

INSERT INTO smart_hr.payroll (employee_id, pay_month, basic_salary, allowances, deductions, status, paid_at)
SELECT e.id,
    (date_trunc('month', CURRENT_DATE) - m.months_back * interval '1 month')::date,
    v.basic_salary, v.allowances, v.deductions,
    CASE WHEN m.months_back = 0 THEN 'Draft' ELSE 'Paid' END,
    CASE WHEN m.months_back = 0 THEN NULL ELSE date_trunc('month', CURRENT_DATE) - interval '1 day' END
FROM (VALUES
    ('aarav@example.com', 60000, 8000, 5200),
    ('diya@example.com', 42000, 6000, 3600),
    ('kabir@example.com', 48000, 7000, 4300),
    ('meera@example.com', 36000, 5000, 2900)
) AS v(email, basic_salary, allowances, deductions)
CROSS JOIN (VALUES (0), (1)) AS m(months_back)
JOIN smart_hr.employees e ON e.email = v.email
ON CONFLICT (employee_id, pay_month) DO NOTHING;
