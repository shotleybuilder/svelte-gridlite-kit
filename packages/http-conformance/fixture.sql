-- GridLite HTTP conformance fixture (@shotleybuilder/gridlite-http-conformance).
-- Generated from src/data.ts; don't edit by hand.
DROP TABLE IF EXISTS gridlite_conformance_employees;
CREATE TABLE gridlite_conformance_employees (
  code TEXT,
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  dept TEXT,
  salary INTEGER,
  bonus INTEGER,
  active BOOLEAN,
  hired DATE,
  meta JSONB
);
INSERT INTO gridlite_conformance_employees (code, id, name, dept, salary, bonus, active, hired, meta) VALUES
  ('A1', 1, 'Alice', 'Eng', 120000, NULL, TRUE, '2020-01-15'::date, '{"remote":true}'::jsonb),
  (NULL, 2, 'bob', 'Eng', 95000, NULL, FALSE, '2021-06-01'::date, NULL),
  ('C3', 3, 'Carol', 'Sales', NULL, NULL, TRUE, '2019-03-10'::date, '{"lead":true}'::jsonb),
  ('D4', 4, 'dave_x', 'Sales', 70000, NULL, NULL, '2022-11-30'::date, '{}'::jsonb),
  ('E5', 5, 'Eve 100%', '', 85000, NULL, TRUE, NULL, '{"remote":false}'::jsonb),
  (NULL, 6, 'Frank', NULL, NULL, NULL, FALSE, '2023-02-01'::date, NULL),
  ('G7', 7, 'grace', 'Marketing', 110000, NULL, TRUE, '2020-01-15'::date, '{"remote":true,"lead":true}'::jsonb),
  ('H8', 8, 'Heidi', 'Sales', 99000, NULL, FALSE, '2018-07-04'::date, NULL);
