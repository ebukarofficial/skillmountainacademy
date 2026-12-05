-- Added by hand by the Owner on 5 Dec 2026 and already applied to production: migration 0024 (the 21 instructor
-- vacancies) writes vacancies.category, which production did not have. Production ran the first version of
-- 0019_recruitment.sql (3 Dec 2026); a revised 0019 (4 Dec 2026, archive and duplicate vacancies, job categories and more)
-- was never applied there because D1 records migrations by name. The rest of that revision is restored by
-- 0026_recruitment_schema_repair.sql, which also rebuilds vacancies (so the exact wording of these two columns does
-- not matter once 0026 has run). Keep this file name: it is recorded in production's d1_migrations table.
ALTER TABLE vacancies ADD COLUMN category TEXT NOT NULL DEFAULT 'general' CHECK (category IN ('academic', 'institutional', 'technology', 'general'));
ALTER TABLE vacancies ADD COLUMN duplicated_from TEXT REFERENCES vacancies(id);
