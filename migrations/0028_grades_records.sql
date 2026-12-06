-- Prompt 13: grades and records. Additive only.
--
-- grade_corrections   every change an administrator makes to a mark after it was given: the old and new score, the
--                     reason and who made it. Append-only (corrections are corrected by a new correction).
-- enrolments          internship_completed_at/_by/_note: an administrator records that the internship is complete (one of
--                     the completion rules). completion_json: the completion check as it stood when the enrolment was
--                     marked completed (grade, attendance, internship, fees, and any rule waived with its reason).
-- The grading scale and the completion rules are settings (app_settings keys 'grading_scale' and 'completion_rules';
-- Owner defaults A 70-100, B 60-69, C 50-59, D 45-49, F below 45, pass mark 50; completion: final grade 50+,
-- attendance 75%+, internship complete, fees fully paid).
CREATE TABLE IF NOT EXISTS grade_corrections (
  id            TEXT PRIMARY KEY,
  enrolment_id  TEXT NOT NULL REFERENCES enrolments(id),
  student_id    TEXT NOT NULL REFERENCES users(id),
  target_type   TEXT NOT NULL CHECK (target_type IN ('quiz', 'assignment')),
  target_id     TEXT NOT NULL,
  title         TEXT NOT NULL,
  old_score     INTEGER,
  new_score     INTEGER NOT NULL,
  max_score     INTEGER NOT NULL,
  reason        TEXT NOT NULL,
  corrected_by  TEXT NOT NULL REFERENCES users(id),
  corrected_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS grade_corrections_enrolment ON grade_corrections(enrolment_id, corrected_at);
CREATE INDEX IF NOT EXISTS grade_corrections_target ON grade_corrections(target_type, target_id);
CREATE TRIGGER IF NOT EXISTS grade_corrections_no_update BEFORE UPDATE ON grade_corrections BEGIN SELECT RAISE(ABORT, 'grade_corrections_append_only'); END;
CREATE TRIGGER IF NOT EXISTS grade_corrections_no_delete BEFORE DELETE ON grade_corrections BEGIN SELECT RAISE(ABORT, 'grade_corrections_append_only'); END;

ALTER TABLE enrolments ADD COLUMN internship_completed_at TEXT;
ALTER TABLE enrolments ADD COLUMN internship_completed_by TEXT;
ALTER TABLE enrolments ADD COLUMN internship_note TEXT;
ALTER TABLE enrolments ADD COLUMN completion_json TEXT;
