// Prompt 13: grades and records, through the real Worker and D1 (Miniflare) with email mocked. Behaviour only: the
// grading scale, the final grade, the student's record and transcript PDF (read back with pdf.js), the grade book and
// its CSV, audited mark corrections, the internship and the completion rules.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startWorker } from "./worker-harness.ts";
import { eligible, setup, signIn, type Session } from "./lms-helpers.ts";
import { Pdf } from "../src/server/pdf.ts";
import { completionChecks, DEFAULT_COMPLETION, DEFAULT_SCALE, finalGrade, letterFor, DEFAULT_WEIGHTS } from "../src/server/lms/assessments.ts";

type W = Awaited<ReturnType<typeof startWorker>>;
let w: W;
let admin: Session, ins: Session, insB: Session, finance: Session;
const st: Record<string, Session> = {};
const ids: Record<string, string> = {};
const days = (n: number) => new Date(Date.now() + n * 86400_000).toISOString();
const db = async () => w.db();
const one = async <T = Record<string, unknown>>(q: string, ...a: unknown[]) => (await (await db()).prepare(q).bind(...a).first<T>());
const reset = async () => { await (await db()).prepare("DELETE FROM rate_limits").run(); };
async function pdfText(bytes: ArrayBuffer) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
  const doc = await task.promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) pages.push((await (await doc.getPage(i)).getTextContent()).items.map((x) => ("str" in x ? x.str : "")).join(" "));
  await task.destroy();
  return { pages: doc.numPages, text: pages.join("\n").replace(/\s+/g, " ") };
}
type Rec = { enrolmentId: string; grade: { pct: number | null; letter: string | null; passed: boolean | null; provisional: boolean; missed: number; categories: { category: string; averagePct: number | null; count: number }[] };
  attendance: { pct: number | null }; progress: { lessonsDone: number; lessonsTotal: number; modulesComplete: number }; completion: { checks: { rule: string; met: boolean }[]; allMet: boolean };
  results: { id: string; form: string; title: string; state: string; corrected: boolean }[] };
const record = async (s: Session, id: string) => s.json<{ enrolments: Rec[]; corrections: { reason: string; oldScore: number; newScore: number }[]; scale: { text: string } }>("GET", `/api/app/students/${id}/record`);

before(async () => {
  w = await startWorker();
  const s = await setup(w);
  admin = s.admin;
  ids.ins = await s.make("instructor", "gr-ins@example.com", "Ada Instructor");
  ids.insB = await s.make("instructor", "gr-insb@example.com", "Bola Instructor");
  ids.s1 = await s.make("student", "gr-s1@example.com", "Chidi Okafor");
  ids.s2 = await s.make("student", "gr-s2@example.com", "Ngozi Eze");
  ids.s3 = await s.make("student", "gr-s3@example.com", "Tunde Bello");
  await eligible(admin, ids.ins, "webdev");
  await eligible(admin, ids.insB, "graphics");
  const enrol = async (stu: string, programme: string, instructorId: string) => (await admin.json<{ enrolment: { id: string } }>("POST", "/api/app/admin/enrolments", { studentId: ids[stu], programme, instructorId })).enrolment.id;
  ids.e1 = await enrol("s1", "webdev", ids.ins);
  ids.e2 = await enrol("s2", "webdev", ids.ins);
  ids.e3 = await enrol("s3", "graphics", ids.insB);
  ins = await signIn(w, "gr-ins@example.com");
  insB = await signIn(w, "gr-insb@example.com");
  for (const n of [1, 2, 3]) st[`s${n}`] = await signIn(w, `gr-s${n}@example.com`);
  await (await db()).prepare("INSERT INTO users (id, email, role, full_name, status, created_at, admin_role) VALUES ('fin-1', 'gr-fin@example.com', 'admin', 'Finance Admin', 'active', ?1, 'finance')").bind(new Date().toISOString()).run();
  finance = await signIn(w, "gr-fin@example.com");

  // Modules: two courses; Chidi completes the first one's two lessons.
  const c1 = (await admin.json<{ course: { id: string } }>("POST", "/api/app/admin/courses", { programme: "webdev", title: "Module 1: HTML foundations" })).course.id;
  const c2 = (await admin.json<{ course: { id: string } }>("POST", "/api/app/admin/courses", { programme: "webdev", title: "Module 2: CSS layout" })).course.id;
  const lessons = [];
  for (const [c, t] of [[c1, "Elements"], [c1, "Forms"], [c2, "Flexbox"]]) lessons.push((await admin.json<{ lesson: { id: string } }>("POST", `/api/app/admin/courses/${c}/lessons`, { title: t })).lesson.id);
  await st.s1.json("POST", `/api/app/student/lessons/${lessons[0]}/complete`);
  await st.s1.json("POST", `/api/app/student/lessons/${lessons[1]}/complete`);

  // Work: a weekly test (Chidi 100%; Ngozi misses it) and an assignment (Chidi 30/50 = 60%; Ngozi 25/50 = 50%).
  const t = await ins.json<{ set: { id: string } }>("POST", "/api/app/assessment-sets", { programme: "webdev", category: "weekly_test", title: "Week 1 test", closesAt: days(2),
    questions: [{ type: "tf", prompt: "HTML structures pages.", answer: true, points: 2 }] });
  const q1 = (await st.s1.json<{ quizzes: { id: string; setId?: string }[] }>("GET", "/api/app/student/quizzes")).quizzes.find((q) => q.setId === t.set.id)!;
  await st.s1.json("POST", `/api/app/student/quizzes/${q1.id}/start`);
  await st.s1.json("POST", `/api/app/student/quizzes/${q1.id}/submit`, { answers: [true] });
  await (await db()).prepare("UPDATE quizzes SET due_at = ?2 WHERE set_id = ?1").bind(t.set.id, days(-0.01)).run(); // closed: Ngozi missed it
  const a = await ins.json<{ set: { id: string } }>("POST", "/api/app/assessment-sets", { programme: "webdev", category: "assignment", form: "assignment", title: "Build a form page", instructions: "Make it.", closesAt: days(3), maxScore: 50 });
  for (const [k, score] of [["s1", 30], ["s2", 25]] as const) {
    const asg = (await st[k].json<{ assignments: { id: string; setId?: string }[] }>("GET", "/api/app/student/assignments?scope=all")).assignments.find((x) => x.setId === a.set.id)!;
    ids[`a_${k}`] = asg.id;
    await st[k].json("POST", `/api/app/student/assignments/${asg.id}/submission`, { text: "Done" });
    await ins.json("POST", `/api/app/instructor/assignments/${asg.id}/grade`, { score, feedback: "Marked" });
  }
  // Attendance: Chidi 3 attended, 1 missed (75%); Ngozi 1 attended, 3 missed (25%).
  const d = await db();
  const cls = (en: string, stu: string, n: number, status: string) => d.prepare("INSERT INTO class_sessions (id, enrolment_id, student_id, instructor_id, starts_at, ends_at, status, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?5)")
    .bind(`cs-${stu}-${n}`, en, ids[stu], ids.ins, days(-20 + n), days(-20 + n + 0.04), status);
  await d.batch([...[0, 1, 2].map((n) => cls(ids.e1, "s1", n, "completed")), cls(ids.e1, "s1", 3, "missed"), cls(ids.e2, "s2", 0, "completed"), ...[1, 2, 3].map((n) => cls(ids.e2, "s2", n, "missed"))]);
});
after(async () => { await w.dispose(); });

test("GR.1 the grading scale: Owner default A 70-100, B 60-69, C 50-59, D 45-49, F below 45, pass 50; only academic administrators change it", async () => {
  const g = await st.s1.json<{ text: string; scale: { passMark: number }; completion: Record<string, unknown> }>("GET", "/api/app/grading-scale");
  assert.equal(g.text, "A 70-100, B 60-69, C 50-59, D 45-49, F below 45");
  assert.equal(g.scale.passMark, 50);
  assert.deepEqual(g.completion, { minGrade: 50, minAttendance: 75, internship: true, feesPaid: true });
  for (const who of [ins, finance, st.s1]) assert.equal((await who.send("PUT", "/api/app/admin/settings/grading", { scale: DEFAULT_SCALE })).status, 403);
  assert.equal((await admin.send("PUT", "/api/app/admin/settings/grading", { scale: { bands: [{ letter: "A", min: 50 }, { letter: "B", min: 60 }, { letter: "F", min: 0 }], passMark: 50 } })).status, 400, "highest first");
  assert.equal((await admin.send("PUT", "/api/app/admin/settings/grading", { scale: { bands: [{ letter: "A", min: 70 }, { letter: "F", min: 10 }], passMark: 50 } })).status, 400, "the last starts at 0");
  // A change is audited and used at once; then restored.
  await admin.json("PUT", "/api/app/admin/settings/grading", { scale: { bands: [{ letter: "A", min: 80 }, { letter: "B", min: 50 }, { letter: "F", min: 0 }], passMark: 40 } });
  assert.equal((await st.s1.json<{ text: string }>("GET", "/api/app/grading-scale")).text, "A 80-100, B 50-79, F below 50");
  assert.ok(await one("SELECT 1 FROM audit_log WHERE action = 'settings.grading_scale'"));
  await admin.json("PUT", "/api/app/admin/settings/grading", { scale: DEFAULT_SCALE, completion: DEFAULT_COMPLETION });
});

test("GR.2 the student's record: final grade = Prompt 12 weighted total (missed work counts 0%), letter, pass, progress to completion, attendance", async () => {
  const r1 = (await record(st.s1, ids.s1)).enrolments[0];
  // Weekly test 100% (weight 20), assignment 60% (weight 30): (20*100 + 30*60) / 50 = 76.
  assert.deepEqual([r1.grade.pct, r1.grade.letter, r1.grade.passed, r1.grade.provisional], [76, "A", true, false]);
  assert.deepEqual([r1.progress.lessonsDone, r1.progress.lessonsTotal, r1.progress.modulesComplete], [2, 3, 1]);
  assert.equal(r1.attendance.pct, 75);
  const r2 = (await record(st.s2, ids.s2)).enrolments[0];
  // Missed weekly test 0% (20), assignment 50% (30): (0 + 1500) / 50 = 30 -> F.
  assert.deepEqual([r2.grade.pct, r2.grade.letter, r2.grade.passed, r2.grade.missed], [30, "F", false, 1]);
  assert.equal(r2.attendance.pct, 25);
  // Who may see it.
  assert.equal((await st.s2.send("GET", `/api/app/students/${ids.s1}/record`)).status, 403, "not another student's record");
  assert.equal((await insB.send("GET", `/api/app/students/${ids.s1}/record`)).status, 403, "not another instructor's student");
  assert.equal((await ins.json<{ enrolments: unknown[] }>("GET", `/api/app/students/${ids.s1}/record`)).enrolments.length, 1);
  assert.deepEqual((await record(st.s1, ids.s1)).corrections, [], "students do not get the corrections log");
});

test("GR.3 the transcript is a real PDF with the programme, modules, results, attendance and final grade", async () => {
  const r = await st.s1.send("GET", `/api/app/students/${ids.s1}/transcript?enrolment=${ids.e1}`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "application/pdf");
  assert.match(r.headers.get("content-disposition")!, /^attachment; filename="transcript-.*-webdev\.pdf"$/);
  const { text, pages } = await pdfText(await r.arrayBuffer());
  assert.ok(pages >= 1);
  for (const want of ["Skill Mountain Academy", "Academic transcript", "Chidi Okafor", "Web Development", "Final grade", "76% · Grade A · Pass", "A 70-100, B 60-69, C 50-59, D 45-49, F below 45",
    "Attendance", "75%: 3 classes attended, 1 missed", "Module 1: HTML foundations", "2 of 2", "Module 2: CSS layout", "Week 1 test", "2/2 (100%)", "Build a form page", "30/50 (60%)", "Weekly test", "Internship", "not a guarantee of employment"])
    assert.ok(text.includes(want), `transcript shows "${want}"`);
  assert.equal((await st.s2.send("GET", `/api/app/students/${ids.s1}/transcript?enrolment=${ids.e1}`)).status, 403);
  assert.equal((await st.s1.send("GET", `/api/app/students/${ids.s1}/transcript?enrolment=${ids.e3}`)).status, 404, "not someone else's enrolment");
  const ngozi = await pdfText(await (await st.s2.send("GET", `/api/app/students/${ids.s2}/transcript?enrolment=${ids.e2}`)).arrayBuffer());
  assert.ok(ngozi.text.includes("30% · Grade F · Not yet a pass") && ngozi.text.includes("Not submitted (0%)"));
  assert.ok(await one("SELECT 1 FROM audit_log WHERE action = 'transcript.download'"));
});

test("GR.4 the grade book: an instructor's own students per programme, with export to CSV (spreadsheet-safe)", async () => {
  const g = await ins.json<{ rows: { studentName: string; finalPct: number; letter: string; categories: Record<string, number | null>; attendancePct: number }[] }>("GET", "/api/app/gradebook?programme=webdev");
  assert.deepEqual(g.rows.map((r) => [r.studentName, r.finalPct, r.letter, r.categories.weekly_test, r.categories.assignment, r.attendancePct]), [["Chidi Okafor", 76, "A", 100, 60, 75], ["Ngozi Eze", 30, "F", 0, 50, 25]]);
  assert.equal((await insB.json<{ rows: unknown[] }>("GET", "/api/app/gradebook?programme=webdev")).rows.length, 0, "not another instructor's students");
  assert.equal((await st.s1.send("GET", "/api/app/gradebook")).status, 403);
  assert.equal((await admin.json<{ rows: unknown[] }>("GET", "/api/app/gradebook?programme=webdev")).rows.length, 2);
  // A name that a spreadsheet would run as a formula is written as text.
  await (await db()).prepare("UPDATE users SET full_name = '=HYPERLINK(\"x\")' WHERE id = ?1").bind(ids.s2).run();
  const csv = await ins.send("GET", "/api/app/gradebook.csv?programme=webdev");
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get("content-type")!, /^text\/csv/);
  const lines = (await csv.text()).replace(/^﻿/, "").trim().split("\r\n");
  assert.equal(lines[0], "Student,Registration No,Programme,Status,Instructor,Weekly tests %,Assignments %,Monthly exams %,Final exam %,Final grade %,Letter,Result,Provisional,Awaiting marking,Missed,Attendance %");
  assert.equal(lines.length, 3);
  assert.ok(lines.some((l) => /^Chidi Okafor,[^,]*,Web Development,active,Ada Instructor,100,60,,,76,A,Pass,no,0,0,75$/.test(l)));
  assert.ok(lines.some((l) => /^"'=HYPERLINK\(""x""\)",[^,]*,Web Development,active,Ada Instructor,0,50,,,30,F,Not yet a pass,no,0,1,25$/.test(l)), "formula neutralised");
  await (await db()).prepare("UPDATE users SET full_name = 'Ngozi Eze' WHERE id = ?1").bind(ids.s2).run();
  assert.ok(await one("SELECT 1 FROM audit_log WHERE action = 'gradebook.export'"));
});

test("GR.5 grade corrections: administrators only, with a reason, audited, kept in an append-only log; the grade follows", async () => {
  const body = { type: "assignment", id: ids.a_s2, score: 40, reason: "Second marker agreed the rubric was misapplied" };
  assert.equal((await ins.send("POST", "/api/app/admin/grades/correct", body)).status, 403, "instructors re-mark through marking, not corrections");
  assert.equal((await finance.send("POST", "/api/app/admin/grades/correct", body)).status, 403);
  assert.equal((await admin.send("POST", "/api/app/admin/grades/correct", { ...body, reason: "" })).status, 400, "a reason is required");
  assert.equal((await admin.send("POST", "/api/app/admin/grades/correct", { ...body, score: 51 })).status, 400, "not above the maximum");
  const t0 = w.calls.length;
  await admin.json("POST", "/api/app/admin/grades/correct", body);
  const row = (await one<{ old_score: number; new_score: number; reason: string }>("SELECT old_score, new_score, reason FROM grade_corrections WHERE target_id = ?1", ids.a_s2))!;
  assert.deepEqual([row.old_score, row.new_score, row.reason], [25, 40, body.reason]);
  assert.ok(await one("SELECT 1 FROM audit_log WHERE action = 'grade.correct' AND target_id = ?1", ids.a_s2));
  await assert.rejects((await db()).prepare("DELETE FROM grade_corrections").run(), /append_only/);
  await assert.rejects((await db()).prepare("UPDATE grade_corrections SET new_score = 1").run(), /append_only/);
  // (0*20 + 80*30) / 50 = 48 -> D.
  const r2 = (await record(admin, ids.s2));
  assert.deepEqual([r2.enrolments[0].grade.pct, r2.enrolments[0].grade.letter], [48, "D"]);
  assert.ok(r2.enrolments[0].results.find((x) => x.id === ids.a_s2)!.corrected);
  assert.equal(r2.corrections[0].reason, body.reason);
  assert.ok(await w.waitFor(() => w.calls.slice(t0).some((c) => c.url.includes("api.resend.com") && c.body.includes("Mark corrected"))), "the student is told");
});

test("GR.6 completion: 'completed' needs final grade 50+, attendance 75%+, internship complete and fees paid, or a recorded reason for each exception", async () => {
  // Chidi: grade and attendance met; internship (2 months on Web Development) not marked; no fees record.
  let c = await admin.json<{ completion: { checks: { rule: string; met: boolean }[]; allMet: boolean } }>("GET", `/api/app/admin/enrolments/${ids.e1}/completion`);
  assert.deepEqual(c.completion.checks.map((x) => [x.rule, x.met]), [["grade", true], ["attendance", true], ["internship", false], ["fees", false]]);
  const refused = await admin.send("PATCH", `/api/app/admin/enrolments/${ids.e1}`, { status: "completed" });
  assert.equal(refused.status, 409);
  assert.match((await refused.json<{ message: string }>()).message, /Internship marked complete.*Fees fully paid/);
  assert.equal((await ins.send("POST", `/api/app/admin/enrolments/${ids.e1}/internship`, { completed: true })).status, 403);
  await admin.json("POST", `/api/app/admin/enrolments/${ids.e1}/internship`, { completed: true, note: "Host company report received" });
  // A paid order for the programme, linked to the enrolment.
  const d = await db();
  await d.batch([
    d.prepare("INSERT INTO registrations (id, created_at, role, programme_slug, first_name, email) VALUES ('reg-gr1', ?1, 'learner', 'webdev', 'Chidi', 'gr-s1@example.com')").bind(days(-60)),
    d.prepare("INSERT INTO orders (id, reference, created_at, registration_id, programme_slug, plan, method, total_kobo, regular_kobo, status) VALUES ('ord-gr1', 'SMA-GR-1', ?1, 'reg-gr1', 'webdev', 'parts', 'paystack', 100000, 100000, 'part_paid')").bind(days(-60)),
    d.prepare("INSERT INTO instalments (id, order_id, seq, amount_kobo, due_date, reference, status) VALUES ('ins-gr1', 'ord-gr1', 1, 50000, '2026-10-01', 'SMA-GR-1-1', 'paid'), ('ins-gr2', 'ord-gr1', 2, 50000, '2026-11-01', 'SMA-GR-1-2', 'due')"),
    d.prepare("UPDATE enrolments SET order_id = 'ord-gr1' WHERE id = ?1").bind(ids.e1),
  ]);
  c = await admin.json("GET", `/api/app/admin/enrolments/${ids.e1}/completion`);
  assert.deepEqual(c.completion.checks.find((x) => x.rule === "fees"), { rule: "fees", label: "Fees fully paid", met: false, detail: "A part is still unpaid." });
  await d.batch([d.prepare("UPDATE instalments SET status = 'paid' WHERE order_id = 'ord-gr1'"), d.prepare("UPDATE orders SET status = 'paid' WHERE id = 'ord-gr1'")]);
  c = await admin.json("GET", `/api/app/admin/enrolments/${ids.e1}/completion`);
  assert.equal(c.completion.allMet, true);
  const t0 = w.calls.length;
  await admin.json("PATCH", `/api/app/admin/enrolments/${ids.e1}`, { status: "completed" });
  const e1 = (await one<{ status: string; completion_json: string }>("SELECT status, completion_json FROM enrolments WHERE id = ?1", ids.e1))!;
  assert.equal(e1.status, "completed");
  assert.deepEqual([JSON.parse(e1.completion_json).grade, JSON.parse(e1.completion_json).waived], [76, []]);
  assert.ok(await one("SELECT 1 FROM audit_log WHERE action = 'enrolment.complete' AND target_id = ?1", ids.e1));
  assert.ok(await w.waitFor(() => w.calls.slice(t0).some((x) => x.url.includes("api.resend.com") && x.body.includes("completed Web Development"))), "congratulations email");
  const pdf = await pdfText(await (await st.s1.send("GET", `/api/app/students/${ids.s1}/transcript?enrolment=${ids.e1}`)).arrayBuffer());
  assert.ok(pdf.text.includes("Completed (") && pdf.text.includes("Internship Completed ("), "the transcript shows completion and the internship");

  // Ngozi: rules unmet; an exception needs a real reason, and is recorded.
  assert.equal((await admin.send("PATCH", `/api/app/admin/enrolments/${ids.e2}`, { status: "completed", exceptionReason: "ok" })).status, 409);
  await admin.json("PATCH", `/api/app/admin/enrolments/${ids.e2}`, { status: "completed", exceptionReason: "Academic board decision 2026-12-05: completed under the transitional cohort policy." });
  const e2 = JSON.parse((await one<{ completion_json: string }>("SELECT completion_json FROM enrolments WHERE id = ?1", ids.e2))!.completion_json);
  assert.deepEqual(e2.waived, ["grade", "attendance", "internship", "fees"]);
  assert.match(e2.exceptionReason, /Academic board decision/);
  assert.ok(await one("SELECT 1 FROM audit_log WHERE action = 'enrolment.complete_with_exception' AND target_id = ?1", ids.e2));
  // Other status changes are unaffected.
  assert.equal((await admin.send("PATCH", `/api/app/admin/enrolments/${ids.e3}`, { status: "paused" })).status, 200);
  await reset();
});

test("GR.7 the rules and the PDF writer on their own", async () => {
  assert.deepEqual([95, 70, 69.9, 60, 55, 50, 49, 45, 44.9, 0].map((p) => letterFor(p, DEFAULT_SCALE)), ["A", "A", "B", "B", "C", "C", "D", "D", "F", "F"]);
  const g = finalGrade([{ category: "final_exam", state: "marked", pct: 80 }, { category: "monthly_exam", state: "missed", pct: null }, { category: "assignment", state: "awaiting_marking", pct: null }], DEFAULT_WEIGHTS, DEFAULT_SCALE);
  assert.deepEqual([g.pct, g.letter, g.provisional, g.awaitingMarking], [48, "D", true, 1]);
  const checks = completionChecks({ gradePct: 48, provisional: true, attendancePct: 90, internshipMonths: 0, internshipDone: false, fees: "paid" }, DEFAULT_COMPLETION);
  assert.deepEqual(checks.map((x) => [x.rule, x.met]), [["grade", false], ["attendance", true], ["internship", true], ["fees", true]]);
  // Long tables flow onto new pages; special characters survive or are replaced, never break the file.
  const p = new Pdf((n, t) => `page ${n} of ${t}`);
  p.heading("Résumé — “quotes” ₦ €");
  p.table([{ title: "N", width: 200 }, { title: "Value", width: 295, right: true }], Array.from({ length: 120 }, (_, i) => [`Row ${i + 1} (with \\ and ) characters`, `${i}%`]));
  const { pages, text } = await pdfText(p.bytes().buffer as ArrayBuffer);
  assert.ok(pages >= 3, `pages: ${pages}`);
  assert.ok(text.includes("Résumé — “quotes” ? €") && text.includes("Row 120 (with \\ and ) characters") && text.includes(`page ${pages} of ${pages}`));
});
