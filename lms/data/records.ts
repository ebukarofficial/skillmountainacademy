// Prompt 13 (migration 0028): grades and academic records. Every query takes a LIST of enrolments, so a grade book for a
// whole programme is a handful of queries (D1 allows 50 per request on the Free plan).
import { all, batch, one, stmt, type DB } from "./base";

const ids = (xs: string[]) => JSON.stringify(xs);

// Every piece of work on these enrolments, with its state.
export type WorkRow = { form: "quiz" | "assignment"; id: string; enrolment_id: string; title: string; category: string | null; set_id: string | null; resit_of: string | null; created_at: string;
  opens_at: string | null; due_at: string; max_score: number; started_at: string | null; submitted_at: string | null; score: number | null; graded_at: string | null; feedback: string | null; corrected: number };
export const workFor = (db: DB, enrolmentIds: string[]) => enrolmentIds.length ? all<WorkRow>(db,
  `SELECT 'quiz' AS form, q.id, q.enrolment_id, q.title, q.category, q.set_id, q.resit_of, q.created_at, q.opens_at, q.due_at, q.max_score, t.started_at, t.submitted_at, t.score, t.graded_at, t.feedback,
          (SELECT COUNT(*) FROM grade_corrections g WHERE g.target_type = 'quiz' AND g.target_id = q.id) AS corrected
     FROM quizzes q LEFT JOIN quiz_attempts t ON t.quiz_id = q.id WHERE q.enrolment_id IN (SELECT value FROM json_each(?1))
   UNION ALL
   SELECT 'assignment' AS form, a.id, a.enrolment_id, a.title, a.category, a.set_id, NULL AS resit_of, a.created_at, a.opens_at, a.due_at, a.max_score, NULL AS started_at, s.submitted_at, s.score, s.graded_at, s.feedback,
          (SELECT COUNT(*) FROM grade_corrections g WHERE g.target_type = 'assignment' AND g.target_id = a.id) AS corrected
     FROM assignments a LEFT JOIN submissions s ON s.assignment_id = a.id WHERE a.enrolment_id IN (SELECT value FROM json_each(?1))
   ORDER BY due_at`, ids(enrolmentIds)) : Promise.resolve([] as WorkRow[]);

// Attended and missed classes per enrolment.
export const attendanceFor = (db: DB, enrolmentIds: string[]) => enrolmentIds.length ? all<{ enrolment_id: string; attended: number; missed: number }>(db,
  `SELECT enrolment_id, SUM(status = 'completed') AS attended, SUM(status = 'missed') AS missed FROM class_sessions WHERE enrolment_id IN (SELECT value FROM json_each(?1)) GROUP BY enrolment_id`, ids(enrolmentIds))
  : Promise.resolve([]);

// Modules (courses) of a programme with lessons done by this student.
export const modulesFor = (db: DB, programme: string, studentId: string) => all<{ id: string; title: string; position: number; lessons: number; done: number }>(db,
  `SELECT c.id, c.title, c.position, (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id) AS lessons,
          (SELECT COUNT(*) FROM lesson_progress p JOIN lessons l ON l.id = p.lesson_id WHERE l.course_id = c.id AND p.student_id = ?2) AS done
     FROM courses c WHERE c.programme_slug = ?1 ORDER BY c.position, c.title`, programme, studentId);

// Fees for an enrolment: its own order, or else the student's orders for that programme (by registration email).
export const ordersFor = (db: DB, orderId: string | null, email: string, programme: string) => all<{ id: string; status: string; unpaid: number }>(db,
  `SELECT o.id, o.status, (SELECT COUNT(*) FROM instalments i WHERE i.order_id = o.id AND i.status != 'paid') AS unpaid FROM orders o
    WHERE ((o.id = ?1) OR (?1 IS NULL AND o.programme_slug = ?3 AND o.registration_id IN (SELECT id FROM registrations WHERE lower(email) = lower(?2))))
      AND o.status != 'cancelled'`, orderId, email, programme);

// ---------- corrections ----------
export type Correction = { id: string; enrolment_id: string; student_id: string; target_type: "quiz" | "assignment"; target_id: string; title: string; old_score: number | null; new_score: number;
  max_score: number; reason: string; corrected_by: string; corrected_at: string; corrector_name?: string | null };
export const correctionsFor = (db: DB, enrolmentIds: string[]) => enrolmentIds.length ? all<Correction>(db,
  `SELECT g.*, u.full_name AS corrector_name FROM grade_corrections g LEFT JOIN users u ON u.id = g.corrected_by WHERE g.enrolment_id IN (SELECT value FROM json_each(?1)) ORDER BY g.corrected_at DESC`, ids(enrolmentIds))
  : Promise.resolve([] as Correction[]);
// The new score and its correction record are written together (one D1 batch = one transaction).
export function applyCorrection(db: DB, c: Correction, at: string) {
  const score = c.target_type === "quiz"
    ? stmt(db, "UPDATE quiz_attempts SET score = ?2, graded_at = COALESCE(graded_at, ?3), graded_by = COALESCE(graded_by, ?4) WHERE quiz_id = ?1 AND submitted_at IS NOT NULL", c.target_id, c.new_score, at, c.corrected_by)
    : stmt(db, "UPDATE submissions SET score = ?2, graded_at = COALESCE(graded_at, ?3), graded_by = COALESCE(graded_by, ?4) WHERE assignment_id = ?1", c.target_id, c.new_score, at, c.corrected_by);
  return batch(db, [score, stmt(db, `INSERT INTO grade_corrections (id, enrolment_id, student_id, target_type, target_id, title, old_score, new_score, max_score, reason, corrected_by, corrected_at)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`, c.id, c.enrolment_id, c.student_id, c.target_type, c.target_id, c.title, c.old_score, c.new_score, c.max_score, c.reason, c.corrected_by, c.corrected_at)]);
}
// A quiz or assignment with its enrolment, for a correction.
export const workItem = (db: DB, type: "quiz" | "assignment", id: string) => one<{ id: string; enrolment_id: string; student_id: string; title: string; max_score: number; score: number | null; submitted: number }>(db,
  type === "quiz"
    ? "SELECT q.id, q.enrolment_id, q.student_id, q.title, q.max_score, t.score, (t.submitted_at IS NOT NULL) AS submitted FROM quizzes q LEFT JOIN quiz_attempts t ON t.quiz_id = q.id WHERE q.id = ?1"
    : "SELECT a.id, a.enrolment_id, a.student_id, a.title, a.max_score, s.score, (s.id IS NOT NULL) AS submitted FROM assignments a LEFT JOIN submissions s ON s.assignment_id = a.id WHERE a.id = ?1", id);

// ---------- internship and completion ----------
export const setInternship = (db: DB, id: string, done: boolean, by: string, note: string | null, at: string) =>
  stmt(db, "UPDATE enrolments SET internship_completed_at = ?2, internship_completed_by = ?3, internship_note = ?4 WHERE id = ?1", id, done ? at : null, done ? by : null, note).run();
export const saveCompletion = (db: DB, id: string, json: string) => stmt(db, "UPDATE enrolments SET completion_json = ?2 WHERE id = ?1", id, json).run();

// Enrolments for a grade book (an instructor's own, or a programme's).
export const gradebookEnrolments = (db: DB, f: { programme: string | null; instructorId: string | null }) => all<{ id: string; student_id: string; programme_slug: string; status: string; instructor_id: string | null;
  started_at: string; completed_at: string | null; full_name: string; email: string; student_no: string | null; instructor_name: string | null }>(db,
  `SELECT e.id, e.student_id, e.programme_slug, e.status, e.instructor_id, e.started_at, e.completed_at, u.full_name, u.email, u.student_no, i.full_name AS instructor_name
     FROM enrolments e JOIN users u ON u.id = e.student_id LEFT JOIN users i ON i.id = e.instructor_id
    WHERE e.status != 'withdrawn' AND (?1 IS NULL OR e.programme_slug = ?1) AND (?2 IS NULL OR e.instructor_id = ?2) ORDER BY e.programme_slug, u.full_name LIMIT 500`, f.programme, f.instructorId);
