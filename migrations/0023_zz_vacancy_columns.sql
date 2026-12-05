-- Adds the two vacancies columns that 0024_instructor_vacancies.sql needs.
-- Named 0023_zz so it runs after both 0023 files and before 0024.
ALTER TABLE vacancies ADD COLUMN category TEXT;
ALTER TABLE vacancies ADD COLUMN duplicated_from TEXT;
UPDATE vacancies SET category = 'academic' WHERE category IS NULL AND kind = 'instructor';