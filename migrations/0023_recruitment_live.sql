-- Careers go-live (5 Dec 2026). Additive only: new nullable columns and one partial unique index. No data changes.
-- The 21 instructor vacancies and their assessments are added by the next migration (0024_instructor_vacancies.sql),
-- which can safely run more than once; ALTER TABLE cannot, so the columns live here.
--
-- vacancies.school_slug        the catalogue school a vacancy belongs to (shown and filtered on /career)
-- vacancies.planned_programme  the specialisation a teaching role covers when no existing programme matches it; the
--                              applicant's "Teaching" step then offers this specialisation
-- vacancies.seed_key           stable key for vacancies created by a seed migration (idempotent re-runs)
-- assessments.objective_time_limit_min  time limit for the multiple-choice section only, enforced on the server
-- assessments.approval_note    who approved this version and when (for example "Approved by the Owner, 5 Dec 2026")
-- assessment_items.section     "written", "objective" or "essay": the part of the assessment the item belongs to
-- assessment_items.word_limit  maximum words for a written answer or essay
-- assessment_attempts.objective_started_at / objective_deadline_at   the timed objective section of an attempt
ALTER TABLE vacancies ADD COLUMN school_slug TEXT REFERENCES schools(slug);
ALTER TABLE vacancies ADD COLUMN planned_programme TEXT;
ALTER TABLE vacancies ADD COLUMN seed_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS vacancies_seed_key ON vacancies(seed_key) WHERE seed_key IS NOT NULL;
ALTER TABLE assessments ADD COLUMN objective_time_limit_min INTEGER;
ALTER TABLE assessments ADD COLUMN approval_note TEXT;
ALTER TABLE assessment_items ADD COLUMN section TEXT;
ALTER TABLE assessment_items ADD COLUMN word_limit INTEGER;
ALTER TABLE assessment_attempts ADD COLUMN objective_started_at TEXT;
ALTER TABLE assessment_attempts ADD COLUMN objective_deadline_at TEXT;
