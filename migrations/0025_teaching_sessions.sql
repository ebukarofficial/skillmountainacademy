-- Prompt 11, teaching sessions (5 Dec 2026). Additive only: two new tables and two nullable columns. No data changes.
--
-- session_notes             the instructor's notes for one class. "notes" are private to the teaching staff; "summary" is
--                           what the student may read, and only while "shared" is 1. One row per class.
-- academy_holidays          dates (Lagos) on which no class runs. Adding one cancels that day's classes and tells the
--                           students and instructors; removing it (before the date) restores them.
-- class_sessions.auto_cancel  why the platform (not a person) cancelled a class: "holiday" or "enrolment" (the enrolment
--                           was paused, completed or withdrawn). Lets the platform restore exactly those classes.
-- class_sessions.holiday_date the holiday that cancelled the class (YYYY-MM-DD), when auto_cancel = 'holiday'.

CREATE TABLE IF NOT EXISTS session_notes (
  session_id    TEXT PRIMARY KEY REFERENCES class_sessions(id) ON DELETE CASCADE,
  enrolment_id  TEXT NOT NULL REFERENCES enrolments(id),
  student_id    TEXT NOT NULL REFERENCES users(id),
  instructor_id TEXT NOT NULL REFERENCES users(id),
  notes         TEXT,
  summary       TEXT,
  shared        INTEGER NOT NULL DEFAULT 0 CHECK (shared IN (0, 1)),
  shared_at     TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  updated_by    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS session_notes_student ON session_notes(student_id, shared, updated_at);
CREATE INDEX IF NOT EXISTS session_notes_enrolment ON session_notes(enrolment_id, updated_at);

CREATE TABLE IF NOT EXISTS academy_holidays (
  date       TEXT PRIMARY KEY,               -- YYYY-MM-DD, Lagos
  name       TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);

ALTER TABLE class_sessions ADD COLUMN auto_cancel TEXT CHECK (auto_cancel IS NULL OR auto_cancel IN ('holiday', 'enrolment'));
ALTER TABLE class_sessions ADD COLUMN holiday_date TEXT;
CREATE INDEX IF NOT EXISTS class_sessions_auto_cancel ON class_sessions(auto_cancel, holiday_date) WHERE auto_cancel IS NOT NULL;
