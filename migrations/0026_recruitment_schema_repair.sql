-- Recruitment schema repair (5 Dec 2026). Restores the parts of the revised 0019_recruitment.sql (4 Dec 2026) that
-- production never received: production applied the first 0019 on 3 Dec, and D1 does not re-run a migration whose name
-- is already recorded. Without these the admin and careers screens fail where they use them (archive or duplicate a
-- vacancy, the offer and information-requested stages, extra candidate fields, extra time, interview questions and
-- documents, appeals, AI retry counts, held emails, ranking history).
--
-- Added columns (empty or with their defaults; nothing existing changes):
--   applications: years_experience, certifications, employment_history, competencies, source, extra_minutes
--   application_programmes: methodology, outcomes, preferred_arrangement
--   application_documents.interview_id, assessment_attempts.score_tries, review_requests.kind, interviews.questions_json
-- New table: recruitment_rankings (append-only ranking history).
-- Rebuilt with wider status lists (SQLite cannot change a CHECK in place). Every row and value is copied unchanged:
--   vacancies (adds 'archived'), applications (adds 'offer_prepared', 'offer_declined', 'info_requested'),
--   recruitment_outbox (adds 'held').
-- How a rebuild works here: the rows are first copied to a holding table, the old table is dropped, the new one is
-- created under the same name and the rows are copied back with the same ids, then the holding table is dropped.
-- Foreign keys stay on; PRAGMA defer_foreign_keys (as Cloudflare documents for D1 migrations) lets the references from
-- other tables wait until the rows are back, and the migration only commits if every reference resolves again. The
-- table is never renamed, so no other table's definition changes.
PRAGMA defer_foreign_keys = true;

-- ---- vacancies ----
CREATE TABLE vacancies_hold AS SELECT * FROM vacancies;
DROP TABLE vacancies;
CREATE TABLE vacancies (
  id                    TEXT PRIMARY KEY,
  slug                  TEXT NOT NULL UNIQUE,
  title                 TEXT NOT NULL,
  department_slug       TEXT REFERENCES departments(slug),
  kind                  TEXT NOT NULL CHECK (kind IN ('instructor', 'staff')),
  category              TEXT NOT NULL DEFAULT 'general' CHECK (category IN ('academic', 'institutional', 'technology', 'general')),
  employment_type       TEXT NOT NULL CHECK (employment_type IN ('full_time', 'part_time', 'contract', 'internship', 'volunteer')),
  work_arrangement      TEXT NOT NULL CHECK (work_arrangement IN ('remote', 'hybrid', 'on_site')),
  location              TEXT,
  experience_level      TEXT NOT NULL CHECK (experience_level IN ('entry', 'mid', 'senior', 'lead')),
  summary               TEXT NOT NULL,
  description           TEXT,
  responsibilities_json TEXT NOT NULL DEFAULT '[]',
  education_json        TEXT NOT NULL DEFAULT '[]',
  skills_required_json  TEXT NOT NULL DEFAULT '[]',
  skills_desirable_json TEXT NOT NULL DEFAULT '[]',
  interview_stages_json TEXT NOT NULL DEFAULT '[]',
  positions             INTEGER NOT NULL DEFAULT 1 CHECK (positions BETWEEN 1 AND 500),
  opens_at              TEXT,
  closes_at             TEXT,
  compensation_text     TEXT,
  compensation_approved INTEGER NOT NULL DEFAULT 0,
  status                TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'paused', 'closed', 'archived')),
  version               INTEGER NOT NULL DEFAULT 1,
  created_by            TEXT NOT NULL,
  created_at            TEXT NOT NULL,
  updated_by            TEXT NOT NULL,
  updated_at            TEXT NOT NULL,
  published_at          TEXT,
  duplicated_from       TEXT REFERENCES vacancies(id),
  school_slug           TEXT REFERENCES schools(slug),
  planned_programme     TEXT,
  seed_key              TEXT
);
INSERT INTO vacancies (id, slug, title, department_slug, kind, category, employment_type, work_arrangement, location, experience_level, summary, description,
  responsibilities_json, education_json, skills_required_json, skills_desirable_json, interview_stages_json, positions, opens_at, closes_at, compensation_text,
  compensation_approved, status, version, created_by, created_at, updated_by, updated_at, published_at, duplicated_from, school_slug, planned_programme, seed_key)
SELECT id, slug, title, department_slug, kind, COALESCE(category, 'general'), employment_type, work_arrangement, location, experience_level, summary, description,
  responsibilities_json, education_json, skills_required_json, skills_desirable_json, interview_stages_json, positions, opens_at, closes_at, compensation_text,
  compensation_approved, status, version, created_by, created_at, updated_by, updated_at, published_at, duplicated_from, school_slug, planned_programme, seed_key
FROM vacancies_hold;
DROP TABLE vacancies_hold;
CREATE INDEX IF NOT EXISTS vacancies_status ON vacancies(status, closes_at);
CREATE UNIQUE INDEX IF NOT EXISTS vacancies_seed_key ON vacancies(seed_key) WHERE seed_key IS NOT NULL;

-- ---- applications ----
CREATE TABLE applications_hold AS SELECT * FROM applications;
DROP TABLE applications;
CREATE TABLE applications (
  id                     TEXT PRIMARY KEY,
  ref                    TEXT NOT NULL UNIQUE,
  applicant_id           TEXT NOT NULL REFERENCES applicants(id),
  vacancy_id             TEXT REFERENCES vacancies(id),
  kind                   TEXT NOT NULL CHECK (kind IN ('vacancy', 'general')),
  status                 TEXT NOT NULL DEFAULT 'started' CHECK (status IN ('started', 'submitted', 'awaiting_assessment', 'assessment_in_progress', 'assessment_completed',
                           'awaiting_review', 'shortlisted', 'interview_invited', 'interview_scheduled', 'interview_completed', 'practical_evaluation', 'reference_check',
                           'final_review', 'offer_prepared', 'offer_issued', 'offer_accepted', 'offer_declined', 'hired', 'not_selected', 'withdrawn', 'closed', 'info_requested')),
  experience             TEXT,
  education              TEXT,
  skills_json            TEXT NOT NULL DEFAULT '[]',
  motivation             TEXT,
  years_experience       INTEGER CHECK (years_experience IS NULL OR years_experience BETWEEN 0 AND 60),
  certifications         TEXT,
  employment_history     TEXT,
  competencies           TEXT,
  source                 TEXT,
  accommodation_request  TEXT,
  extra_minutes          INTEGER NOT NULL DEFAULT 0 CHECK (extra_minutes BETWEEN 0 AND 240),
  consent_json           TEXT,
  assessment_id          TEXT REFERENCES assessments(id),
  submitted_at           TEXT,
  reminder_sent_at       TEXT,
  withdrawn_at           TEXT,
  created_at             TEXT NOT NULL,
  updated_at             TEXT NOT NULL
);
INSERT INTO applications (id, ref, applicant_id, vacancy_id, kind, status, experience, education, skills_json, motivation, accommodation_request,
  consent_json, assessment_id, submitted_at, reminder_sent_at, withdrawn_at, created_at, updated_at)
SELECT id, ref, applicant_id, vacancy_id, kind, status, experience, education, skills_json, motivation, accommodation_request,
  consent_json, assessment_id, submitted_at, reminder_sent_at, withdrawn_at, created_at, updated_at
FROM applications_hold;
DROP TABLE applications_hold;
CREATE UNIQUE INDEX IF NOT EXISTS applications_one_per_vacancy ON applications(applicant_id, vacancy_id) WHERE vacancy_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS applications_one_open_general ON applications(applicant_id) WHERE kind = 'general' AND status NOT IN ('withdrawn', 'closed', 'not_selected', 'hired');
CREATE INDEX IF NOT EXISTS applications_vacancy ON applications(vacancy_id, status, submitted_at);
CREATE INDEX IF NOT EXISTS applications_applicant ON applications(applicant_id);

-- ---- recruitment_outbox ----
CREATE TABLE recruitment_outbox_hold AS SELECT * FROM recruitment_outbox;
DROP TABLE recruitment_outbox;
CREATE TABLE recruitment_outbox (
  id              TEXT PRIMARY KEY,
  application_id  TEXT REFERENCES applications(id),
  kind            TEXT NOT NULL,
  to_email        TEXT NOT NULL,
  subject         TEXT NOT NULL,
  body_html       TEXT NOT NULL,
  status          TEXT NOT NULL CHECK (status IN ('sent', 'skipped', 'held')),
  created_at      TEXT NOT NULL
);
INSERT INTO recruitment_outbox (id, application_id, kind, to_email, subject, body_html, status, created_at)
SELECT id, application_id, kind, to_email, subject, body_html, status, created_at FROM recruitment_outbox_hold;
DROP TABLE recruitment_outbox_hold;
CREATE INDEX IF NOT EXISTS recruitment_outbox_created ON recruitment_outbox(created_at);

-- ---- added columns ----
ALTER TABLE application_programmes ADD COLUMN methodology TEXT;
ALTER TABLE application_programmes ADD COLUMN outcomes TEXT;
ALTER TABLE application_programmes ADD COLUMN preferred_arrangement TEXT;
ALTER TABLE application_documents ADD COLUMN interview_id TEXT REFERENCES interviews(id);
ALTER TABLE assessment_attempts ADD COLUMN score_tries INTEGER NOT NULL DEFAULT 0;
ALTER TABLE review_requests ADD COLUMN kind TEXT NOT NULL DEFAULT 'review' CHECK (kind IN ('review', 'appeal'));
ALTER TABLE interviews ADD COLUMN questions_json TEXT NOT NULL DEFAULT '[]';

-- ---- ranking history ----
CREATE TABLE IF NOT EXISTS recruitment_rankings (
  id             TEXT PRIMARY KEY,
  vacancy_id     TEXT NOT NULL REFERENCES vacancies(id),
  assessment_id  TEXT NOT NULL REFERENCES assessments(id),
  reason         TEXT NOT NULL,
  actor_id       TEXT NOT NULL,
  rows_json      TEXT NOT NULL,
  computed_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS recruitment_rankings_vacancy ON recruitment_rankings(vacancy_id, assessment_id, computed_at);
CREATE TRIGGER IF NOT EXISTS recruitment_rankings_no_update BEFORE UPDATE ON recruitment_rankings BEGIN SELECT RAISE(ABORT, 'rankings_append_only'); END;
CREATE TRIGGER IF NOT EXISTS recruitment_rankings_no_delete BEFORE DELETE ON recruitment_rankings BEGIN SELECT RAISE(ABORT, 'rankings_append_only'); END;
