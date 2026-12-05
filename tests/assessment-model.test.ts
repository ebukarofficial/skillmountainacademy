// Prompt 12: the assessment model, through the real Worker and D1 (Miniflare) with email mocked. Behaviour only:
// question bank, work created once and issued to a whole group, random papers, opening and closing times, time limits,
// one attempt and audited resits, automatic and per-question marking, weights and the weighted grade, exam calendars.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";
import { startWorker } from "./worker-harness.ts";
import { eligible, setup, signIn, type Session } from "./lms-helpers.ts";
import { draw, weightedGrade, autoMark, DEFAULT_WEIGHTS, type BankRow } from "../src/server/lms/assessments.ts";

type W = Awaited<ReturnType<typeof startWorker>>;
let w: W;
let admin: Session, ins: Session, insB: Session, finance: Session;
const st: Record<string, Session> = {};
const ids: Record<string, string> = {};
const days = (n: number) => new Date(Date.now() + n * 86400_000).toISOString();
const sql = async <T = Record<string, unknown>>(q: string, ...a: unknown[]) => (await (await w.db()).prepare(q).bind(...a).all<T>()).results;
const one = async <T = Record<string, unknown>>(q: string, ...a: unknown[]) => (await sql<T>(q, ...a))[0];
const reset = async () => { await (await w.db()).prepare("DELETE FROM rate_limits").run(); };
const mails = (from: number) => w.calls.slice(from).filter((c) => c.url.includes("api.resend.com")).flatMap((c) => { const j = JSON.parse(c.body); return Array.isArray(j) ? j : [j]; }) as { to: string | string[]; subject: string }[];
type Quiz = { id: string; status: string; questions: { type: string; prompt: string; options?: string[]; answer?: unknown }[]; questionCount: number; maxScore: number; score: number | null; setId?: string;
  marks: { n: number; points: number | null; feedback?: string | null }[] | null; deadlineAt: string | null; categoryLabel?: string; resitOf: string | null; feedback: string | null };
const myQuizzes = async (s: Session) => (await s.json<{ quizzes: Quiz[] }>("GET", "/api/app/student/quizzes")).quizzes;
const paperOf = async (s: Session, setId: string) => (await myQuizzes(s)).find((q) => q.setId === setId)!;
// The correct answers, read from the database (never from what the student is sent).
const answersFor = async (quizId: string) => (JSON.parse((await one<{ questions: string }>("SELECT questions FROM quizzes WHERE id = ?1", quizId))!.questions) as { type: string; answer?: unknown; accepted?: string[] }[])
  .map((q) => (q.type === "short" ? q.accepted![0] : q.type === "text" ? "My written answer" : q.answer));

before(async () => {
  w = await startWorker();
  const s = await setup(w);
  admin = s.admin;
  ids.ins = await s.make("instructor", "am-ins@example.com", "Ada Instructor");
  ids.insB = await s.make("instructor", "am-insb@example.com", "Bola Instructor");
  for (const n of [1, 2, 3, 4, 5, 6]) ids[`s${n}`] = await s.make("student", `am-s${n}@example.com`, `Student ${n}`);
  await eligible(admin, ids.ins, "webdev");
  await eligible(admin, ids.insB, "webdev", "graphics");
  const enrol = async (stu: string, programme: string, instructorId: string) => (await admin.json<{ enrolment: { id: string } }>("POST", "/api/app/admin/enrolments", { studentId: ids[stu], programme, instructorId })).enrolment.id;
  ids.e1 = await enrol("s1", "webdev", ids.ins);
  ids.e2 = await enrol("s2", "webdev", ids.ins);
  ids.e3 = await enrol("s3", "webdev", ids.insB);
  ids.e4 = await enrol("s4", "graphics", ids.insB);
  ids.e5 = await enrol("s5", "webdev", ids.ins);
  await admin.json("PATCH", `/api/app/admin/enrolments/${ids.e5}`, { status: "paused" });
  ins = await signIn(w, "am-ins@example.com");
  insB = await signIn(w, "am-insb@example.com");
  for (const n of [1, 2, 3, 4, 5, 6]) st[`s${n}`] = await signIn(w, `am-s${n}@example.com`);
  // An administrator in the Finance group: no academic area.
  await (await w.db()).prepare("INSERT INTO users (id, email, role, full_name, status, created_at, admin_role) VALUES ('fin-1', 'am-fin@example.com', 'admin', 'Finance Admin', 'active', ?1, 'finance')").bind(new Date().toISOString()).run();
  finance = await signIn(w, "am-fin@example.com");
});
after(async () => { await w.dispose(); });

const bankIds: string[] = [];
test("AM.1 question bank: per programme, three types with tags and difficulty; only staff who teach the programme; edits and archive", async () => {
  for (let i = 1; i <= 6; i++) {
    const r = await ins.json<{ question: { id: string } }>("POST", "/api/app/question-bank", { programme: "webdev", type: "mcq", prompt: `HTML question ${i}?`, options: [`right ${i}`, `wrong ${i}`, `other ${i}`], answer: 0, points: 2, tags: ["HTML", "week 1"], difficulty: i <= 3 ? "easy" : "hard" });
    bankIds.push(r.question.id);
  }
  await ins.json("POST", "/api/app/question-bank", { programme: "webdev", type: "tf", prompt: "CSS styles pages.", answer: true, tags: ["css"], difficulty: "easy" });
  await ins.json("POST", "/api/app/question-bank", { programme: "webdev", type: "short", prompt: "The tag for a paragraph?", accepted: ["p", "<p>"], tags: ["html"], difficulty: "medium" });
  // Validation, and only programmes the instructor teaches.
  assert.equal((await ins.send("POST", "/api/app/question-bank", { programme: "graphics", type: "tf", prompt: "x", answer: true })).status, 400);
  assert.equal((await ins.send("POST", "/api/app/question-bank", { programme: "webdev", type: "mcq", prompt: "x", options: ["a"], answer: 3 })).status, 400);
  assert.equal((await ins.send("POST", "/api/app/question-bank", { programme: "webdev", type: "tf", prompt: "x" })).status, 400);
  assert.equal((await st.s1.send("GET", "/api/app/question-bank?programme=webdev")).status, 403, "students never see the bank");
  const all = await ins.json<{ questions: { id: string; tags: string[]; difficulty: string }[]; tags: string[]; counts: Record<string, number> }>("GET", "/api/app/question-bank?programme=webdev");
  assert.equal(all.counts.total, 8);
  assert.deepEqual(all.tags, ["css", "html", "week 1"]);
  assert.equal((await ins.json<{ questions: unknown[] }>("GET", "/api/app/question-bank?programme=webdev&tag=html&difficulty=hard")).questions.length, 3);
  // Another instructor on the programme sees it but cannot change someone else's question; an administrator can.
  assert.equal((await insB.send("PATCH", `/api/app/question-bank/${bankIds[0]}`, { prompt: "Changed", options: ["a", "b"], answer: 1 })).status, 403);
  await admin.json("PATCH", `/api/app/question-bank/${bankIds[5]}`, { prompt: "HTML question 6 (edited)?", options: ["right 6", "wrong 6"], answer: 0, points: 2, tags: ["html"], difficulty: "hard" });
  // Archive hides it from new papers.
  const extra = await ins.json<{ question: { id: string } }>("POST", "/api/app/question-bank", { programme: "webdev", type: "tf", prompt: "Archive me", answer: false, tags: ["html"], difficulty: "hard" });
  await ins.json("POST", `/api/app/question-bank/${extra.question.id}/archive`, {});
  assert.ok(!(await ins.json<{ questions: { id: string }[] }>("GET", "/api/app/question-bank?programme=webdev")).questions.some((q) => q.id === extra.question.id));
  const audit = await sql<{ action: string }>("SELECT action FROM audit_log WHERE action LIKE 'bank.%'");
  assert.ok(audit.some((a) => a.action === "bank.create") && audit.some((a) => a.action === "bank.archive"));
});

let weekly = "";
test("AM.2 a weekly test created once is issued to every active student of that instructor, each with their own random paper; automatic marking; one attempt", async () => {
  const t0 = w.calls.length;
  // The bank cannot supply 10 'html' questions: refused before anything is issued.
  assert.equal((await ins.send("POST", "/api/app/assessment-sets", { programme: "webdev", category: "weekly_test", title: "Too many", closesAt: days(3), draw: [{ count: 10, tag: "html", points: 1 }] })).status, 400);
  const r = await ins.json<{ set: { id: string; maxScore: number }; issued: number }>("POST", "/api/app/assessment-sets", { programme: "webdev", category: "weekly_test", title: "Week 1 test",
    closesAt: days(3), durationMin: 20, questions: [{ type: "tf", prompt: "HTML is a markup language.", answer: true, points: 1 }], draw: [{ count: 3, tag: "html", difficulty: null, points: 2 }] });
  weekly = r.set.id;
  assert.equal(r.issued, 2, "Ada's two active webdev students (not the paused one, not Bola's)");
  assert.equal(r.set.maxScore, 7);
  const papers = await sql<{ student_id: string; questions: string; max_score: number; category: string }>("SELECT student_id, questions, max_score, category FROM quizzes WHERE set_id = ?1", weekly);
  assert.deepEqual(papers.map((p) => p.student_id).sort(), [ids.s1, ids.s2].sort());
  for (const p of papers) {
    const qs = JSON.parse(p.questions) as { prompt: string; bankId?: string }[];
    assert.equal(qs.length, 4);
    assert.equal(p.max_score, 7);
    assert.equal(p.category, "weekly_test");
    const drawn = qs.filter((q) => q.bankId);
    assert.equal(new Set(drawn.map((q) => q.bankId)).size, 3, "no question twice in one paper");
    assert.ok(drawn.every((q) => !q.prompt.includes("Archive me")), "archived questions are not drawn");
  }
  assert.ok(await w.waitFor(() => mails(t0).filter((m) => /New weekly test: Week 1 test/.test(m.subject)).length >= 2), "students emailed");
  assert.equal((await myQuizzes(st.s3)).filter((q) => q.setId === weekly).length, 0, "another instructor's student did not get it");

  // Sealed until started; the answers never reach the student.
  let p = await paperOf(st.s1, weekly);
  assert.deepEqual([p.status, p.questions.length, p.questionCount], ["open", 0, 4]);
  await st.s1.json("POST", `/api/app/student/quizzes/${p.id}/start`);
  p = await paperOf(st.s1, weekly);
  assert.equal(p.questions.length, 4);
  assert.ok(p.questions.every((q) => q.answer === undefined), "no answers before marking");
  assert.ok(p.deadlineAt && Math.abs(Date.parse(p.deadlineAt) - Date.now() - 20 * 60_000) < 60_000, "20-minute time limit from the server");
  const correct = await answersFor(p.id);
  const sub = await st.s1.json<{ quiz: Quiz }>("POST", `/api/app/student/quizzes/${p.id}/submit`, { answers: correct });
  assert.deepEqual([sub.quiz.status, sub.quiz.score], ["graded", 7], "objective papers are marked at once");
  assert.ok(sub.quiz.marks!.every((m) => m.points !== null));
  // One attempt.
  assert.equal((await st.s1.send("POST", `/api/app/student/quizzes/${p.id}/submit`, { answers: correct })).status, 400);
  // Not the student's paper: invisible.
  assert.equal((await st.s2.send("POST", `/api/app/student/quizzes/${p.id}/start`)).status, 404);
});

let exam = "";
test("AM.3 an administrator sets a monthly exam for the whole programme; it opens and closes at set times, needs a time limit, mixes objective and written answers", async () => {
  // Exams need a time limit; Finance administrators cannot set work.
  assert.equal((await admin.send("POST", "/api/app/assessment-sets", { programme: "webdev", category: "monthly_exam", title: "No limit", closesAt: days(5), questions: [{ type: "tf", prompt: "x", answer: true }] })).status, 400);
  assert.equal((await finance.send("POST", "/api/app/assessment-sets", { programme: "webdev", category: "monthly_exam", title: "x", closesAt: days(5), durationMin: 30, questions: [{ type: "tf", prompt: "x", answer: true }] })).status, 403);
  assert.equal((await st.s1.send("POST", "/api/app/assessment-sets", { programme: "webdev", category: "monthly_exam", title: "x", closesAt: days(5), durationMin: 30 })).status, 403);
  const r = await admin.json<{ set: { id: string }; issued: number }>("POST", "/api/app/assessment-sets", { programme: "webdev", category: "monthly_exam", title: "December exam",
    opensAt: days(1), closesAt: days(2), durationMin: 60, questions: [
      { type: "mcq", prompt: "Which tag is a link?", options: ["<a>", "<p>", "<b>"], answer: 0, points: 2 },
      { type: "short", prompt: "Capital of France?", accepted: ["Paris"], points: 2 },
      { type: "text", prompt: "Explain semantic HTML.", points: 6 }] });
  exam = r.set.id;
  assert.equal(r.issued, 3, "every active webdev student, whichever instructor (not the paused one)");
  // Not open yet: listed with its time, no questions, cannot start.
  let p = await paperOf(st.s2, exam);
  assert.deepEqual([p.status, p.questions.length], ["scheduled", 0]);
  assert.equal((await st.s2.send("POST", `/api/app/student/quizzes/${p.id}/start`)).status, 400);
  const cal = await st.s2.json<{ upcoming: { title: string; exam: boolean; status: string; durationMin: number }[] }>("GET", "/api/app/student/exams");
  assert.ok(cal.upcoming.some((x) => x.title === "December exam" && x.exam && x.status === "scheduled" && x.durationMin === 60), "on the exam calendar");
  // It opens (moved forward in time for the test).
  await (await w.db()).prepare("UPDATE quizzes SET opens_at = ?2 WHERE set_id = ?1").bind(exam, days(-0.01)).run();
  p = await paperOf(st.s2, exam);
  await st.s2.json("POST", `/api/app/student/quizzes/${p.id}/start`);
  const sub = await st.s2.json<{ quiz: Quiz }>("POST", `/api/app/student/quizzes/${p.id}/submit`, { answers: [0, "  paris. ", "Semantic HTML gives meaning to structure."] });
  assert.deepEqual([sub.quiz.status, sub.quiz.score], ["submitted", null], "a written answer waits for the instructor");
  const auto = (await one<{ marks_json: string }>("SELECT t.marks_json FROM quiz_attempts t WHERE t.quiz_id = ?1", p.id))!;
  assert.deepEqual((JSON.parse(auto.marks_json) as { points: number | null }[]).map((m) => m.points), [2, 2, null], "objective parts marked automatically (short answer matched loosely)");

  // Per-question marking with feedback, by the student's own instructor only.
  assert.equal((await insB.send("POST", `/api/app/quizzes/${p.id}/mark`, { marks: [{ n: 2, points: 4 }] })).status, 404, "not Bola's student");
  assert.equal((await ins.send("POST", `/api/app/quizzes/${p.id}/mark`, { marks: [] })).status, 400, "every question needs a mark");
  assert.equal((await ins.send("POST", `/api/app/quizzes/${p.id}/mark`, { marks: [{ n: 2, points: 9 }] })).status, 400, "not above the question's points");
  const m = await ins.json<{ score: number }>("POST", `/api/app/quizzes/${p.id}/mark`, { marks: [{ n: 2, points: 4, feedback: "Good start; give an example." }], feedback: "Solid work." });
  assert.equal(m.score, 8);
  const seen = await paperOf(st.s2, exam);
  assert.deepEqual([seen.status, seen.score, seen.feedback, seen.marks![2].feedback], ["graded", 8, "Solid work.", "Good start; give an example."]);

  // The time limit: an attempt started over an hour ago counts no answers.
  const p1 = await paperOf(st.s1, exam);
  await st.s1.json("POST", `/api/app/student/quizzes/${p1.id}/start`);
  await (await w.db()).prepare("UPDATE quiz_attempts SET started_at = ?2 WHERE quiz_id = ?1").bind(p1.id, days(-0.1)).run();
  const late = await st.s1.json<{ late: boolean }>("POST", `/api/app/student/quizzes/${p1.id}/submit`, { answers: [0, "Paris", "x"] });
  assert.equal(late.late, true);
  // Closed: a student who never started cannot start after closing.
  const p3 = await paperOf(st.s3, exam);
  await (await w.db()).prepare("UPDATE quizzes SET due_at = ?2 WHERE id = ?1").bind(p3.id, days(-0.001)).run();
  assert.equal((await st.s3.send("POST", `/api/app/student/quizzes/${p3.id}/start`)).status, 400);
  assert.equal((await paperOf(st.s3, exam)).status, "missed");
});

test("AM.4 a resit needs an administrator and a reason; it is audited; the original attempt is kept; its mark then counts", async () => {
  const p3 = await paperOf(st.s3, exam);
  assert.equal((await insB.send("POST", `/api/app/admin/quizzes/${p3.id}/resit`, { reason: "x", closesAt: days(3) })).status, 403, "instructors cannot allow resits");
  assert.equal((await finance.send("POST", `/api/app/admin/quizzes/${p3.id}/resit`, { reason: "x", closesAt: days(3) })).status, 403, "nor administrators without the academic area");
  assert.equal((await admin.send("POST", `/api/app/admin/quizzes/${p3.id}/resit`, { closesAt: days(3) })).status, 400, "a reason is required");
  const r = await admin.json<{ resitId: string }>("POST", `/api/app/admin/quizzes/${p3.id}/resit`, { reason: "Medical certificate received", closesAt: days(3) });
  assert.equal((await admin.send("POST", `/api/app/admin/quizzes/${p3.id}/resit`, { reason: "again", closesAt: days(3) })).status, 409, "not while the resit is open");
  const audit = (await one<{ detail: string; target_id: string }>("SELECT detail, target_id FROM audit_log WHERE action = 'quiz.resit'"))!;
  assert.equal(audit.target_id, p3.id);
  assert.match(audit.detail, /Medical certificate received/);
  const mine = await myQuizzes(st.s3);
  const resit = mine.find((q) => q.id === r.resitId)!;
  assert.deepEqual([resit.resitOf, resit.status], [p3.id, "open"]);
  assert.ok(mine.some((q) => q.id === p3.id && q.status === "missed"), "the original stays on record");
  await st.s3.json("POST", `/api/app/student/quizzes/${resit.id}/start`);
  await st.s3.json("POST", `/api/app/student/quizzes/${resit.id}/submit`, { answers: [0, "Paris", "An answer."] });
  await insB.json("POST", `/api/app/quizzes/${resit.id}/mark`, { marks: [{ n: 2, points: 6 }] });
  const sum = await st.s3.json<{ enrolments: { gradeSoFarPct: number; categories: { category: string; count: number; averagePct: number | null }[] }[] }>("GET", `/api/app/students/${ids.s3}/assessment-summary`);
  const me = sum.enrolments[0].categories.find((c) => c.category === "monthly_exam")!;
  assert.deepEqual([me.count, me.averagePct], [1, 100], "the marked resit counts once");
});

test("AM.5 weights: Owner default 20/30/20/30; only academic administrators change them (audited); the weighted grade follows", async () => {
  const w0 = await admin.json<{ weights: Record<string, number> }>("GET", "/api/app/admin/settings/assessment-weights");
  assert.deepEqual(w0.weights, { weekly_test: 20, assignment: 30, monthly_exam: 20, final_exam: 30 });
  // An assignment for the group, handed in and marked.
  const a = await ins.json<{ set: { id: string } }>("POST", "/api/app/assessment-sets", { programme: "webdev", category: "assignment", form: "assignment", title: "Build a page", instructions: "Make a page.", closesAt: days(4), maxScore: 50 });
  const asg = (await st.s1.json<{ assignments: { id: string; setId?: string; categoryLabel?: string }[] }>("GET", "/api/app/student/assignments?scope=all")).assignments.find((x) => x.setId === a.set.id)!;
  assert.equal(asg.categoryLabel, "Assignment");
  await st.s1.json("POST", `/api/app/student/assignments/${asg.id}/submission`, { text: "My page" });
  await ins.json("POST", `/api/app/instructor/assignments/${asg.id}/grade`, { score: 40, feedback: "Good" });
  // Student 1: weekly test 100%, assignment 80%, monthly exam 0% (late, no answers counted).
  const p1 = await paperOf(st.s1, exam);
  await ins.json("POST", `/api/app/quizzes/${p1.id}/mark`, { marks: [{ n: 2, points: 0 }] });
  let g = await st.s1.json<{ enrolments: { gradeSoFarPct: number; weightCovered: number }[] }>("GET", `/api/app/students/${ids.s1}/assessment-summary`);
  assert.deepEqual([g.enrolments[0].gradeSoFarPct, g.enrolments[0].weightCovered], [Math.round(((20 * 100 + 30 * 80 + 20 * 0) / 70) * 10) / 10, 70]);
  assert.equal((await st.s2.send("GET", `/api/app/students/${ids.s1}/assessment-summary`)).status, 403, "not another student's grade");
  assert.equal((await ins.send("PUT", "/api/app/admin/settings/assessment-weights", { weekly_test: 25, assignment: 25, monthly_exam: 25, final_exam: 25 })).status, 403);
  assert.equal((await finance.send("PUT", "/api/app/admin/settings/assessment-weights", { weekly_test: 25, assignment: 25, monthly_exam: 25, final_exam: 25 })).status, 403);
  assert.equal((await admin.send("PUT", "/api/app/admin/settings/assessment-weights", { weekly_test: 20, assignment: 30, monthly_exam: 20, final_exam: 20 })).status, 400, "must total 100");
  await admin.json("PUT", "/api/app/admin/settings/assessment-weights", { weekly_test: 40, assignment: 40, monthly_exam: 10, final_exam: 10 });
  g = await st.s1.json("GET", `/api/app/students/${ids.s1}/assessment-summary`);
  assert.equal(g.enrolments[0].gradeSoFarPct, Math.round(((40 * 100 + 40 * 80 + 10 * 0) / 90) * 10) / 10);
  assert.ok(await one("SELECT 1 FROM audit_log WHERE action = 'settings.assessment_weights'"));
  await admin.json("PUT", "/api/app/admin/settings/assessment-weights", DEFAULT_WEIGHTS);
});

test("AM.6 exam calendars and dashboards: students see upcoming and past with results; instructors see each group's progress; late joiners can be issued work", async () => {
  const s2 = await st.s2.json<{ upcoming: { title: string }[]; past: { title: string; pct: number | null }[] }>("GET", "/api/app/student/exams");
  assert.ok(s2.past.some((x) => x.title === "December exam" && x.pct === 80), "past exam with result");
  assert.ok(s2.upcoming.some((x) => x.title === "Week 1 test"), "the open weekly test");
  assert.equal((await st.s4.json<{ upcoming: unknown[]; past: unknown[] }>("GET", "/api/app/student/exams")).upcoming.length, 0, "another programme sees nothing");
  const iv = await ins.json<{ upcoming: { title: string; students: number; submitted: number }[]; past: { title: string }[] }>("GET", "/api/app/instructor/exams");
  const wk = iv.upcoming.find((x) => x.title === "Week 1 test")!;
  assert.deepEqual([wk.students, wk.submitted], [2, 1]);
  const dec = iv.upcoming.find((x) => x.title === "December exam")!;
  assert.equal(dec.students, 2, "Ada sees her own two students on the administrator's exam");
  // A student who joins later gets the open work on request, once.
  await admin.json("POST", "/api/app/admin/enrolments", { studentId: ids.s6, programme: "webdev", instructorId: ids.ins });
  const before = await ins.json<{ notIssued: { studentName: string }[] }>("GET", `/api/app/assessment-sets/${weekly}`);
  assert.deepEqual(before.notIssued.map((x) => x.studentName), ["Student 6"]);
  assert.equal((await insB.send("POST", `/api/app/assessment-sets/${weekly}/issue`)).status, 404, "not Bola's set");
  assert.equal((await ins.json<{ issued: number }>("POST", `/api/app/assessment-sets/${weekly}/issue`)).issued, 1);
  assert.equal((await ins.json<{ issued: number }>("POST", `/api/app/assessment-sets/${weekly}/issue`)).issued, 0);
  const list = await ins.json<{ sets: { id: string; stats: { students: number } }[] }>("GET", "/api/app/assessment-sets");
  assert.equal(list.sets.find((x) => x.id === weekly)!.stats.students, 3);
  assert.ok(await one("SELECT 1 FROM audit_log WHERE action = 'assessment_set.create'") && await one("SELECT 1 FROM audit_log WHERE action = 'assessment_set.issue'"));
  await reset();
});

test("AM.7 the rules on their own: random draws satisfy overlapping selections; marking; the grade ignores types with no marked work", () => {
  const at = "2026-12-05T00:00:00Z";
  const bank: BankRow[] = Array.from({ length: 6 }, (_, i) => ({ id: `b${i}`, programme_slug: "webdev", type: "tf", prompt: `Q${i}`, options_json: null, answer_json: "true", points: 1,
    tags_json: JSON.stringify(i < 2 ? ["x"] : []), difficulty: "easy", created_by: "u", created_at: at, updated_by: "u", updated_at: at, archived_at: null }));
  // "4 of anything" must not use up the only 2 tagged "x" that the second rule needs.
  for (let k = 0; k < 50; k++) {
    const qs = draw(bank, [{ count: 4, points: 1 }, { count: 2, points: 1, tag: "x" }], new Set())!;
    assert.equal(qs.length, 6);
    assert.equal(new Set(qs.map((q) => ("bankId" in q ? q.bankId : ""))).size, 6);
  }
  assert.equal(draw(bank, [{ count: 7, points: 1 }], new Set()), null);
  assert.deepEqual(autoMark([{ type: "short", prompt: "p", accepted: ["HTML5"], points: 3 }, { type: "tf", prompt: "t", answer: false, points: 1 }], ["  html5 ", true]).marks.map((m) => m.points), [3, 0]);
  const g = weightedGrade([{ category: "weekly_test", pct: 50 }, { category: "weekly_test", pct: 100 }, { category: "final_exam", pct: 60 }], DEFAULT_WEIGHTS);
  assert.equal(g.gradeSoFarPct, Math.round(((20 * 75 + 30 * 60) / 50) * 10) / 10);
  assert.equal(weightedGrade([], DEFAULT_WEIGHTS).gradeSoFarPct, null);
});

test("AM.8 the marking form renders a mark box and feedback per question, with the correct answers for the marker", async () => {
  const r = await build({
    stdin: { contents: `import { renderToStaticMarkup } from "react-dom/server"; import { createElement } from "react"; import { QuizMarker } from "./app/app/assessments-ui";
      export const html = renderToStaticMarkup(createElement(QuizMarker, { onDone: () => {}, quiz: { id: "q1", title: "T", studentName: "S", maxScore: 9,
        questions: [{ type: "mcq", prompt: "Pick", options: ["A", "B"], answer: 1, points: 2 }, { type: "tf", prompt: "True?", answer: true, points: 1 }, { type: "text", prompt: "Explain", points: 6 }],
        answers: [1, false, "Because"], marks: [{ n: 0, points: 2, max: 2, auto: true }, { n: 1, points: 0, max: 1, auto: true }, { n: 2, points: null, max: 6, auto: false }] } }));`, resolveDir: process.cwd(), loader: "tsx" },
    bundle: true, format: "esm", platform: "node", write: false, logLevel: "silent", jsx: "automatic", external: ["react", "react-dom"], alias: { "@": process.cwd() },
    loader: { ".webp": "empty", ".png": "empty", ".jpg": "empty", ".svg": "empty", ".css": "empty" },
    // next/* are CommonJS in node_modules: load them as Next ships them and take their default export.
    plugins: [{ name: "next-cjs", setup(b) {
      b.onResolve({ filter: /^next\/(link|image)$/ }, (a) => ({ path: a.path, namespace: "next-cjs" }));
      b.onLoad({ filter: /.*/, namespace: "next-cjs" }, (a) => ({ contents: `import m from "${a.path}.js"; export default m.default ?? m;`, loader: "js", resolveDir: process.cwd() }));
      b.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: "nav", namespace: "next-nav" }));
      b.onLoad({ filter: /.*/, namespace: "next-nav" }, () => ({ contents: `export const usePathname = () => "/"; export const useSearchParams = () => new URLSearchParams(); export const useRouter = () => ({ push() {}, replace() {} });`, loader: "js" }));
      b.onResolve({ filter: /^next(\/.*)?\.js$/ }, (a) => ({ path: a.path, external: true }));
    } }],
  });
  const dir = join("node_modules", ".cache", "assessment-model"); mkdirSync(dir, { recursive: true });
  const file = join(process.cwd(), dir, `m-${Date.now()}.mjs`);
  writeFileSync(file, r.outputFiles[0].text);
  const html = ((await import(file)) as { html: string }).html;
  assert.equal((html.match(/aria-label="Mark for question \d"/g) ?? []).length, 3);
  assert.equal((html.match(/aria-label="Feedback on question \d"/g) ?? []).length, 3);
  assert.match(html, /Correct: B/);
  assert.match(html, /Correct: True/);
  assert.match(html, /Because/);
  assert.match(html, /marked automatically/);
  assert.match(html, /Total: 2 \/ 9/);
});
