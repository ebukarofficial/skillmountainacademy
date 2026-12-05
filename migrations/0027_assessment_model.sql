-- Prompt 12: assessment model. Additive only: new tables and nullable columns; nothing existing changes.
--
-- assessment_sets   One piece of work created ONCE for a programme (or a chosen group of its students) and issued to every
--                   student as their own assignment or quiz row (so the existing student and marking screens keep
--                   working). Category: weekly test, assignment, monthly exam or final exam (weights in app_settings,
--                   key 'assessment_weights'; Owner default 20/30/20/30).
-- question_bank     Questions per programme: multiple choice, true/false, short answer; tags and difficulty. Exams can
--                   draw a random selection per student (draw_json).
-- quizzes / assignments gain set_id (which set issued them), category, opens_at (not before) and, for quizzes,
--                   resit_of (an administrator allowed a resit; the original attempt is kept).
-- quiz_attempts.marks_json  per-question marks and feedback (automatic for objective questions, by hand for written).
CREATE TABLE IF NOT EXISTS assessment_sets (
  id             TEXT PRIMARY KEY,
  programme_slug TEXT NOT NULL,
  category       TEXT NOT NULL CHECK (category IN ('weekly_test', 'assignment', 'monthly_exam', 'final_exam')),
  form           TEXT NOT NULL CHECK (form IN ('quiz', 'assignment')),
  title          TEXT NOT NULL,
  instructions   TEXT,
  opens_at       TEXT NOT NULL,
  closes_at      TEXT NOT NULL,
  duration_min   INTEGER CHECK (duration_min IS NULL OR duration_min BETWEEN 1 AND 300),
  max_score      INTEGER NOT NULL,
  questions_json TEXT NOT NULL DEFAULT '[]',
  draw_json      TEXT NOT NULL DEFAULT '[]',
  audience       TEXT NOT NULL CHECK (audience IN ('programme', 'students')),
  students_json  TEXT NOT NULL DEFAULT '[]',
  instructor_id  TEXT REFERENCES users(id),
  created_by     TEXT NOT NULL REFERENCES users(id),
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS assessment_sets_programme ON assessment_sets(programme_slug, opens_at);
CREATE INDEX IF NOT EXISTS assessment_sets_instructor ON assessment_sets(instructor_id, opens_at);

CREATE TABLE IF NOT EXISTS question_bank (
  id             TEXT PRIMARY KEY,
  programme_slug TEXT NOT NULL,
  type           TEXT NOT NULL CHECK (type IN ('mcq', 'tf', 'short')),
  prompt         TEXT NOT NULL,
  options_json   TEXT,
  answer_json    TEXT NOT NULL,
  points         INTEGER NOT NULL DEFAULT 1 CHECK (points BETWEEN 1 AND 100),
  tags_json      TEXT NOT NULL DEFAULT '[]',
  difficulty     TEXT NOT NULL CHECK (difficulty IN ('easy', 'medium', 'hard')),
  created_by     TEXT NOT NULL REFERENCES users(id),
  created_at     TEXT NOT NULL,
  updated_by     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  archived_at    TEXT
);
CREATE INDEX IF NOT EXISTS question_bank_programme ON question_bank(programme_slug, archived_at, difficulty);

ALTER TABLE quizzes ADD COLUMN set_id TEXT REFERENCES assessment_sets(id);
ALTER TABLE quizzes ADD COLUMN category TEXT CHECK (category IS NULL OR category IN ('weekly_test', 'assignment', 'monthly_exam', 'final_exam'));
ALTER TABLE quizzes ADD COLUMN opens_at TEXT;
ALTER TABLE quizzes ADD COLUMN resit_of TEXT REFERENCES quizzes(id);
ALTER TABLE assignments ADD COLUMN set_id TEXT REFERENCES assessment_sets(id);
ALTER TABLE assignments ADD COLUMN category TEXT CHECK (category IS NULL OR category IN ('weekly_test', 'assignment', 'monthly_exam', 'final_exam'));
ALTER TABLE assignments ADD COLUMN opens_at TEXT;
ALTER TABLE quiz_attempts ADD COLUMN marks_json TEXT;

-- One issued copy per student per set (resits are separate rows that point at the original).
CREATE UNIQUE INDEX IF NOT EXISTS quizzes_set_student ON quizzes(set_id, student_id) WHERE set_id IS NOT NULL AND resit_of IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS assignments_set_student ON assignments(set_id, student_id) WHERE set_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS quizzes_set ON quizzes(set_id);
CREATE INDEX IF NOT EXISTS assignments_set ON assignments(set_id);
