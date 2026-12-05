// Prompt 11: teaching sessions.
//   Session notes      PUT|GET /api/app/instructor/sessions/:id/notes, GET /api/app/instructor/notes,
//                      GET /api/app/instructor/students/:id/notes, GET /api/app/student/session-summaries
//   Instructor email   GET|POST /api/app/instructor/email (one student or all of the instructor's students)
//   Holidays           GET|POST /api/app/admin/holidays, DELETE /api/app/admin/holidays/:date
// Notes are private to the teaching staff. A student only ever sees the summary of a class of their own, and only after
// the instructor marks it "share with student".
import { findProgramme } from "../../../../lib/config.ts";
import { BATCH_MAX, deliverBatch, esc, layout, type Mail } from "../../email";
import { ApiError, nowIso } from "../../http";
import { Repo } from "../../repo";
import { Checker } from "../../validate";
import { notFound, ok, route, type Ctx } from "../api";
import { assertSessionAccess } from "../access";
import { all, run } from "../data/base";
import { teaches } from "../data/enrolments";
import {
  addHoliday, autoChanged, cancelForHoliday, getHoliday, getSession, getSessionNote, listHolidays, notesForInstructor, notesForStudent, removeHoliday,
  restoreAfterHoliday, saveSessionNote, sharedSummaries, type NoteRow, type SessionNote,
} from "../data/teaching";
import { getUser } from "../data/users";
import { notify } from "../notify";
import { addDays, isDate, lagosDate, lagosText } from "../time";
import { generateSessions, tellChanged } from "./teaching";

const progName = (slug: string) => findProgramme(slug)?.name ?? slug;
const limit = (c: Ctx, key: string, n: number, sec: number) => new Repo(c.db).limitOrThrow(`${key}:${c.user.id}`, n, sec);

// ======================= session notes =======================
function noteView(n: NoteRow, forStudent: boolean) {
  const base = { sessionId: n.session_id, enrolmentId: n.enrolment_id, programme: n.programme_slug, programmeName: progName(n.programme_slug), startsAt: n.starts_at,
    lagosTime: lagosText(n.starts_at), instructorName: n.instructor_name, summary: n.shared ? n.summary : null, sharedAt: n.shared ? n.shared_at : null };
  if (forStudent) return base;
  return { ...base, summary: n.summary, shared: !!n.shared, sharedAt: n.shared_at, notes: n.notes, studentId: n.student_id, studentName: n.student_name, instructorId: n.instructor_id,
    status: n.status, outcomeNote: n.outcome_notes, attendanceDetail: n.attendance_detail, updatedAt: n.updated_at };
}

async function ownSession(c: Ctx) {
  const s = await getSession(c.db, c.params.id);
  if (!s) throw notFound("That class");
  assertSessionAccess(c.user, s); // an instructor: only their own classes
  return s;
}

route("GET", "/api/app/instructor/sessions/:id/notes", ["instructor"], async (c) => {
  const s = await ownSession(c);
  const n = await getSessionNote(c.db, s.id);
  return ok({ session: { id: s.id, studentName: s.student_name, programmeName: progName(s.programme_slug), lagosTime: lagosText(s.starts_at), status: s.status, outcomeNote: s.notes },
    note: n ? { notes: n.notes, summary: n.summary, shared: !!n.shared, sharedAt: n.shared_at, updatedAt: n.updated_at } : null });
});

// Notes can be written once the class has started (they record what happened). Sharing needs a summary; the student is
// told the first time a summary is shared, and sees later edits of it.
route("PUT", "/api/app/instructor/sessions/:id/notes", ["instructor"], async (c) => {
  await limit(c, "session-notes", 120, 3600);
  const s = await ownSession(c);
  if (s.status === "rescheduled") throw new ApiError(400, "rescheduled", "This class was moved; write the notes on the new class.");
  if (Date.parse(s.starts_at) > Date.now()) throw new ApiError(400, "not_started", "You can write notes once the class has started.");
  const b = await c.body<{ notes?: unknown; summary?: unknown; share?: unknown }>();
  const ch = new Checker();
  const tooLong = (v: unknown, max: number, label: string) => { if (typeof v === "string" && v.trim().length > max) ch.errors.push(`${label} must be ${max} characters or fewer.`); };
  tooLong(b.notes, 5000, "Notes"); tooLong(b.summary, 2000, "The summary");
  const notes = ch.opt(b.notes, 5000);
  const summary = ch.opt(b.summary, 2000);
  if (b.share !== undefined && typeof b.share !== "boolean") ch.errors.push("Share with student must be yes or no.");
  if (b.share === true && !summary) ch.errors.push("Write a summary before sharing it with the student.");
  ch.done();
  const prev = await getSessionNote(c.db, s.id);
  const shared = b.share === undefined ? !!prev?.shared && !!summary : b.share === true;
  const at = nowIso();
  const n: SessionNote = { session_id: s.id, enrolment_id: s.enrolment_id, student_id: s.student_id, instructor_id: c.user.id, notes, summary, shared: shared ? 1 : 0,
    shared_at: shared ? (prev?.shared ? prev.shared_at : at) : null, created_at: prev?.created_at ?? at, updated_at: at, updated_by: c.user.id };
  await saveSessionNote(c.db, n);
  await c.audit("session.notes", "session", s.id, { shared, firstShare: shared && !prev?.shared });
  if (shared && !prev?.shared) {
    const st = await getUser(c.db, s.student_id);
    if (st) c.exec.waitUntil(notify(c.env, c.db, [{ id: st.id, email: st.email, name: st.full_name }], { kind: "session.summary", title: `Class summary: ${progName(s.programme_slug)}`,
      body: `${c.user.full_name} has shared a summary of your class on ${lagosText(s.starts_at)}. Read it under Class Sessions in your learning space.`, link: "/app/?tab=calendar" }));
  }
  return ok({ note: { notes: n.notes, summary: n.summary, shared, sharedAt: n.shared_at, updatedAt: at } });
});

route("GET", "/api/app/instructor/notes", ["instructor"], async (c) =>
  ok({ notes: (await notesForInstructor(c.db, c.user.id, 200)).map((n) => noteView(n, false)) }));

// One student's notes: for the instructor who teaches them now, including notes from earlier classes with a previous
// instructor (continuity), and for an instructor who wrote notes on their classes.
route("GET", "/api/app/instructor/students/:id/notes", ["instructor"], async (c) => {
  const rows = await notesForStudent(c.db, c.params.id, c.user.id, 200);
  if (!rows.length && !(await teaches(c.db, c.user.id, c.params.id))) throw notFound("That student");
  return ok({ notes: rows.map((n) => noteView(n, false)) });
});

route("GET", "/api/app/student/session-summaries", ["student"], async (c) =>
  ok({ summaries: (await sharedSummaries(c.db, c.user.id, 100)).map((n) => noteView(n, true)) }));

// ======================= instructor email =======================
type Rcpt = { id: string; email: string; full_name: string; programme_slug: string };
const myStudents = (c: Ctx) => all<Rcpt>(c.db,
  `SELECT u.id, u.email, u.full_name, MIN(e.programme_slug) AS programme_slug FROM enrolments e JOIN users u ON u.id = e.student_id
   WHERE e.instructor_id = ?1 AND e.status IN ('active', 'paused') AND u.status = 'active' AND u.role = 'student' GROUP BY u.id ORDER BY u.full_name LIMIT 500`, c.user.id);

route("GET", "/api/app/instructor/email", ["instructor"], async (c) => {
  const students = await myStudents(c);
  const log = await all<{ id: string; student_id: string; full_name: string; subject: string | null; outcome: string; created_at: string }>(c.db,
    `SELECT l.id, l.student_id, u.full_name, l.subject, l.outcome, l.created_at FROM contact_log l JOIN users u ON u.id = l.student_id
     WHERE l.by_user = ?1 AND l.channel = 'email' ORDER BY l.created_at DESC LIMIT 50`, c.user.id);
  return ok({ students: students.map((s) => ({ id: s.id, fullName: s.full_name, programmeName: progName(s.programme_slug) })),
    sent: log.map((l) => ({ id: l.id, studentId: l.student_id, studentName: l.full_name, subject: l.subject, outcome: l.outcome, at: l.created_at })),
    limits: { perHour: 5, perDay: 20 } });
});

// Sent from the platform address through Resend; replies go to the Academy, not to the instructor's own inbox, and the
// email asks the student to reply in Messages. Every email is logged in the student's contact history (which the
// Academy's monitoring screen shows) and in the audit log.
route("POST", "/api/app/instructor/email", ["instructor"], async (c) => {
  const b = await c.body<{ to?: unknown; subject?: unknown; body?: unknown }>();
  const ch = new Checker();
  const to = ch.req(b.to, "Who to email", 64);
  if (typeof b.subject === "string" && b.subject.trim().length > 160) ch.errors.push("The subject must be 160 characters or fewer.");
  if (typeof b.body === "string" && b.body.trim().length > 5000) ch.errors.push("The message must be 5,000 characters or fewer.");
  const subject = ch.req(b.subject, "Subject", 160);
  const body = ch.req(b.body, "Message", 5000);
  ch.done();
  await limit(c, "instructor-email", 5, 3600);
  await limit(c, "instructor-email-day", 20, 86400);
  const all_ = await myStudents(c);
  const rcpts = to === "all" ? all_ : all_.filter((s) => s.id === to);
  if (!rcpts.length) throw to === "all" ? new ApiError(400, "no_students", "You have no current students to email.") : notFound("That student");
  const paras = body.split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
  const mails: Mail[] = rcpts.map((r) => ({ to: r.email, subject,
    html: layout(subject, `<p>Dear ${esc(r.full_name.split(" ")[0] || "student")},</p>${paras}<p>From ${esc(c.user.full_name)}, your instructor for ${esc(progName(r.programme_slug))}, sent through the Skill Mountain Academy learning platform. To reply, use Messages in your learning space.</p>`, { kind: "notification" }) }));
  const outcome = new Map<string, "sent" | "failed">();
  for (let i = 0; i < mails.length; i += BATCH_MAX) {
    const r = await deliverBatch(c.env, mails.slice(i, i + BATCH_MAX));
    rcpts.slice(i, i + BATCH_MAX).forEach((x) => outcome.set(x.id, r.ok ? "sent" : "failed"));
  }
  const at = nowIso();
  const summary = body.slice(0, 1000);
  // One statement each for the contact history and the in-app copy, whatever the number of students.
  await run(c.db, `INSERT INTO contact_log (id, student_id, target, channel, outcome, subject, summary, by_user, created_at)
    SELECT lower(hex(randomblob(16))), json_extract(value, '$.id'), 'student', 'email', json_extract(value, '$.outcome'), ?2, ?3, ?4, ?5 FROM json_each(?1)`,
    JSON.stringify(rcpts.map((r) => ({ id: r.id, outcome: outcome.get(r.id) }))), subject, summary, c.user.id, at);
  await run(c.db, `INSERT INTO notifications (id, user_id, kind, title, body, link, created_at, read_at, emailed_at, priority)
    SELECT lower(hex(randomblob(16))), json_extract(value, '$.id'), 'instructor.email', ?2, ?3, '/app/?tab=messages', ?4, NULL, json_extract(value, '$.emailed'), 'normal' FROM json_each(?1)`,
    JSON.stringify(rcpts.map((r) => ({ id: r.id, emailed: outcome.get(r.id) === "sent" ? at : null }))), subject, `From ${c.user.full_name}: ${summary}`, at);
  const sent = [...outcome.values()].filter((v) => v === "sent").length;
  await c.audit("instructor.email", "user", to === "all" ? c.user.id : to, { to: to === "all" ? "all" : "student", recipients: rcpts.length, sent, subject });
  if (!sent) throw new ApiError(502, "email_failed", "The email could not be sent. It has been recorded as a failed attempt; please tell the Academy.");
  return ok({ recipients: rcpts.length, sent, failed: rcpts.length - sent });
});

// ======================= holidays =======================
route("GET", "/api/app/admin/holidays", ["admin"], async (c) =>
  ok({ holidays: (await listHolidays(c.db, addDays(lagosDate(new Date()), -30))).map((h) => ({ date: h.date, name: h.name, cancelled: h.cancelled, createdAt: h.created_at })) }));

// Adding a holiday cancels that day's classes (Lagos date) and tells every student and instructor affected, once each.
// The weekly timetables are not changed, and no class is created on that date afterwards.
route("POST", "/api/app/admin/holidays", ["admin"], async (c) => {
  await limit(c, "holidays", 30, 3600);
  const b = await c.body<{ date?: unknown; name?: unknown }>();
  const ch = new Checker();
  const name = ch.req(b.name, "Holiday name", 80);
  const today = lagosDate(new Date());
  if (!isDate(b.date)) ch.errors.push("Give the date as YYYY-MM-DD.");
  else if (String(b.date) < today) ch.errors.push("The holiday must be today or later.");
  else if (String(b.date) > addDays(today, 400)) ch.errors.push("Add holidays at most a year ahead.");
  ch.done();
  const date = String(b.date);
  if (await getHoliday(c.db, date)) throw new ApiError(409, "exists", "That date is already a holiday.");
  const at = nowIso();
  await addHoliday(c.db, { date, name, created_by: c.user.id, created_at: at });
  const cancelled = await cancelForHoliday(c.db, date, name, c.user.id, at);
  const told = cancelled ? await tellChanged(c, await autoChanged(c.db, "holiday", date, 500), (x) => ({ kind: "session.cancelled", title: `No class on ${date}: ${name}`,
    body: x.forStudent ? `The Academy is closed on ${date} (${name}), so this class is cancelled:\n${x.list}\nYour weekly timetable stays the same.`
      : `The Academy is closed on ${date} (${name}), so these classes are cancelled:\n${x.list}`, link: "/app/" }), true) : { people: 0, sent: 0, failed: 0 };
  await c.audit("holiday.add", "holiday", date, { name, cancelled, told: told.people, emailed: told.sent });
  return ok({ holiday: { date, name, cancelled }, told: told.people, emailed: told.sent }, 201);
});

// Removing a future holiday brings back the classes it cancelled (where the timetable still applies) and creates that
// day's classes from the current timetables; the people affected are told.
route("DELETE", "/api/app/admin/holidays/:date", ["admin"], async (c) => {
  await limit(c, "holidays", 30, 3600);
  const date = c.params.date;
  const h = isDate(date) ? await getHoliday(c.db, date) : null;
  if (!h) throw notFound("That holiday");
  const today = lagosDate(new Date());
  if (date < today) throw new ApiError(400, "past", "A past holiday cannot be removed.");
  const at = nowIso();
  const before = new Set((await autoChanged(c.db, "holiday", date, 500)).map((x) => x.id));
  await removeHoliday(c.db, date);
  const restored = await restoreAfterHoliday(c.db, date, at);
  const created = date <= addDays(today, 13) ? await generateSessions(c.db, date, 1) : 0;
  const back = (await autoChanged(c.db, "holiday_restored", date, 500)).filter((x) => before.has(x.id) || x.created_at >= at);
  const told = back.length ? await tellChanged(c, back, (x) => ({ kind: "session.restored", title: `Classes back on ${date}`,
    body: x.forStudent ? `${h.name} on ${date} is no longer an Academy holiday, so this class goes ahead:\n${x.list}` : `${h.name} on ${date} is no longer an Academy holiday, so these classes go ahead:\n${x.list}`, link: "/app/" }), true)
    : { people: 0, sent: 0, failed: 0 };
  await c.audit("holiday.remove", "holiday", date, { name: h.name, restored, created, told: told.people });
  return ok({ restored, created, told: told.people });
});
