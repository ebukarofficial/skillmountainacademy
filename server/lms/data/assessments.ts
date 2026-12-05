// Prompt 12 (migration 0027): assessment sets issued to a whole cohort, the question bank, resits and the weighted grade.
import { all, batch, insert, insertStmt, one, run, stmt, update, type DB } from "./base";
import type { BankRow } from "../assessments";

export type SetRow = {
  id: string; programme_slug: string; category: "weekly_test" | "assignment" | "monthly_exam" | "final_exam"; form: "quiz" | "assignment"; title: string; instructions: string | null;
  opens_at: string; closes_at: string; duration_min: number | null; max_score: number; questions_json: string; draw_json: string; audience: "programme" | "students"; students_json: string;
  instructor_id: string | null; created_by: string; created_at: string; updated_at: string;
};
export const createSet = (db: DB, s: SetRow) => insert(db, "assessment_sets", s);
export const getSet = (db: DB, id: string) => one<SetRow & { creator_name: string | null }>(db, "SELECT a.*, u.full_name AS creator_name FROM assessment_sets a LEFT JOIN users u ON u.id = a.created_by WHERE a.id = ?1", id);
// Sets for an instructor: the ones they created plus any covering their programmes' students (created by an administrator).
export const listSets = (db: DB, f: { programme?: string | null; instructorId?: string | null; limit: number }) => all<SetRow & { creator_name: string | null }>(db,
  `SELECT a.*, u.full_name AS creator_name FROM assessment_sets a LEFT JOIN users u ON u.id = a.created_by
   WHERE (?1 IS NULL OR a.programme_slug = ?1)
     AND (?2 IS NULL OR a.instructor_id = ?2 OR EXISTS (SELECT 1 FROM quizzes q WHERE q.set_id = a.id AND q.instructor_id = ?2) OR EXISTS (SELECT 1 FROM assignments s WHERE s.set_id = a.id AND s.instructor_id = ?2))
   ORDER BY a.opens_at DESC LIMIT ?3`, f.programme ?? null, f.instructorId ?? null, f.limit);

// Eligible students: active enrolments on the programme (an instructor's own students only, when instructorId is given).
export const cohort = (db: DB, programme: string, instructorId: string | null) => all<{ enrolment_id: string; student_id: string; instructor_id: string | null; full_name: string; email: string }>(db,
  `SELECT e.id AS enrolment_id, e.student_id, e.instructor_id, u.full_name, u.email FROM enrolments e JOIN users u ON u.id = e.student_id
   WHERE e.programme_slug = ?1 AND e.status = 'active' AND u.status = 'active' AND (?2 IS NULL OR e.instructor_id = ?2) ORDER BY u.full_name`, programme, instructorId);
export const issuedTo = async (db: DB, setId: string, form: "quiz" | "assignment") =>
  new Set((await all<{ student_id: string }>(db, `SELECT student_id FROM ${form === "quiz" ? "quizzes" : "assignments"} WHERE set_id = ?1`, setId)).map((r) => r.student_id));
export const issueStmts = (db: DB, form: "quiz" | "assignment", rows: Record<string, string | number | null>[]) =>
  rows.map((r) => insertStmt(db, form === "quiz" ? "quizzes" : "assignments", r));
export const runIssue = async (db: DB, stmts: D1PreparedStatement[]) => { for (let i = 0; i < stmts.length; i += 50) await batch(db, stmts.slice(i, i + 50)); };

// Per-student results for one set (the latest resit replaces the original when it has been marked).
export type SetItem = { id: string; student_id: string; student_name: string; instructor_id: string; resit_of: string | null; created_at: string; opens_at: string | null; due_at: string; max_score: number;
  started_at: string | null; submitted_at: string | null; score: number | null; graded_at: string | null; feedback: string | null };
export const setQuizItems = (db: DB, setId: string) => all<SetItem>(db,
  `SELECT q.id, q.student_id, u.full_name AS student_name, q.instructor_id, q.resit_of, q.created_at, q.opens_at, q.due_at, q.max_score, t.started_at, t.submitted_at, t.score, t.graded_at, t.feedback
   FROM quizzes q JOIN users u ON u.id = q.student_id LEFT JOIN quiz_attempts t ON t.quiz_id = q.id WHERE q.set_id = ?1 ORDER BY u.full_name, q.created_at`, setId);
export const setAssignmentItems = (db: DB, setId: string) => all<SetItem>(db,
  `SELECT a.id, a.student_id, u.full_name AS student_name, a.instructor_id, NULL AS resit_of, a.created_at, a.opens_at, a.due_at, a.max_score, NULL AS started_at, s.submitted_at, s.score, s.graded_at, s.feedback
   FROM assignments a JOIN users u ON u.id = a.student_id LEFT JOIN submissions s ON s.assignment_id = a.id WHERE a.set_id = ?1 ORDER BY u.full_name`, setId);

// ---------- marking ----------
export const saveMarks = (db: DB, quizId: string, marksJson: string, score: number, feedback: string | null, by: string, at: string) =>
  run(db, "UPDATE quiz_attempts SET marks_json = ?2, score = ?3, feedback = ?4, graded_by = ?5, graded_at = ?6 WHERE quiz_id = ?1 AND submitted_at IS NOT NULL", quizId, marksJson, score, feedback, by, at);
export const saveAutoMarks = (db: DB, quizId: string, marksJson: string) => run(db, "UPDATE quiz_attempts SET marks_json = ?2 WHERE quiz_id = ?1", quizId, marksJson);
export const quizExtras = (db: DB, quizId: string) => one<{ set_id: string | null; category: string | null; opens_at: string | null; resit_of: string | null; marks_json: string | null }>(db,
  "SELECT q.set_id, q.category, q.opens_at, q.resit_of, t.marks_json FROM quizzes q LEFT JOIN quiz_attempts t ON t.quiz_id = q.id WHERE q.id = ?1", quizId);
export const quizExtrasFor = (db: DB, ids: string[]) => ids.length ? all<{ id: string; set_id: string | null; category: string | null; opens_at: string | null; resit_of: string | null; marks_json: string | null }>(db,
  "SELECT q.id, q.set_id, q.category, q.opens_at, q.resit_of, t.marks_json FROM quizzes q LEFT JOIN quiz_attempts t ON t.quiz_id = q.id WHERE q.id IN (SELECT value FROM json_each(?1))", JSON.stringify(ids)) : Promise.resolve([]);
export const assignmentExtrasFor = (db: DB, ids: string[]) => ids.length ? all<{ id: string; set_id: string | null; category: string | null; opens_at: string | null }>(db,
  "SELECT id, set_id, category, opens_at FROM assignments WHERE id IN (SELECT value FROM json_each(?1))", JSON.stringify(ids)) : Promise.resolve([]);
export const resitsOf = (db: DB, quizId: string) => all<{ id: string; created_at: string }>(db, "SELECT id, created_at FROM quizzes WHERE resit_of = ?1 ORDER BY created_at", quizId);

// ---------- question bank ----------
export const createBankQuestion = (db: DB, b: BankRow) => insert(db, "question_bank", b);
export const getBankQuestion = (db: DB, id: string) => one<BankRow>(db, "SELECT * FROM question_bank WHERE id = ?1", id);
export const updateBankQuestion = (db: DB, id: string, p: Partial<BankRow>) => update(db, "question_bank", id, p);
export const listBank = (db: DB, programme: string, includeArchived = false) => all<BankRow>(db,
  "SELECT * FROM question_bank WHERE programme_slug = ?1 AND (?2 = 1 OR archived_at IS NULL) ORDER BY created_at DESC LIMIT 2000", programme, includeArchived ? 1 : 0);
export const bankByIds = (db: DB, ids: string[]) => ids.length ? all<BankRow>(db, "SELECT * FROM question_bank WHERE id IN (SELECT value FROM json_each(?1))", JSON.stringify(ids)) : Promise.resolve([] as BankRow[]);

// ---------- the weighted grade ----------
// Every marked piece of work on one enrolment, with its category and percentage. Of an original and its resits, only the
// most recent marked one counts.
export const gradedWork = (db: DB, enrolmentId: string) => all<{ form: "quiz" | "assignment"; category: string | null; score: number; max_score: number; root: string; created_at: string }>(db,
  `SELECT 'quiz' AS form, q.category, t.score, q.max_score, COALESCE(q.resit_of, q.id) AS root, q.created_at FROM quizzes q JOIN quiz_attempts t ON t.quiz_id = q.id
     WHERE q.enrolment_id = ?1 AND t.graded_at IS NOT NULL AND t.score IS NOT NULL AND q.max_score > 0
   UNION ALL
   SELECT 'assignment' AS form, a.category, s.score, a.max_score, a.id AS root, a.created_at FROM assignments a JOIN submissions s ON s.assignment_id = a.id
     WHERE a.enrolment_id = ?1 AND s.graded_at IS NOT NULL AND s.score IS NOT NULL AND a.max_score > 0`, enrolmentId);

// Exams and tests for the calendars: everything issued from a set to these students.
export type CalendarItem = { id: string; form: "quiz" | "assignment"; set_id: string; category: string; title: string; programme_slug: string; student_id: string; student_name: string;
  opens_at: string | null; due_at: string; duration_min: number | null; max_score: number; started_at: string | null; submitted_at: string | null; score: number | null; graded_at: string | null; resit_of: string | null };
export const calendarFor = (db: DB, f: { studentId?: string | null; instructorId?: string | null; limit: number }) => all<CalendarItem>(db,
  `SELECT * FROM (
     SELECT q.id, 'quiz' AS form, q.set_id, q.category, q.title, e.programme_slug, q.student_id, u.full_name AS student_name, q.opens_at, q.due_at, q.duration_min, q.max_score,
            t.started_at, t.submitted_at, t.score, t.graded_at, q.resit_of
       FROM quizzes q JOIN enrolments e ON e.id = q.enrolment_id JOIN users u ON u.id = q.student_id LEFT JOIN quiz_attempts t ON t.quiz_id = q.id
      WHERE q.set_id IS NOT NULL AND (?1 IS NULL OR q.student_id = ?1) AND (?2 IS NULL OR q.instructor_id = ?2)
     UNION ALL
     SELECT a.id, 'assignment' AS form, a.set_id, a.category, a.title, e.programme_slug, a.student_id, u.full_name AS student_name, a.opens_at, a.due_at, NULL AS duration_min, a.max_score,
            NULL AS started_at, s.submitted_at, s.score, s.graded_at, NULL AS resit_of
       FROM assignments a JOIN enrolments e ON e.id = a.enrolment_id JOIN users u ON u.id = a.student_id LEFT JOIN submissions s ON s.assignment_id = a.id
      WHERE a.set_id IS NOT NULL AND (?1 IS NULL OR a.student_id = ?1) AND (?2 IS NULL OR a.instructor_id = ?2)
   ) ORDER BY due_at LIMIT ?3`, f.studentId ?? null, f.instructorId ?? null, f.limit);
// Every paper of these sets, for the per-set counts (one query).
export const setPapers = (db: DB, ids: string[]) => ids.length ? all<{ set_id: string; student_id: string; instructor_id: string; resit_of: string | null; created_at: string; max_score: number; submitted_at: string | null; graded_at: string | null; score: number | null }>(db,
  `SELECT q.set_id, q.student_id, q.instructor_id, q.resit_of, q.created_at, q.max_score, t.submitted_at, t.graded_at, t.score FROM quizzes q LEFT JOIN quiz_attempts t ON t.quiz_id = q.id WHERE q.set_id IN (SELECT value FROM json_each(?1))
   UNION ALL SELECT a.set_id, a.student_id, a.instructor_id, NULL, a.created_at, a.max_score, s.submitted_at, s.graded_at, s.score FROM assignments a LEFT JOIN submissions s ON s.assignment_id = a.id WHERE a.set_id IN (SELECT value FROM json_each(?1))`,
  JSON.stringify(ids)) : Promise.resolve([]);
export const insertQuiz = (db: DB, q: Record<string, string | number | null>) => insert(db, "quizzes", q);
export { stmt };
