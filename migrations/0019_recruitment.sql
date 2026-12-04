-- 0019: careers, recruitment and hiring (3 Dec 2026). ADDITIVE ONLY: new tables, indexes and triggers; no existing
-- table or row changes. Local and staging only until the Owner approves a deployment.
-- Design (docs/RECRUITMENT_PHASE_A_AUDIT_AND_PLAN.md; Owner decisions D-R1..D-R9, recommended options):
--   * recruitment is a CLOSED area: only the Owner holds it implicitly. Everybody else needs an Owner grant
--     (recruitment_access), so Super Administrators and unassigned administrators gain nothing automatically.
--   * applicants are NOT users: they reach their own applications with single-use emailed links (applicant_tokens)
--     that open a short applicant-only session (applicant_sessions). No account is created for an applicant.
--   * a hire never creates an account: an Owner-approved hiring decision issues an existing staff invitation.
--   * scores and pipeline history are append-only (triggers), so the original AI evaluation and every human change
--     are kept; ranking is computed per vacancy and assessment version when read, and every recalculation after a
--     score change is ALSO kept as an append-only snapshot (recruitment_rankings) for audit.
-- Revised 4 Dec 2026 (second recruitment brief) BEFORE any application outside local test databases: archive and
-- duplicate vacancies, job categories, offer prepared/declined and information-requested stages, extra candidate
-- fields, appeals, assessment accommodations (extra time), AI retry counter, interview questions and documents,
-- ranking snapshots and held (not sent) emails.

CREATE TABLE IF NOT EXISTS recruitment_access (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id),
  role        TEXT NOT NULL CHECK (role IN ('manager', 'reviewer')),
  reason      TEXT NOT NULL,
  granted_by  TEXT NOT NULL,
  granted_at  TEXT NOT NULL,
  revoked_at  TEXT,
  revoked_by  TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS recruitment_access_one_active ON recruitment_access(user_id) WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS vacancies (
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
  duplicated_from       TEXT REFERENCES vacancies(id)
);
CREATE INDEX IF NOT EXISTS vacancies_status ON vacancies(status, closes_at);

CREATE TABLE IF NOT EXISTS vacancy_team (
  id           TEXT PRIMARY KEY,
  vacancy_id   TEXT NOT NULL REFERENCES vacancies(id),
  user_id      TEXT NOT NULL REFERENCES users(id),
  assigned_by  TEXT NOT NULL,
  assigned_at  TEXT NOT NULL,
  ended_at     TEXT,
  ended_by     TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS vacancy_team_one_active ON vacancy_team(vacancy_id, user_id) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS vacancy_team_user ON vacancy_team(user_id, ended_at);

CREATE TABLE IF NOT EXISTS vacancy_programmes (
  vacancy_id      TEXT NOT NULL REFERENCES vacancies(id),
  programme_slug  TEXT NOT NULL,
  name_snapshot   TEXT NOT NULL,
  PRIMARY KEY (vacancy_id, programme_slug)
);

CREATE TABLE IF NOT EXISTS assessments (
  id              TEXT PRIMARY KEY,
  vacancy_id      TEXT NOT NULL REFERENCES vacancies(id),
  version         INTEGER NOT NULL,
  status          TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'retired')),
  objectives      TEXT,
  time_limit_min  INTEGER CHECK (time_limit_min IS NULL OR time_limit_min BETWEEN 5 AND 240),
  pass_mark       INTEGER NOT NULL DEFAULT 60 CHECK (pass_mark BETWEEN 0 AND 100),
  opens_at        TEXT,
  closes_at       TEXT,
  rubric_json     TEXT NOT NULL DEFAULT '[]',
  rubric_version  INTEGER NOT NULL DEFAULT 1,
  created_by      TEXT NOT NULL,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  activated_at    TEXT,
  activated_by    TEXT,
  UNIQUE (vacancy_id, version)
);
CREATE UNIQUE INDEX IF NOT EXISTS assessments_one_active ON assessments(vacancy_id) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS assessment_items (
  id             TEXT PRIMARY KEY,
  assessment_id  TEXT NOT NULL REFERENCES assessments(id),
  position       INTEGER NOT NULL,
  kind           TEXT NOT NULL CHECK (kind IN ('mcq', 'short', 'written', 'scenario', 'practical')),
  competency     TEXT NOT NULL,
  prompt         TEXT NOT NULL,
  options_json   TEXT,
  answer_key     TEXT,
  max_points     INTEGER NOT NULL DEFAULT 10 CHECK (max_points BETWEEN 1 AND 100),
  guide          TEXT
);
CREATE INDEX IF NOT EXISTS assessment_items_assessment ON assessment_items(assessment_id, position);

CREATE TABLE IF NOT EXISTS applicants (
  id             TEXT PRIMARY KEY,
  email          TEXT NOT NULL UNIQUE,
  full_name      TEXT,
  phone          TEXT,
  country        TEXT,
  city           TEXT,
  links_json     TEXT NOT NULL DEFAULT '{}',
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  anonymised_at  TEXT
);

CREATE TABLE IF NOT EXISTS applications (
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
CREATE UNIQUE INDEX IF NOT EXISTS applications_one_per_vacancy ON applications(applicant_id, vacancy_id) WHERE vacancy_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS applications_one_open_general ON applications(applicant_id) WHERE kind = 'general' AND status NOT IN ('withdrawn', 'closed', 'not_selected', 'hired');
CREATE INDEX IF NOT EXISTS applications_vacancy ON applications(vacancy_id, status, submitted_at);
CREATE INDEX IF NOT EXISTS applications_applicant ON applications(applicant_id);

CREATE TABLE IF NOT EXISTS application_programmes (
  application_id           TEXT NOT NULL REFERENCES applications(id),
  programme_slug           TEXT NOT NULL,
  name_snapshot            TEXT NOT NULL,
  lifecycle_snapshot       TEXT NOT NULL,
  teaching_experience      TEXT,
  professional_experience  TEXT,
  years                    INTEGER,
  qualifications           TEXT,
  tools                    TEXT,
  availability             TEXT,
  portfolio_url            TEXT,
  projects                 TEXT,
  industry_experience      TEXT,
  methodology              TEXT,
  outcomes                 TEXT,
  preferred_arrangement    TEXT,
  PRIMARY KEY (application_id, programme_slug)
);

CREATE TABLE IF NOT EXISTS application_documents (
  id              TEXT PRIMARY KEY,
  application_id  TEXT NOT NULL REFERENCES applications(id),
  kind            TEXT NOT NULL CHECK (kind IN ('cv', 'certificate', 'portfolio', 'reference', 'work_sample', 'interview_evaluation')),
  file_key        TEXT NOT NULL,
  file_name       TEXT NOT NULL,
  content_type    TEXT NOT NULL,
  size            INTEGER NOT NULL,
  interview_id    TEXT REFERENCES interviews(id),
  uploaded_by     TEXT NOT NULL,
  uploaded_at     TEXT NOT NULL,
  deleted_at      TEXT
);
CREATE INDEX IF NOT EXISTS application_documents_app ON application_documents(application_id, deleted_at);

CREATE TABLE IF NOT EXISTS applicant_tokens (
  token_hash    TEXT PRIMARY KEY,
  applicant_id  TEXT NOT NULL REFERENCES applicants(id),
  created_at    TEXT NOT NULL,
  expires_at    TEXT NOT NULL,
  used_at       TEXT
);
CREATE TABLE IF NOT EXISTS applicant_sessions (
  token_hash    TEXT PRIMARY KEY,
  applicant_id  TEXT NOT NULL REFERENCES applicants(id),
  created_at    TEXT NOT NULL,
  expires_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS applicant_sessions_expiry ON applicant_sessions(expires_at);

CREATE TABLE IF NOT EXISTS assessment_attempts (
  id              TEXT PRIMARY KEY,
  application_id  TEXT NOT NULL UNIQUE REFERENCES applications(id),
  assessment_id   TEXT NOT NULL REFERENCES assessments(id),
  status          TEXT NOT NULL CHECK (status IN ('in_progress', 'submitted', 'expired')),
  started_at      TEXT NOT NULL,
  deadline_at     TEXT,
  submitted_at    TEXT,
  score_status    TEXT NOT NULL DEFAULT 'pending' CHECK (score_status IN ('pending', 'scoring', 'scored', 'needs_review')),
  scoring_at      TEXT,
  score_tries     INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS assessment_attempts_scoring ON assessment_attempts(score_status, submitted_at);

CREATE TABLE IF NOT EXISTS assessment_responses (
  attempt_id   TEXT NOT NULL REFERENCES assessment_attempts(id),
  item_id      TEXT NOT NULL REFERENCES assessment_items(id),
  answer       TEXT NOT NULL,
  answered_at  TEXT NOT NULL,
  PRIMARY KEY (attempt_id, item_id)
);

CREATE TABLE IF NOT EXISTS assessment_scores (
  id                        TEXT PRIMARY KEY,
  attempt_id                TEXT NOT NULL REFERENCES assessment_attempts(id),
  source                    TEXT NOT NULL CHECK (source IN ('ai', 'human')),
  rubric_version            INTEGER NOT NULL,
  model                     TEXT,
  prompt_version            TEXT,
  overall                   REAL,
  competencies_json         TEXT NOT NULL,
  items_json                TEXT NOT NULL,
  summary                   TEXT,
  strengths_json            TEXT NOT NULL DEFAULT '[]',
  gaps_json                 TEXT NOT NULL DEFAULT '[]',
  interview_questions_json  TEXT NOT NULL DEFAULT '[]',
  needs_review              INTEGER NOT NULL DEFAULT 0,
  review_reasons_json       TEXT NOT NULL DEFAULT '[]',
  supersedes_id             TEXT REFERENCES assessment_scores(id),
  override_reason           TEXT,
  created_by                TEXT NOT NULL,
  created_at                TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS assessment_scores_attempt ON assessment_scores(attempt_id, created_at);
CREATE TRIGGER IF NOT EXISTS assessment_scores_no_update BEFORE UPDATE ON assessment_scores BEGIN SELECT RAISE(ABORT, 'assessment_scores_append_only'); END;
CREATE TRIGGER IF NOT EXISTS assessment_scores_no_delete BEFORE DELETE ON assessment_scores BEGIN SELECT RAISE(ABORT, 'assessment_scores_append_only'); END;

CREATE TABLE IF NOT EXISTS review_requests (
  id              TEXT PRIMARY KEY,
  application_id  TEXT NOT NULL REFERENCES applications(id),
  kind            TEXT NOT NULL DEFAULT 'review' CHECK (kind IN ('review', 'appeal')),
  reason          TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  created_at      TEXT NOT NULL,
  resolved_by     TEXT,
  resolved_at     TEXT,
  resolution      TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS review_requests_one_open ON review_requests(application_id) WHERE status = 'open';

CREATE TABLE IF NOT EXISTS recruitment_stage_history (
  id              TEXT PRIMARY KEY,
  application_id  TEXT NOT NULL REFERENCES applications(id),
  from_status     TEXT,
  to_status       TEXT NOT NULL,
  actor_id        TEXT NOT NULL,
  reason          TEXT,
  at              TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS recruitment_stage_history_app ON recruitment_stage_history(application_id, at);
CREATE TRIGGER IF NOT EXISTS recruitment_stage_history_no_update BEFORE UPDATE ON recruitment_stage_history BEGIN SELECT RAISE(ABORT, 'stage_history_append_only'); END;
CREATE TRIGGER IF NOT EXISTS recruitment_stage_history_no_delete BEFORE DELETE ON recruitment_stage_history BEGIN SELECT RAISE(ABORT, 'stage_history_append_only'); END;

CREATE TABLE IF NOT EXISTS recruitment_notes (
  id              TEXT PRIMARY KEY,
  application_id  TEXT NOT NULL REFERENCES applications(id),
  author_id       TEXT NOT NULL,
  body            TEXT NOT NULL,
  created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS recruitment_notes_app ON recruitment_notes(application_id, created_at);

CREATE TABLE IF NOT EXISTS interviews (
  id                   TEXT PRIMARY KEY,
  application_id       TEXT NOT NULL REFERENCES applications(id),
  round                TEXT NOT NULL,
  status               TEXT NOT NULL CHECK (status IN ('proposed', 'scheduled', 'completed', 'cancelled')),
  proposed_slots_json  TEXT NOT NULL DEFAULT '[]',
  scheduled_at         TEXT,
  duration_min         INTEGER NOT NULL DEFAULT 45,
  location             TEXT,
  outcome              TEXT,
  questions_json       TEXT NOT NULL DEFAULT '[]',
  created_by           TEXT NOT NULL,
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS interviews_app ON interviews(application_id);
CREATE TABLE IF NOT EXISTS interview_panel (
  interview_id  TEXT NOT NULL REFERENCES interviews(id),
  user_id       TEXT NOT NULL REFERENCES users(id),
  PRIMARY KEY (interview_id, user_id)
);
CREATE INDEX IF NOT EXISTS interview_panel_user ON interview_panel(user_id);
CREATE TABLE IF NOT EXISTS interview_evaluations (
  id              TEXT PRIMARY KEY,
  interview_id    TEXT NOT NULL REFERENCES interviews(id),
  evaluator_id    TEXT NOT NULL REFERENCES users(id),
  scores_json     TEXT NOT NULL,
  recommendation  TEXT NOT NULL CHECK (recommendation IN ('progress', 'hold', 'not_progress')),
  notes           TEXT,
  created_at      TEXT NOT NULL,
  UNIQUE (interview_id, evaluator_id)
);

CREATE TABLE IF NOT EXISTS hiring_decisions (
  id                      TEXT PRIMARY KEY,
  application_id          TEXT NOT NULL UNIQUE REFERENCES applications(id),
  job_title               TEXT NOT NULL,
  department_slug         TEXT REFERENCES departments(slug),
  employment_arrangement  TEXT NOT NULL,
  start_date              TEXT NOT NULL,
  account_role            TEXT NOT NULL CHECK (account_role IN ('instructor', 'admin')),
  admin_role              TEXT,
  reason                  TEXT NOT NULL,
  status                  TEXT NOT NULL CHECK (status IN ('pending_approval', 'approved', 'rejected')),
  recommended_by          TEXT NOT NULL,
  recommended_at          TEXT NOT NULL,
  decided_by              TEXT,
  decided_at              TEXT,
  decision_comment        TEXT,
  invitation_id           TEXT REFERENCES staff_invitations(id)
);

CREATE TABLE IF NOT EXISTS recruitment_outbox (
  id              TEXT PRIMARY KEY,
  application_id  TEXT REFERENCES applications(id),
  kind            TEXT NOT NULL,
  to_email        TEXT NOT NULL,
  subject         TEXT NOT NULL,
  body_html       TEXT NOT NULL,
  status          TEXT NOT NULL CHECK (status IN ('sent', 'skipped', 'held')),
  created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS recruitment_outbox_created ON recruitment_outbox(created_at);

-- Ranking history: each recalculation after a score is added (AI or a person's correction) is kept, never changed.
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
