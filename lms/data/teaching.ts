// Courses, lessons, timetables, class sessions and notifications.
import { all, batch, insert, one, run, stmt, update, type DB } from "./base";

// ---------- courses and lessons ----------
export type Course = { id: string; programme_slug: string; title: string; description: string | null; position: number; created_at: string };
export type Lesson = { id: string; course_id: string; title: string; objectives: string | null; position: number; created_at: string };
export const programmeCourses = (db: DB, slug: string) => all<Course>(db, "SELECT * FROM courses WHERE programme_slug = ?1 ORDER BY position, created_at", slug);
export const programmeLessons = (db: DB, slug: string) => all<Lesson>(db, "SELECT l.* FROM lessons l JOIN courses c ON c.id = l.course_id WHERE c.programme_slug = ?1 ORDER BY c.position, l.position", slug);
export const getCourse = (db: DB, id: string) => one<Course>(db, "SELECT * FROM courses WHERE id = ?1", id);
export const getLesson = (db: DB, id: string) => one<Lesson & { programme_slug: string }>(db, "SELECT l.*, c.programme_slug FROM lessons l JOIN courses c ON c.id = l.course_id WHERE l.id = ?1", id);
export const createCourse = (db: DB, c: Course) => insert(db, "courses", c);
export const updateCourse = (db: DB, id: string, p: Partial<Course>) => update(db, "courses", id, p);
export const createLesson = (db: DB, l: Lesson) => insert(db, "lessons", l);
export const updateLesson = (db: DB, id: string, p: Partial<Lesson>) => update(db, "lessons", id, p);

// ---------- timetables (the FIXED weekly slot) ----------
export type Timetable = { id: string; enrolment_id: string; weekday: number; start_time: string; duration_min: number; effective_from: string; effective_to: string | null; created_by: string; created_at: string };
export const currentTimetable = (db: DB, enrolmentId: string) => one<Timetable>(db, "SELECT * FROM timetables WHERE enrolment_id = ?1 AND effective_to IS NULL ORDER BY effective_from DESC LIMIT 1", enrolmentId);
export const timetableHistory = (db: DB, enrolmentId: string) => all<Timetable>(db, "SELECT * FROM timetables WHERE enrolment_id = ?1 ORDER BY effective_from DESC, created_at DESC", enrolmentId);
// Replaces the weekly slot from `from` (YYYY-MM-DD): closes the old row, adds the new one, and removes FUTURE generated
// sessions of the old slot that have no outcome yet. Past sessions and their records are never touched.
export async function replaceTimetable(db: DB, t: Timetable, dayBefore: string, fromIso: string) {
  await batch(db, [
    stmt(db, "UPDATE timetables SET effective_to = ?2 WHERE enrolment_id = ?1 AND effective_to IS NULL", t.enrolment_id, dayBefore),
    stmt(db, "INSERT INTO timetables (id, enrolment_id, weekday, start_time, duration_min, effective_from, effective_to, created_by, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, ?7, ?8)",
      t.id, t.enrolment_id, t.weekday, t.start_time, t.duration_min, t.effective_from, t.created_by, t.created_at),
    stmt(db, "DELETE FROM class_sessions WHERE enrolment_id = ?1 AND timetable_id IS NOT NULL AND timetable_id != ?2 AND status = 'scheduled' AND starts_at >= ?3", t.enrolment_id, t.id, fromIso),
  ]);
}

// One statement per Lagos date creates that day's session for every active enrolment whose timetable falls on it.
// INSERT OR IGNORE + UNIQUE(timetable_id, starts_at) makes it safe to run again. Lagos is UTC+1, so subtract an hour.
export function sessionsForDateStmt(db: DB, date: string, weekday: number, now: string, enrolmentId: string | null = null) {
  return stmt(db,
    // Prompt 11: a class created for an instructor who has saved their own Google Meet room starts with that link.
    `INSERT OR IGNORE INTO class_sessions (id, enrolment_id, timetable_id, student_id, instructor_id, starts_at, ends_at, meet_url, meet_updated_at, status, created_at) SELECT lower(hex(randomblob(16))), e.id, t.id, e.student_id, e.instructor_id, strftime('%Y-%m-%dT%H:%M:%fZ', ?1 || ' ' || t.start_time, '-1 hour'), strftime('%Y-%m-%dT%H:%M:%fZ', ?1 || ' ' || t.start_time, '-1 hour', '+' || t.duration_min || ' minutes'), i.meet_link, CASE WHEN i.meet_link IS NOT NULL THEN ?3 END, 'scheduled', ?3 FROM timetables t JOIN enrolments e ON e.id = t.enrolment_id JOIN users s ON s.id = e.student_id LEFT JOIN users i ON i.id = e.instructor_id WHERE e.status = 'active' AND s.status = 'active' AND t.weekday = ?2 AND t.effective_from <= ?1 AND (t.effective_to IS NULL OR t.effective_to >= ?1) AND (?4 IS NULL OR e.id = ?4)`, date, weekday, now, enrolmentId);
}
export const runBatch = (db: DB, s: D1PreparedStatement[]) => batch(db, s);

// ---------- class sessions ----------
export type Session = {
  id: string; enrolment_id: string; timetable_id: string | null; student_id: string; instructor_id: string | null; starts_at: string; ends_at: string;
  meet_url: string | null; meet_updated_at: string | null; meet_notified_at: string | null; status: "scheduled" | "completed" | "missed" | "cancelled" | "rescheduled";
  outcome_at: string | null; outcome_by: string | null; notes: string | null; rescheduled_to: string | null; reminded_24h_at: string | null;
  reminded_1h_at: string | null; reminded_15m_at: string | null; link_missing_alert_at: string | null; created_at: string;
  attendance_detail?: "on_time" | "late" | "excused" | null;
  auto_cancel?: "holiday" | "enrolment" | null; holiday_date?: string | null;
};
export type SessionRow = Session & { programme_slug: string; student_name: string; student_email: string; student_photo: string | null; instructor_name: string | null; instructor_email: string | null };
const SESSION_SELECT = `SELECT cs.*, e.programme_slug, s.full_name AS student_name, s.email AS student_email, s.photo_key AS student_photo, i.full_name AS instructor_name, i.email AS instructor_email FROM class_sessions cs JOIN enrolments e ON e.id = cs.enrolment_id JOIN users s ON s.id = cs.student_id LEFT JOIN users i ON i.id = cs.instructor_id`;
export const getSession = (db: DB, id: string) => one<SessionRow>(db, `${SESSION_SELECT} WHERE cs.id = ?1`, id);
export const createSessionRow = (db: DB, s: Partial<Session> & { id: string }) => insert(db, "class_sessions", s);
export const updateSession = (db: DB, id: string, p: Partial<Session>) => update(db, "class_sessions", id, p);
export function listSessions(db: DB, f: { studentId?: string; instructorId?: string; from: string; to: string; status?: string; limit: number }) {
  return all<SessionRow>(db, `${SESSION_SELECT} WHERE (?1 IS NULL OR cs.student_id = ?1) AND (?2 IS NULL OR cs.instructor_id = ?2)
    AND cs.starts_at >= ?3 AND cs.starts_at < ?4 AND (?5 IS NULL OR cs.status = ?5) ORDER BY cs.starts_at LIMIT ?6`,
    f.studentId ?? null, f.instructorId ?? null, f.from, f.to, f.status ?? null, f.limit);
}
// A new instructor takes over the enrolment's future classes.
// Their classes take the new instructor's own Meet room if they have saved one (Prompt 11); otherwise no link yet.
export const reassignFutureSessions = (db: DB, enrolmentId: string, instructorId: string | null, fromIso: string) =>
  run(db, "UPDATE class_sessions SET instructor_id = ?2, meet_url = (SELECT meet_link FROM users WHERE id = ?2), meet_updated_at = CASE WHEN (SELECT meet_link FROM users WHERE id = ?2) IS NOT NULL THEN ?3 END, meet_notified_at = NULL WHERE enrolment_id = ?1 AND status = 'scheduled' AND starts_at >= ?3", enrolmentId, instructorId, fromIso);
// Classes that ended without an outcome (attendance still to record).
export const pendingOutcomes = (db: DB, instructorId: string | null, nowIso: string) => all<SessionRow>(db,
  `${SESSION_SELECT} WHERE cs.status = 'scheduled' AND cs.ends_at <= ?2 AND (?1 IS NULL OR cs.instructor_id = ?1) ORDER BY cs.starts_at LIMIT 200`, instructorId, nowIso);

// Reminder queues for the 5-minute cron.
export const dueFor = (db: DB, col: "reminded_24h_at" | "reminded_1h_at" | "reminded_15m_at", from: string, to: string, limit: number) => all<SessionRow>(db,
  `${SESSION_SELECT} WHERE cs.status = 'scheduled' AND cs.${col} IS NULL AND cs.starts_at > ?1 AND cs.starts_at <= ?2 AND s.status = 'active' ORDER BY cs.starts_at LIMIT ?3`, from, to, limit);
export const missingLinks = (db: DB, from: string, to: string, limit: number) => all<SessionRow>(db,
  `${SESSION_SELECT} WHERE cs.status = 'scheduled' AND cs.meet_url IS NULL AND cs.link_missing_alert_at IS NULL AND cs.instructor_id IS NOT NULL
   AND cs.starts_at > ?1 AND cs.starts_at <= ?2 ORDER BY cs.starts_at LIMIT ?3`, from, to, limit);
export const markSent = (db: DB, ids: string[], col: "reminded_24h_at" | "reminded_1h_at" | "reminded_15m_at" | "link_missing_alert_at", at: string) =>
  ids.length ? batch(db, ids.map((id) => stmt(db, `UPDATE class_sessions SET ${col} = ?2 WHERE id = ?1`, id, at))) : Promise.resolve([]);
export const pendingOutcomesByInstructor = (db: DB, nowIso: string) => all<{ instructor_id: string; email: string; full_name: string; n: number }>(db,
  `SELECT cs.instructor_id, i.email, i.full_name, COUNT(*) AS n FROM class_sessions cs JOIN users i ON i.id = cs.instructor_id WHERE cs.status = 'scheduled' AND cs.ends_at <= ?1 GROUP BY cs.instructor_id LIMIT 30`, nowIso);

// ---------- notifications ----------
export type Notification = { id: string; user_id: string; kind: string; title: string; body: string | null; link: string | null; created_at: string; read_at: string | null; emailed_at: string | null; priority?: "urgent" | "normal" };
export const addNotification = (db: DB, n: Notification) => insert(db, "notifications", n);
export const addNotificationStmt = (db: DB, n: Notification, withPriority = true) => withPriority
  ? stmt(db, "INSERT INTO notifications (id, user_id, kind, title, body, link, created_at, read_at, emailed_at, priority) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL, ?8, ?9)", n.id, n.user_id, n.kind, n.title, n.body, n.link, n.created_at, n.emailed_at, n.priority ?? "normal")
  : stmt(db, "INSERT INTO notifications (id, user_id, kind, title, body, link, created_at, read_at, emailed_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL, ?8)", n.id, n.user_id, n.kind, n.title, n.body, n.link, n.created_at, n.emailed_at);
export const listNotifications = (db: DB, userId: string, unreadOnly: boolean, limit: number) => all<Notification>(db,
  "SELECT * FROM notifications WHERE user_id = ?1 AND (?2 = 0 OR read_at IS NULL) ORDER BY created_at DESC LIMIT ?3", userId, unreadOnly ? 1 : 0, limit);
export const unreadCount = async (db: DB, userId: string) => (await one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM notifications WHERE user_id = ?1 AND read_at IS NULL", userId))?.n ?? 0;
export const markRead = (db: DB, userId: string, ids: string[] | "all", at: string) => ids === "all"
  ? run(db, "UPDATE notifications SET read_at = ?2 WHERE user_id = ?1 AND read_at IS NULL", userId, at)
  : batch(db, ids.slice(0, 100).map((id) => stmt(db, "UPDATE notifications SET read_at = ?3 WHERE id = ?1 AND user_id = ?2 AND read_at IS NULL", id, userId, at)));

// Session counts for one enrolment (instructor's student records). attendance_detail exists from migration 0007;
// before it runs the late and excused counts are reported as null.
export async function enrolmentSessionStats(db: DB, enrolmentId: string, nowIso: string) {
  const base = await one<{ total: number; upcoming: number; attended: number; missed: number; cancelled: number; rescheduled: number }>(db, `SELECT COUNT(*) AS total, SUM(CASE WHEN status = 'scheduled' AND starts_at >= ?2 THEN 1 ELSE 0 END) AS upcoming, SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS attended, SUM(CASE WHEN status = 'missed' THEN 1 ELSE 0 END) AS missed, SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled, SUM(CASE WHEN status = 'rescheduled' THEN 1 ELSE 0 END) AS rescheduled FROM class_sessions WHERE enrolment_id = ?1`, enrolmentId, nowIso);
  let detail: { late: number; excused: number } | null = null;
  try {
    detail = await one<{ late: number; excused: number }>(db, `SELECT SUM(CASE WHEN attendance_detail = 'late' THEN 1 ELSE 0 END) AS late, SUM(CASE WHEN attendance_detail = 'excused' THEN 1 ELSE 0 END) AS excused FROM class_sessions WHERE enrolment_id = ?1`, enrolmentId);
  } catch { detail = null; }
  const n = (v: number | null | undefined) => v ?? 0;
  return { total: n(base?.total), upcoming: n(base?.upcoming), attended: n(base?.attended), missed: n(base?.missed), cancelled: n(base?.cancelled),
    rescheduled: n(base?.rescheduled), late: detail ? n(detail.late) : null, excused: detail ? n(detail.excused) : null };
}

// Attendance across an instructor's classes between two instants (week, month).
export async function attendanceBetween(db: DB, instructorId: string | null, fromIso: string, toIso: string) {
  const r = await one<{ scheduled: number; attended: number; missed: number; cancelled: number; rescheduled: number; pending: number }>(db, `SELECT COUNT(*) AS scheduled, SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS attended, SUM(CASE WHEN status = 'missed' THEN 1 ELSE 0 END) AS missed, SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled, SUM(CASE WHEN status = 'rescheduled' THEN 1 ELSE 0 END) AS rescheduled, SUM(CASE WHEN status = 'scheduled' AND ends_at <= ?4 THEN 1 ELSE 0 END) AS pending FROM class_sessions WHERE (?1 IS NULL OR instructor_id = ?1) AND starts_at >= ?2 AND starts_at < ?3`, instructorId, fromIso, toIso, new Date().toISOString());
  let detail: { late: number; excused: number } | null = null;
  try {
    detail = await one<{ late: number; excused: number }>(db, `SELECT SUM(CASE WHEN attendance_detail = 'late' THEN 1 ELSE 0 END) AS late, SUM(CASE WHEN attendance_detail = 'excused' THEN 1 ELSE 0 END) AS excused FROM class_sessions WHERE (?1 IS NULL OR instructor_id = ?1) AND starts_at >= ?2 AND starts_at < ?3`, instructorId, fromIso, toIso);
  } catch { detail = null; }
  const n = (v: number | null | undefined) => v ?? 0;
  const attended = n(r?.attended), missed = n(r?.missed);
  return { scheduled: n(r?.scheduled), attended, missed, cancelled: n(r?.cancelled), rescheduled: n(r?.rescheduled), pending: n(r?.pending),
    late: detail ? n(detail.late) : null, excused: detail ? n(detail.excused) : null, attendancePct: attended + missed ? Math.round((100 * attended) / (attended + missed)) : null };
}

// Applies an instructor's own Meet room to their scheduled classes that have no link yet (or to all of them).
export const applyMeetLink = (db: DB, instructorId: string, url: string, fromIso: string, overwrite: boolean, at: string) =>
  run(db, `UPDATE class_sessions SET meet_url = ?2, meet_updated_at = ?5, meet_notified_at = NULL WHERE instructor_id = ?1 AND status = 'scheduled' AND ends_at >= ?3 AND (?4 = 1 OR meet_url IS NULL)`, instructorId, url, fromIso, overwrite ? 1 : 0, at);
export const sessionsUsingLink = (db: DB, instructorId: string, url: string, fromIso: string) =>
  all<SessionRow>(db, `${SESSION_SELECT} WHERE cs.instructor_id = ?1 AND cs.meet_url = ?2 AND cs.status = 'scheduled' AND cs.ends_at >= ?3 ORDER BY cs.starts_at LIMIT 200`, instructorId, url, fromIso);

// ---------- Prompt 11: session notes ----------
export type SessionNote = { session_id: string; enrolment_id: string; student_id: string; instructor_id: string; notes: string | null; summary: string | null; shared: number; shared_at: string | null; created_at: string; updated_at: string; updated_by: string };
export const getSessionNote = (db: DB, sessionId: string) => one<SessionNote>(db, "SELECT * FROM session_notes WHERE session_id = ?1", sessionId);
export const saveSessionNote = (db: DB, n: SessionNote) => run(db,
  `INSERT INTO session_notes (session_id, enrolment_id, student_id, instructor_id, notes, summary, shared, shared_at, created_at, updated_at, updated_by) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
   ON CONFLICT(session_id) DO UPDATE SET notes = excluded.notes, summary = excluded.summary, shared = excluded.shared, shared_at = excluded.shared_at, instructor_id = excluded.instructor_id, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
  n.session_id, n.enrolment_id, n.student_id, n.instructor_id, n.notes, n.summary, n.shared, n.shared_at, n.created_at, n.updated_at, n.updated_by);
export type NoteRow = SessionNote & { starts_at: string; ends_at: string; status: string; outcome_notes: string | null; attendance_detail: string | null; programme_slug: string; instructor_name: string | null; student_name: string };
const NOTE_SELECT = `SELECT n.*, cs.starts_at, cs.ends_at, cs.status, cs.notes AS outcome_notes, cs.attendance_detail, e.programme_slug, i.full_name AS instructor_name, s.full_name AS student_name
  FROM session_notes n JOIN class_sessions cs ON cs.id = n.session_id JOIN enrolments e ON e.id = n.enrolment_id LEFT JOIN users i ON i.id = n.instructor_id JOIN users s ON s.id = n.student_id`;
// Notes on one student's classes, for an instructor who teaches them now or taught the class (continuity after a change of instructor).
export const notesForStudent = (db: DB, studentId: string, instructorId: string | null, limit: number) => all<NoteRow>(db,
  `${NOTE_SELECT} WHERE n.student_id = ?1 AND (?2 IS NULL OR n.instructor_id = ?2 OR e.instructor_id = ?2) ORDER BY cs.starts_at DESC LIMIT ?3`, studentId, instructorId, limit);
export const notesForInstructor = (db: DB, instructorId: string, limit: number) => all<NoteRow>(db,
  `${NOTE_SELECT} WHERE n.instructor_id = ?1 OR e.instructor_id = ?1 ORDER BY n.updated_at DESC LIMIT ?2`, instructorId, limit);
export const sharedSummaries = (db: DB, studentId: string, limit: number) => all<NoteRow>(db,
  `${NOTE_SELECT} WHERE n.student_id = ?1 AND n.shared = 1 AND n.summary IS NOT NULL ORDER BY cs.starts_at DESC LIMIT ?2`, studentId, limit);

// ---------- Prompt 11: holidays and platform cancellations ----------
export type Holiday = { date: string; name: string; created_by: string; created_at: string };
export async function holidayDates(db: DB, from: string, to: string): Promise<Set<string>> {
  try {
    return new Set((await all<{ date: string }>(db, "SELECT date FROM academy_holidays WHERE date >= ?1 AND date <= ?2", from, to)).map((h) => h.date));
  } catch { return new Set(); } // before migration 0025
}
export const listHolidays = (db: DB, from: string) => all<Holiday & { cancelled: number }>(db,
  `SELECT h.*, (SELECT COUNT(*) FROM class_sessions cs WHERE cs.auto_cancel = 'holiday' AND cs.holiday_date = h.date AND cs.status = 'cancelled') AS cancelled FROM academy_holidays h WHERE h.date >= ?1 ORDER BY h.date LIMIT 200`, from);
export const getHoliday = (db: DB, date: string) => one<Holiday>(db, "SELECT * FROM academy_holidays WHERE date = ?1", date);
export const addHoliday = (db: DB, h: Holiday) => run(db, "INSERT INTO academy_holidays (date, name, created_by, created_at) VALUES (?1, ?2, ?3, ?4)", h.date, h.name, h.created_by, h.created_at);
export const removeHoliday = (db: DB, date: string) => run(db, "DELETE FROM academy_holidays WHERE date = ?1", date);
// Lagos is UTC+1 all year: a class's Lagos date is date(starts_at, '+1 hour').
export const cancelForHoliday = (db: DB, date: string, name: string, by: string, at: string) => run(db,
  `UPDATE class_sessions SET status = 'cancelled', auto_cancel = 'holiday', holiday_date = ?1, outcome_at = ?4, outcome_by = ?3, notes = COALESCE(notes, ?2)
   WHERE status = 'scheduled' AND date(starts_at, '+1 hour') = ?1 AND starts_at > ?4`, date, `Academy holiday: ${name}`, by, at);
export const restoreAfterHoliday = (db: DB, date: string, at: string) => run(db,
  `UPDATE class_sessions SET status = 'scheduled', auto_cancel = NULL, holiday_date = NULL, outcome_at = NULL, outcome_by = NULL, notes = NULL,
     reminded_24h_at = NULL, reminded_1h_at = NULL, reminded_15m_at = NULL, link_missing_alert_at = NULL
   WHERE auto_cancel = 'holiday' AND holiday_date = ?1 AND status = 'cancelled' AND starts_at > ?2
     AND EXISTS (SELECT 1 FROM enrolments e WHERE e.id = class_sessions.enrolment_id AND e.status = 'active')
     AND (timetable_id IS NULL OR EXISTS (SELECT 1 FROM timetables t WHERE t.id = class_sessions.timetable_id AND (t.effective_to IS NULL OR t.effective_to >= ?1)))`, date, at);
// Enrolment paused, completed or withdrawn: its future classes are cancelled (and restored if it becomes active again).
export const cancelForEnrolment = (db: DB, enrolmentId: string, why: string, by: string, at: string) => run(db,
  `UPDATE class_sessions SET status = 'cancelled', auto_cancel = 'enrolment', outcome_at = ?4, outcome_by = ?3, notes = COALESCE(notes, ?2)
   WHERE enrolment_id = ?1 AND status = 'scheduled' AND starts_at > ?4`, enrolmentId, why, by, at);
export const restoreForEnrolment = (db: DB, enrolmentId: string, at: string) => run(db,
  `UPDATE class_sessions SET status = 'scheduled', auto_cancel = NULL, outcome_at = NULL, outcome_by = NULL, notes = NULL,
     reminded_24h_at = NULL, reminded_1h_at = NULL, reminded_15m_at = NULL, link_missing_alert_at = NULL
   WHERE enrolment_id = ?1 AND auto_cancel = 'enrolment' AND status = 'cancelled' AND starts_at > ?2
     AND (holiday_date IS NULL) AND (timetable_id IS NULL OR EXISTS (SELECT 1 FROM timetables t WHERE t.id = class_sessions.timetable_id AND t.effective_to IS NULL))`, enrolmentId, at);
// The people to tell about classes the platform has just changed (by holiday or enrolment), one row per class.
export const autoChanged = (db: DB, where: "holiday" | "holiday_restored" | "enrolment", key: string, limit: number) => all<SessionRow>(db,
  where === "holiday" ? `${SESSION_SELECT} WHERE cs.auto_cancel = 'holiday' AND cs.holiday_date = ?1 AND cs.status = 'cancelled' ORDER BY cs.starts_at LIMIT ?2`
  : where === "holiday_restored" ? `${SESSION_SELECT} WHERE date(cs.starts_at, '+1 hour') = ?1 AND cs.status = 'scheduled' ORDER BY cs.starts_at LIMIT ?2`
  : `${SESSION_SELECT} WHERE cs.enrolment_id = ?1 AND cs.auto_cancel = 'enrolment' AND cs.status = 'cancelled' ORDER BY cs.starts_at LIMIT ?2`, key, limit);
