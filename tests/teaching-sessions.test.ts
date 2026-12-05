// Prompt 11: teaching sessions. The instructor's own Google Meet room fills every class; session notes with a summary
// shared with the student; instructor email to one or all of their students; extra, moved and cancelled classes,
// Academy holidays and enrolment changes, with an email to the student on every change. Behaviour only: the real Worker
// on a local D1 with Resend mocked.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startWorker } from "./worker-harness.ts";
import { setup, signIn, type Session, eligible } from "./lms-helpers.ts";

let w: Awaited<ReturnType<typeof startWorker>>;
let admin: Session, insA: Session, insB: Session, stuA: Session, stuB: Session, stuC: Session;
const ids: Record<string, string> = {};
const LINK_A = "https://meet.google.com/abc-defg-hij";
const lagosDate = (d: Date) => new Date(d.getTime() + 3600_000).toISOString().slice(0, 10);
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();
const tomorrow = () => addDays(lagosDate(new Date()), 1);
const sql = async (q: string, ...a: unknown[]) => (await w.db()).prepare(q).bind(...a).run();
const rows = async <T = Record<string, unknown>>(q: string, ...a: unknown[]) => (await (await w.db()).prepare(q).bind(...a).all<T>()).results;
const resetLimits = () => sql("DELETE FROM rate_limits");
type Mail = { to: string[]; subject: string; html: string };
// Every email sent since `from`, whether sent one at a time or in a Resend batch.
const mails = (from: number): Mail[] => w.calls.slice(from).filter((c) => c.url.includes("api.resend.com")).flatMap((c) => { const b = JSON.parse(c.body); return Array.isArray(b) ? b : [b]; });
const mailTo = (from: number, who: string, subject: RegExp) => mails(from).filter((m) => m.to.includes(who) && subject.test(m.subject));
const waitMail = (from: number, who: string, subject: RegExp) => w.waitFor(() => mailTo(from, who, subject).length > 0);

before(async () => {
  w = await startWorker();
  const s = await setup(w);
  admin = s.admin;
  ids.insA = await s.make("instructor", "p11insa@example.com", "Ada Instructor");
  ids.insB = await s.make("instructor", "p11insb@example.com", "Bola Instructor");
  ids.stuA = await s.make("student", "p11stua@example.com", "Chidi Student");
  ids.stuB = await s.make("student", "p11stub@example.com", "Dayo Student");
  ids.stuC = await s.make("student", "p11stuc@example.com", "Efe Student");
  [insA, insB, stuA, stuB, stuC] = await Promise.all(["p11insa", "p11insb", "p11stua", "p11stub", "p11stuc"].map((n) => signIn(w, `${n}@example.com`)));
  await eligible(admin, ids.insA, "cloud", "graphics");
  await eligible(admin, ids.insB, "graphics");
  ids.enA = (await admin.json<{ enrolment: { id: string } }>("POST", "/api/app/admin/enrolments", { studentId: ids.stuA, programme: "cloud", instructorId: ids.insA })).enrolment.id;
  ids.enC = (await admin.json<{ enrolment: { id: string } }>("POST", "/api/app/admin/enrolments", { studentId: ids.stuC, programme: "cloud", instructorId: ids.insA })).enrolment.id;
  ids.enB = (await admin.json<{ enrolment: { id: string } }>("POST", "/api/app/admin/enrolments", { studentId: ids.stuB, programme: "graphics", instructorId: ids.insB })).enrolment.id;
});
after(async () => { await w.dispose(); });

// ================================================================ Google Meet links ====
test("P11.1 Meet: only real Meet links; the instructor's own room fills every new class, extra classes and reassigned classes", async () => {
  for (const url of ["https://zoom.us/j/123", "javascript:alert(1)", "http://meet.google.com/abc-defg-hij", "https://meet.google.com.evil.example/abc-defg-hij"])
    assert.equal((await insA.send("PUT", "/api/app/instructor/meet-link", { url, apply: "empty" })).status, 400, url);
  await insA.json("PUT", "/api/app/instructor/meet-link", { url: LINK_A, apply: "empty" });
  const d = tomorrow();
  await admin.json("POST", `/api/app/admin/enrolments/${ids.enA}/timetable`, { weekday: weekday(d), startTime: "10:00", durationMin: 45 });
  await admin.json("POST", `/api/app/admin/enrolments/${ids.enC}/timetable`, { weekday: weekday(d), startTime: "12:00", durationMin: 45 });
  await admin.json("POST", `/api/app/admin/enrolments/${ids.enB}/timetable`, { weekday: weekday(d), startTime: "14:00", durationMin: 60 });
  const a = await rows<{ meet_url: string | null }>("SELECT meet_url FROM class_sessions WHERE enrolment_id IN (?1, ?2)", ids.enA, ids.enC);
  assert.ok(a.length >= 4 && a.every((x) => x.meet_url === LINK_A), "every generated class of instructor A has A's room");
  const b = await rows<{ meet_url: string | null }>("SELECT meet_url FROM class_sessions WHERE enrolment_id = ?1", ids.enB);
  assert.ok(b.length >= 2 && b.every((x) => x.meet_url === null), "instructor B has no room: no link is invented");
  // An extra class takes the room too, and the student and instructor are emailed about it.
  const t0 = w.calls.length;
  const extra = await admin.json<{ session: { id: string; meetUrl: string } }>("POST", "/api/app/admin/sessions", { enrolmentId: ids.enA, date: addDays(d, 2), startTime: "16:00", durationMin: 45 });
  assert.equal(extra.session.meetUrl, LINK_A);
  assert.ok(await waitMail(t0, "p11stua@example.com", /^Extra class/), "student emailed about the extra class");
  assert.ok(await waitMail(t0, "p11insa@example.com", /^Extra class/), "instructor emailed too");
  ids.extra = extra.session.id;
  // Moving instructor B's student to A: the future classes take A's room.
  await admin.json("PATCH", `/api/app/admin/enrolments/${ids.enB}`, { instructorId: ids.insA, reason: "Availability" });
  const moved = await rows<{ meet_url: string | null; instructor_id: string }>("SELECT meet_url, instructor_id FROM class_sessions WHERE enrolment_id = ?1 AND status = 'scheduled'", ids.enB);
  assert.ok(moved.every((x) => x.instructor_id === ids.insA && x.meet_url === LINK_A));
  await admin.json("PATCH", `/api/app/admin/enrolments/${ids.enB}`, { instructorId: ids.insB, reason: "Back to the usual instructor" });
  assert.ok((await rows<{ meet_url: string | null }>("SELECT meet_url FROM class_sessions WHERE enrolment_id = ?1 AND status = 'scheduled'", ids.enB)).every((x) => x.meet_url === null), "B has no room: links cleared, not kept from A");
  // Removing the room keeps the links classes already have.
  await insA.json("PUT", "/api/app/instructor/meet-link", { url: "", apply: "none" });
  assert.equal((await rows("SELECT id FROM class_sessions WHERE enrolment_id = ?1 AND meet_url = ?2", ids.enA, LINK_A)).length >= 2, true);
  await insA.json("PUT", "/api/app/instructor/meet-link", { url: LINK_A, apply: "empty" });
});

test("P11.2 Meet: a class within 24 hours with no link warns its instructor once; classes with a link do not", async () => {
  const worker = await w.mf.getWorker();
  let T = new Date(Date.now() + 2 * 60_000);
  if (T.getUTCHours() === 5) T = new Date(T.getTime() + 3600_000); // stay clear of the daily run
  // A one-off class for each instructor 20 hours ahead: A's takes A's room, B's has none.
  const at = (min: number) => new Date(T.getTime() + min * 60_000).toISOString();
  for (const [en, stu, ins, link] of [[ids.enB, ids.stuB, ids.insB, null], [ids.enA, ids.stuA, ids.insA, LINK_A]] as const)
    await sql("INSERT INTO class_sessions (id, enrolment_id, timetable_id, student_id, instructor_id, starts_at, ends_at, meet_url, status, created_at) VALUES (?1, ?2, NULL, ?3, ?4, ?5, ?6, ?7, 'scheduled', ?8)",
      crypto.randomUUID(), en, stu, ins, at(20 * 60), at(20 * 60 + 45), link, new Date().toISOString());
  const t0 = w.calls.length;
  await worker.scheduled({ cron: "*/5 * * * *", scheduledTime: T });
  assert.ok(await waitMail(t0, "p11insb@example.com", /^Add the Meet link/), "instructor B warned");
  assert.equal(mailTo(t0, "p11insa@example.com", /^Add the Meet link/).length, 0, "instructor A's classes all have a link");
  const t1 = w.calls.length;
  await worker.scheduled({ cron: "*/5 * * * *", scheduledTime: new Date(T.getTime() + 60_000) });
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(mailTo(t1, "p11insb@example.com", /^Add the Meet link/).length, 0, "not twice");
});

// ================================================================ session notes ====
async function pastClass(enrolment: string, student: string, instructor: string) {
  const id = crypto.randomUUID();
  const start = new Date(Date.now() - 2 * 3600_000).toISOString();
  await sql("INSERT INTO class_sessions (id, enrolment_id, timetable_id, student_id, instructor_id, starts_at, ends_at, status, created_at) VALUES (?1, ?2, NULL, ?3, ?4, ?5, ?6, 'completed', ?7)",
    id, enrolment, student, instructor, start, new Date(Date.now() - 75 * 60_000).toISOString(), start);
  return id;
}

test("P11.3 notes: private to the instructor; the student reads the summary only once it is shared, and is told", async () => {
  const past = await pastClass(ids.enA, ids.stuA, ids.insA);
  ids.past = past;
  const future = (await rows<{ id: string }>("SELECT id FROM class_sessions WHERE enrolment_id = ?1 AND status = 'scheduled' ORDER BY starts_at", ids.enA))[0].id;
  assert.equal((await insA.send("PUT", `/api/app/instructor/sessions/${future}/notes`, { notes: "x" })).status, 400, "not before the class starts");
  await insA.json("PUT", `/api/app/instructor/sessions/${past}/notes`, { notes: "Struggles with IAM policies; revisit.", summary: "We covered IAM roles. Practise writing a least-privilege policy.", share: false });
  assert.deepEqual((await stuA.json<{ summaries: unknown[] }>("GET", "/api/app/student/session-summaries")).summaries, [], "not shared yet");
  assert.equal((await insA.send("PUT", `/api/app/instructor/sessions/${past}/notes`, { notes: "n", summary: "", share: true })).status, 400, "sharing needs a summary");
  assert.equal((await insA.send("PUT", `/api/app/instructor/sessions/${past}/notes`, { notes: "x".repeat(5001) })).status, 400, "length checked");
  const t0 = w.calls.length;
  await insA.json("PUT", `/api/app/instructor/sessions/${past}/notes`, { notes: "Struggles with IAM policies; revisit.", summary: "We covered IAM roles. Practise writing a least-privilege policy.", share: true });
  assert.ok(await waitMail(t0, "p11stua@example.com", /^Class summary/), "student told the first time it is shared");
  const sum = await stuA.json<{ summaries: Record<string, unknown>[] }>("GET", "/api/app/student/session-summaries");
  assert.equal(sum.summaries.length, 1);
  assert.equal(sum.summaries[0].summary, "We covered IAM roles. Practise writing a least-privilege policy.");
  assert.equal(sum.summaries[0].instructorName, "Ada Instructor");
  assert.ok(!JSON.stringify(sum).includes("Struggles"), "private notes never reach the student");
  // Editing a shared summary does not email again.
  const t1 = w.calls.length;
  await insA.json("PUT", `/api/app/instructor/sessions/${past}/notes`, { notes: "Struggles with IAM policies; revisit.", summary: "We covered IAM roles and policies.", share: true });
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(mailTo(t1, "p11stua@example.com", /^Class summary/).length, 0);
  assert.equal((await stuA.json<{ summaries: { summary: string }[] }>("GET", "/api/app/student/session-summaries")).summaries[0].summary, "We covered IAM roles and policies.");
  // Nobody else sees them.
  assert.deepEqual((await stuC.json<{ summaries: unknown[] }>("GET", "/api/app/student/session-summaries")).summaries, []);
  assert.equal((await insB.get(`/api/app/instructor/sessions/${past}/notes`)).status, 403, "another instructor cannot open the notes");
  assert.equal((await insB.send("PUT", `/api/app/instructor/sessions/${past}/notes`, { notes: "x" })).status, 403);
  assert.equal((await insB.get(`/api/app/instructor/students/${ids.stuA}/notes`)).status, 404, "another instructor cannot list this student's notes");
  for (const p of [`/api/app/instructor/sessions/${past}/notes`, `/api/app/instructor/students/${ids.stuA}/notes`, "/api/app/instructor/notes"]) assert.equal((await stuA.get(p)).status, 403, p);
  // The instructor's views: per class and per student.
  const one = await insA.json<{ note: { notes: string; shared: boolean } }>("GET", `/api/app/instructor/sessions/${past}/notes`);
  assert.deepEqual([one.note.notes, one.note.shared], ["Struggles with IAM policies; revisit.", true]);
  const per = await insA.json<{ notes: { sessionId: string; notes: string; studentName: string }[] }>("GET", `/api/app/instructor/students/${ids.stuA}/notes`);
  assert.deepEqual(per.notes.map((n) => [n.sessionId, n.studentName]), [[past, "Chidi Student"]]);
  assert.ok((await insA.json<{ notes: { sessionId: string }[] }>("GET", "/api/app/instructor/notes")).notes.some((n) => n.sessionId === past));
  // Unsharing hides it again.
  await insA.json("PUT", `/api/app/instructor/sessions/${past}/notes`, { notes: "Struggles with IAM policies; revisit.", summary: "We covered IAM roles and policies.", share: false });
  assert.deepEqual((await stuA.json<{ summaries: unknown[] }>("GET", "/api/app/student/session-summaries")).summaries, []);
  assert.ok((await rows("SELECT id FROM audit_log WHERE action = 'session.notes' AND target_id = ?1", past)).length >= 3, "audited");
});

// ================================================================ instructor email ====
test("P11.4 email: to one student or to all of the instructor's students, from the platform, logged, separate recipients, rate limited", async () => {
  await resetLimits();
  const t0 = w.calls.length;
  const r1 = await insA.json<{ recipients: number; sent: number }>("POST", "/api/app/instructor/email", { to: ids.stuA, subject: "Before Thursday", body: "Please read chapter 2.\n\n<script>alert(1)</script>" });
  assert.deepEqual([r1.recipients, r1.sent], [1, 1]);
  const m1 = mailTo(t0, "p11stua@example.com", /^Before Thursday$/);
  assert.equal(m1.length, 1);
  assert.match(m1[0].html, /From Ada Instructor, your instructor for/);
  assert.match(m1[0].html, /use Messages in your learning space/);
  assert.ok(!m1[0].html.includes("<script>"), "the message is escaped");
  assert.equal(mails(t0).length, 1, "nobody else emailed");
  const t1 = w.calls.length;
  const r2 = await insA.json<{ recipients: number; sent: number }>("POST", "/api/app/instructor/email", { to: "all", subject: "Holiday homework", body: "Revise modules 1 to 3." });
  assert.deepEqual([r2.recipients, r2.sent], [2, 2]);
  const batch = mails(t1);
  assert.deepEqual(batch.map((m) => m.to).sort(), [["p11stua@example.com"], ["p11stuc@example.com"]], "one email per student; no student sees another's address");
  assert.equal(w.calls.slice(t1).filter((c) => c.url.includes("api.resend.com")).length, 1, "one request to Resend for all of them");
  const log = await rows<{ student_id: string; outcome: string; subject: string }>("SELECT student_id, outcome, subject FROM contact_log WHERE by_user = ?1 ORDER BY created_at", ids.insA);
  assert.equal(log.length, 3);
  assert.ok(log.every((l) => l.outcome === "sent"));
  assert.ok((await rows("SELECT id FROM notifications WHERE user_id = ?1 AND kind = 'instructor.email'", ids.stuC)).length === 1, "in-app copy");
  assert.equal((await rows("SELECT id FROM audit_log WHERE action = 'instructor.email' AND actor_id = ?1", ids.insA)).length, 2);
  const mine = await insA.json<{ students: { id: string }[]; sent: unknown[] }>("GET", "/api/app/instructor/email");
  assert.deepEqual(mine.students.map((s) => s.id).sort(), [ids.stuA, ids.stuC].sort());
  assert.equal(mine.sent.length, 3);
  // Not someone else's student; input checked; students cannot use it.
  assert.equal((await insA.send("POST", "/api/app/instructor/email", { to: ids.stuB, subject: "x", body: "y" })).status, 404);
  assert.equal((await insA.send("POST", "/api/app/instructor/email", { to: "all", subject: "", body: "y" })).status, 400);
  assert.equal((await stuA.send("POST", "/api/app/instructor/email", { to: "all", subject: "x", body: "y" })).status, 403);
  // 5 sends an hour.
  for (let i = 0; i < 2; i++) await insA.json("POST", "/api/app/instructor/email", { to: ids.stuA, subject: `Note ${i}`, body: "Reminder." });
  assert.equal((await insA.send("POST", "/api/app/instructor/email", { to: ids.stuA, subject: "Sixth", body: "Too many." })).status, 429);
  await resetLimits();
});

// ================================================================ timetable changes ====
test("P11.5 one class moved or cancelled by the Academy: the student is emailed; the weekly timetable stays", async () => {
  const [tt] = await rows<Record<string, unknown>>("SELECT * FROM timetables WHERE enrolment_id = ?1 AND effective_to IS NULL", ids.enC);
  const [s1, s2] = await rows<{ id: string }>("SELECT id FROM class_sessions WHERE enrolment_id = ?1 AND status = 'scheduled' AND timetable_id IS NOT NULL ORDER BY starts_at", ids.enC);
  const t0 = w.calls.length;
  const moved = await admin.json<{ session: { meetUrl: string } }>("POST", `/api/app/admin/sessions/${s1.id}/reschedule`, { date: addDays(tomorrow(), 3), startTime: "15:00", reason: "Instructor travelling" });
  assert.equal(moved.session.meetUrl, LINK_A, "the moved class keeps its link");
  assert.ok(await waitMail(t0, "p11stuc@example.com", /^A class has been moved/));
  assert.equal((await admin.send("POST", `/api/app/admin/sessions/${s2.id}/cancel`, {})).status, 400, "a reason is required");
  assert.equal((await insA.send("POST", `/api/app/admin/sessions/${s2.id}/cancel`, { reason: "x" })).status, 403, "admins only");
  await admin.json("POST", `/api/app/admin/sessions/${s2.id}/cancel`, { reason: "Power outage at the studio" });
  assert.ok(await waitMail(t0, "p11stuc@example.com", /^A class was cancelled/));
  assert.match(mailTo(t0, "p11stuc@example.com", /^A class was cancelled/)[0].html, /Power outage at the studio/);
  assert.ok(await waitMail(t0, "p11insa@example.com", /^A class was cancelled/), "instructor told too");
  assert.equal((await admin.send("POST", `/api/app/admin/sessions/${s2.id}/cancel`, { reason: "again" })).status, 400, "only a scheduled class");
  const [after] = await rows<Record<string, unknown>>("SELECT * FROM timetables WHERE enrolment_id = ?1 AND effective_to IS NULL", ids.enC);
  assert.deepEqual(after, tt, "timetable untouched");
  assert.ok((await rows("SELECT id FROM audit_log WHERE action = 'session.cancel' AND target_id = ?1", s2.id)).length === 1);
});

test("P11.6 holidays: that day's classes are cancelled and everyone affected is emailed once; no class is created on it; removing it restores them", async () => {
  const d = tomorrow();
  const day = (await rows<{ id: string; enrolment_id: string }>("SELECT id, enrolment_id FROM class_sessions WHERE status = 'scheduled' AND date(starts_at, '+1 hour') = ?1", d));
  assert.ok(day.length >= 2, "classes exist tomorrow (A and B; C's was moved)");
  for (const u of [insA, stuB]) assert.equal((await u.send("POST", "/api/app/admin/holidays", { date: d, name: "Test day" })).status, 403);
  assert.equal((await admin.send("POST", "/api/app/admin/holidays", { date: addDays(lagosDate(new Date()), -1), name: "Past" })).status, 400);
  assert.equal((await admin.send("POST", "/api/app/admin/holidays", { date: "2026-13-40", name: "Bad" })).status, 400);
  const t0 = w.calls.length;
  const r = await admin.json<{ holiday: { cancelled: number }; told: number; emailed: number }>("POST", "/api/app/admin/holidays", { date: d, name: "Founders' Day" });
  assert.equal(r.holiday.cancelled, day.length);
  const after = await rows<{ status: string; auto_cancel: string; holiday_date: string }>(`SELECT status, auto_cancel, holiday_date FROM class_sessions WHERE id IN (${day.map(() => "?").join(",")})`, ...day.map((x) => x.id));
  assert.ok(after.every((x) => x.status === "cancelled" && x.auto_cancel === "holiday" && x.holiday_date === d));
  for (const who of ["p11stua@example.com", "p11stub@example.com", "p11insa@example.com", "p11insb@example.com"])
    assert.equal(mailTo(t0, who, /^No class on/).length, 1, `${who} told once`);
  assert.match(mailTo(t0, "p11stua@example.com", /^No class on/)[0].html, /Founders/);
  assert.equal(mailTo(t0, "p11stuc@example.com", /^No class on/).length, 0, "student C had no class that day");
  assert.equal((await admin.send("POST", "/api/app/admin/holidays", { date: d, name: "Again" })).status, 409);
  const list = await admin.json<{ holidays: { date: string; cancelled: number }[] }>("GET", "/api/app/admin/holidays");
  assert.deepEqual(list.holidays.map((h) => [h.date, h.cancelled]), [[d, day.length]]);
  // The daily run does not create a class on the holiday.
  const worker = await w.mf.getWorker();
  await worker.scheduled({ cron: "*/5 * * * *", scheduledTime: new Date(`${lagosDate(new Date())}T05:01:00Z`) });
  assert.equal((await rows("SELECT id FROM class_sessions WHERE status = 'scheduled' AND date(starts_at, '+1 hour') = ?1", d)).length, 0, "no class created on the holiday");
  // The student's calendar shows the class as cancelled.
  const mine = await stuA.json<{ sessions: { startsAt: string; status: string }[] }>("GET", "/api/app/student/sessions");
  assert.ok(mine.sessions.some((s) => lagosDate(new Date(s.startsAt)) === d && s.status === "cancelled"));
  // Removing it brings the classes back and tells the people.
  const t1 = w.calls.length;
  const back = await admin.json<{ restored: number; told: number }>("DELETE", `/api/app/admin/holidays/${d}`);
  assert.equal(back.restored, day.length);
  assert.equal((await rows("SELECT id FROM class_sessions WHERE status = 'scheduled' AND date(starts_at, '+1 hour') = ?1", d)).length, day.length);
  assert.ok(mailTo(t1, "p11stua@example.com", /^Classes back on/).length === 1 && mailTo(t1, "p11stub@example.com", /^Classes back on/).length === 1);
  assert.equal((await admin.send("DELETE", `/api/app/admin/holidays/${d}`)).status, 404);
  assert.ok((await rows("SELECT id FROM audit_log WHERE action IN ('holiday.add', 'holiday.remove') AND target_id = ?1", d)).length === 2);
});

test("P11.7 an enrolment paused, then active again: its future classes are cancelled, then restored, with an email each time", async () => {
  const before = await rows<{ id: string }>("SELECT id FROM class_sessions WHERE enrolment_id = ?1 AND status = 'scheduled' AND starts_at > ?2", ids.enB, new Date().toISOString());
  assert.ok(before.length >= 2);
  const t0 = w.calls.length;
  await admin.json("PATCH", `/api/app/admin/enrolments/${ids.enB}`, { status: "paused" });
  const paused = await rows<{ status: string; auto_cancel: string }>("SELECT status, auto_cancel FROM class_sessions WHERE enrolment_id = ?1 AND starts_at > ?2", ids.enB, new Date().toISOString());
  assert.ok(paused.every((x) => x.status === "cancelled" && x.auto_cancel === "enrolment"), "no reminders go out for a paused enrolment");
  const m = mailTo(t0, "p11stub@example.com", /^Classes cancelled/);
  assert.equal(m.length, 1, "one email listing the classes");
  assert.match(m[0].html, /paused/);
  assert.equal(mailTo(t0, "p11insb@example.com", /^Classes cancelled/).length, 1);
  const t1 = w.calls.length;
  await admin.json("PATCH", `/api/app/admin/enrolments/${ids.enB}`, { status: "active" });
  const active = await rows<{ id: string }>("SELECT id FROM class_sessions WHERE enrolment_id = ?1 AND status = 'scheduled' AND starts_at > ?2", ids.enB, new Date().toISOString());
  assert.deepEqual(active.map((x) => x.id).sort(), before.map((x) => x.id).sort(), "the same classes come back");
  assert.equal(mailTo(t1, "p11stub@example.com", /^Classes resume/).length, 1);
  // A class cancelled by a person stays cancelled.
  const enC = await rows<{ id: string }>("SELECT id FROM class_sessions WHERE enrolment_id = ?1 AND status = 'cancelled' AND auto_cancel IS NULL", ids.enC);
  await admin.json("PATCH", `/api/app/admin/enrolments/${ids.enC}`, { status: "paused" });
  await admin.json("PATCH", `/api/app/admin/enrolments/${ids.enC}`, { status: "active" });
  const still = await rows<{ status: string }>(`SELECT status FROM class_sessions WHERE id IN (${enC.map(() => "?").join(",")})`, ...enC.map((x) => x.id));
  assert.ok(enC.length >= 1 && still.every((x) => x.status === "cancelled"));
});
