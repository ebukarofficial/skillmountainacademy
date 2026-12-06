// Prompt 13: grades and records.
//   Settings        GET|PUT /api/app/admin/settings/grading (grading scale and completion rules); GET /api/app/grading-scale
//   Records         GET /api/app/students/:id/record (grade summary, progress, results, attendance, completion check)
//   Transcript      GET /api/app/students/:id/transcript?enrolment= (PDF)
//   Grade book      GET /api/app/gradebook?programme=, GET /api/app/gradebook.csv?programme=
//   Corrections     POST /api/app/admin/grades/correct (administrators; reason required; audited; append-only log)
//   Completion      GET /api/app/admin/enrolments/:id/completion, POST /api/app/admin/enrolments/:id/internship; marking an
//                   enrolment "completed" (PATCH /api/app/admin/enrolments/:id) now requires the completion rules, or a
//                   recorded reason for each rule waived.
import { findProgramme } from "../../../../lib/config.ts";
import { ApiError, nowIso } from "../../http";
import { Pdf } from "../../pdf";
import { Repo } from "../../repo";
import { Checker } from "../../validate";
import { ALL, notFound, ok, parseJsonCol, route, type Ctx } from "../api";
import { assertStudentAccess } from "../access";
import {
  bandText, categoryOf, CATEGORY_LABEL, cleanCompletion, cleanScale, completionChecks, DEFAULT_COMPLETION, DEFAULT_SCALE, finalGrade, RULES_KEY_COMPLETION, SCALE_KEY,
  type Category, type CompletionRules, type Scale, type WorkState,
} from "../assessments";
import { getEnrolment, studentEnrolments, type Enrolment } from "../data/enrolments";
import { getSetting, putSetting } from "../data/engagement";
import { applyCorrection, attendanceFor, correctionsFor, gradebookEnrolments, modulesFor, ordersFor, saveCompletion, setInternship, workFor, workItem, type WorkRow } from "../data/records";
import { getUser } from "../data/users";
import { notify } from "../notify";
import { lagosDate, lagosText } from "../time";
import { loadWeights } from "./assessments";
import { phaseOf } from "./engagement";

const progName = (slug: string) => findProgramme(slug)?.name ?? slug;
const limit = (c: Ctx, key: string, n: number, sec: number) => new Repo(c.db).limitOrThrow(`${key}:${c.user.id}`, n, sec);
export const loadScale = async (db: D1Database): Promise<Scale> => cleanScale(await getSetting(db, SCALE_KEY)) ?? DEFAULT_SCALE;
export const loadCompletion = async (db: D1Database): Promise<CompletionRules> => cleanCompletion(await getSetting(db, RULES_KEY_COMPLETION)) ?? DEFAULT_COMPLETION;

// ---------- the state of each piece of work, and the final grade ----------
type Item = { row: WorkRow; category: Category; state: WorkState["state"]; pct: number | null; superseded: boolean };
function itemsOf(rows: WorkRow[], now = Date.now()): Item[] {
  const stateOf = (r: WorkRow): WorkState["state"] => r.graded_at && r.score !== null ? "marked" : r.submitted_at ? "awaiting_marking" : Date.parse(r.due_at) < now ? "missed" : "open";
  const items = rows.map((r) => ({ row: r, category: categoryOf(r.form, r.category), state: stateOf(r), pct: r.graded_at && r.score !== null && r.max_score ? (100 * r.score) / r.max_score : null, superseded: false }));
  // An original paper and its resits count once: the most recent marked one, else the most recent still in progress,
  // else (all closed unanswered) as missed.
  const chains = new Map<string, Item[]>();
  for (const i of items) if (i.row.form === "quiz") { const k = i.row.resit_of ?? i.row.id; chains.set(k, [...(chains.get(k) ?? []), i]); }
  for (const chain of chains.values()) {
    if (chain.length < 2) continue;
    const by = [...chain].sort((a, b) => b.row.created_at.localeCompare(a.row.created_at));
    const keep = by.find((x) => x.state === "marked") ?? by.find((x) => x.state === "awaiting_marking" || x.state === "open") ?? by[0];
    for (const x of chain) x.superseded = x !== keep;
  }
  return items;
}
const gradeOf = (items: Item[], weights: Record<Category, number>, scale: Scale) =>
  finalGrade(items.filter((i) => !i.superseded).map((i) => ({ category: i.category, state: i.state, pct: i.pct })), weights, scale);
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// "5 Dec 2026" (Lagos date), for the transcript.
export const dayText = (iso: string) => { const [y, m, d] = lagosDate(new Date(iso)).split("-").map(Number); return `${d} ${MON[m - 1]} ${y}`; };
const round1 = (n: number | null) => (n === null ? null : Math.round(n * 10) / 10);

async function feesOf(db: D1Database, e: Enrolment, email: string): Promise<"paid" | "unpaid" | "no_record"> {
  const orders = await ordersFor(db, e.order_id, email, e.programme_slug).catch(() => []);
  if (!orders.length) return "no_record";
  return orders.every((o) => o.status === "paid" && o.unpaid === 0) ? "paid" : "unpaid";
}
type Ext = Enrolment & { internship_completed_at?: string | null; internship_note?: string | null; completion_json?: string | null };

// One enrolment's full record: what the student, their instructor and the academic office see.
async function recordOf(db: D1Database, e: Ext, email: string, staff: boolean, work: WorkRow[], att: { attended: number; missed: number } | undefined, weights: Record<Category, number>, scale: Scale, rules: CompletionRules) {
  const items = itemsOf(work);
  const g = gradeOf(items, weights, scale);
  const attended = att?.attended ?? 0, missed = att?.missed ?? 0;
  const attendancePct = attended + missed ? Math.round((100 * attended) / (attended + missed)) : null;
  const modules = await modulesFor(db, e.programme_slug, e.student_id);
  const lessons = modules.reduce((n, m) => n + m.lessons, 0), done = modules.reduce((n, m) => n + m.done, 0);
  const phase = phaseOf(e);
  const internshipMonths = phase?.internshipMonths ?? findProgramme(e.programme_slug)?.internshipMonths ?? 0;
  const fees = await feesOf(db, e, email);
  const checks = completionChecks({ gradePct: g.pct, provisional: g.provisional, attendancePct, internshipMonths, internshipDone: !!e.internship_completed_at, fees }, rules);
  return {
    enrolmentId: e.id, programme: e.programme_slug, programmeName: progName(e.programme_slug), status: e.status, startedAt: e.started_at, completedAt: e.completed_at, phase: phase?.phase ?? null,
    grade: { pct: round1(g.pct), letter: g.letter, passed: g.passed, provisional: g.provisional, awaitingMarking: g.awaitingMarking, stillOpen: g.stillOpen, missed: g.missed, passMark: scale.passMark,
      categories: g.categories.map((x) => ({ ...x, averagePct: round1(x.averagePct) })), weightCovered: g.weightCovered },
    progress: { lessonsDone: done, lessonsTotal: lessons, lessonsPct: lessons ? Math.round((100 * done) / lessons) : null,
      modules: modules.map((m) => ({ title: m.title, lessons: m.lessons, done: m.done, complete: m.lessons > 0 && m.done >= m.lessons })), modulesComplete: modules.filter((m) => m.lessons > 0 && m.done >= m.lessons).length },
    attendance: { attended, missed, pct: attendancePct },
    internship: { months: internshipMonths, completedAt: e.internship_completed_at ?? null, note: staff ? e.internship_note ?? null : undefined },
    completion: { checks, allMet: checks.every((x) => x.met), recorded: e.completion_json ? JSON.parse(e.completion_json) : null },
    results: items.map((i) => ({ id: i.row.id, form: i.row.form, title: i.row.title, category: i.category, categoryLabel: CATEGORY_LABEL[i.category], date: i.row.due_at, dateText: lagosText(i.row.due_at),
      state: i.state, score: i.state === "marked" ? i.row.score : null, maxScore: i.row.max_score, pct: i.pct === null ? null : Math.round(i.pct), resit: !!i.row.resit_of, superseded: i.superseded, corrected: i.row.corrected > 0,
      feedback: i.state === "marked" ? i.row.feedback : null })),
  };
}

async function visibleEnrolments(c: Ctx, studentId: string): Promise<Ext[]> {
  await assertStudentAccess(c.db, c.user, studentId);
  let ens = (await studentEnrolments(c.db, studentId)).filter((e) => e.status !== "withdrawn") as Ext[];
  if (c.user.role === "instructor") ens = ens.filter((e) => e.instructor_id === c.user.id);
  return ens.slice(0, 8);
}
async function records(c: Ctx, studentId: string, only?: string | null) {
  const ens = (await visibleEnrolments(c, studentId)).filter((e) => !only || e.id === only);
  const u = await getUser(c.db, studentId);
  if (!u) throw notFound("That student");
  const [weights, scale, rules, work, att] = await Promise.all([loadWeights(c.db), loadScale(c.db), loadCompletion(c.db), workFor(c.db, ens.map((e) => e.id)), attendanceFor(c.db, ens.map((e) => e.id))]);
  const staff = c.user.role !== "student";
  const out = [];
  for (const e of ens) out.push(await recordOf(c.db, e, u.email, staff, work.filter((w) => w.enrolment_id === e.id), att.find((a) => a.enrolment_id === e.id), weights, scale, rules));
  return { u, out, scale, weights, rules };
}

// ======================= settings =======================
route("GET", "/api/app/admin/settings/grading", ["admin"], async (c) =>
  ok({ scale: await loadScale(c.db), completion: await loadCompletion(c.db), defaults: { scale: DEFAULT_SCALE, completion: DEFAULT_COMPLETION } }));
route("PUT", "/api/app/admin/settings/grading", ["admin"], async (c) => {
  await limit(c, "grading-settings", 30, 3600);
  const b = await c.body();
  const scale = b.scale === undefined ? await loadScale(c.db) : cleanScale(b.scale);
  const completion = b.completion === undefined ? await loadCompletion(c.db) : cleanCompletion(b.completion);
  if (!scale) throw new ApiError(400, "invalid", "Give each grade a letter and a lowest mark from 0 to 100, highest first, ending at 0, and a pass mark from 1 to 100.");
  if (!completion) throw new ApiError(400, "invalid", "Give the lowest final grade and attendance (0 to 100) and whether the internship and full payment are required.");
  const at = nowIso();
  if (b.scale !== undefined) { await putSetting(c.db, SCALE_KEY, scale, c.user.id, at); await c.audit("settings.grading_scale", "settings", SCALE_KEY, scale); }
  if (b.completion !== undefined) { await putSetting(c.db, RULES_KEY_COMPLETION, completion, c.user.id, at); await c.audit("settings.completion_rules", "settings", RULES_KEY_COMPLETION, completion); }
  return ok({ scale, completion });
});
route("GET", "/api/app/grading-scale", ALL, async (c) => {
  await limit(c, "records-read", 600, 600);
  const scale = await loadScale(c.db);
  return ok({ scale, text: bandText(scale), completion: await loadCompletion(c.db), weights: await loadWeights(c.db) });
});

// ======================= records =======================
route("GET", "/api/app/students/:id/record", ALL, async (c) => {
  await limit(c, "records-read", 600, 600);
  const { u, out, scale, weights, rules } = await records(c, c.params.id);
  const corrections = c.user.role === "student" ? [] : await correctionsFor(c.db, out.map((r) => r.enrolmentId));
  return ok({ student: { id: u.id, fullName: u.full_name, studentNo: u.student_no ?? null }, scale: { ...scale, text: bandText(scale) }, weights, completionRules: rules, enrolments: out,
    corrections: corrections.map((x) => ({ id: x.id, enrolmentId: x.enrolment_id, type: x.target_type, targetId: x.target_id, title: x.title, oldScore: x.old_score, newScore: x.new_score, maxScore: x.max_score,
      reason: x.reason, by: x.corrector_name ?? null, at: x.corrected_at })) });
});

// The transcript (PDF): programme, modules, assessment results, attendance, final grade.
route("GET", "/api/app/students/:id/transcript", ALL, async (c) => {
  await limit(c, "transcript", 30, 3600);
  const want = c.url.searchParams.get("enrolment");
  const { u, out, scale } = await records(c, c.params.id, want);
  const r = out[0];
  if (!r) throw notFound("That programme record");
  const issued = new Date();
  const pdf = new Pdf((n, total) => `Skill Mountain Academy · Academic transcript · ${u.full_name} · issued ${dayText(issued.toISOString())} · page ${n} of ${total}`);
  pdf.para("Skill Mountain Academy", 18, true, 2);
  pdf.para("Academic transcript", 13, true, 10);
  const facts: [string, string][] = [["Student", u.full_name], ["Registration number", u.student_no ?? "Not issued"], ["Programme", r.programmeName],
    ["Started", dayText(r.startedAt)], ["Status", r.status === "completed" ? `Completed${r.completedAt ? ` (${dayText(r.completedAt)})` : ""}` : r.status.charAt(0).toUpperCase() + r.status.slice(1)]];
  for (const [k, v] of facts) { pdf.ensure(14); pdf.y -= 13; pdf.text(`${k}:`, pdf.margin, pdf.y, 10, true); pdf.text(v, pdf.margin + 130, pdf.y, 10); }
  pdf.y -= 6;
  pdf.heading("Final grade");
  const g = r.grade;
  pdf.para(g.pct === null ? "No marked work yet." : `${g.pct}%  ·  Grade ${g.letter}  ·  ${g.passed ? "Pass" : "Not yet a pass"} (pass mark ${scale.passMark}%)${g.provisional ? "  ·  PROVISIONAL" : ""}`, 12, true, 4);
  if (g.provisional) pdf.para(`Provisional: ${[g.stillOpen ? `${g.stillOpen} still open` : "", g.awaitingMarking ? `${g.awaitingMarking} awaiting marking` : ""].filter(Boolean).join(", ")}. The grade can change until all work is marked.`, 9, false, 4);
  pdf.para(`Grading scale: ${bandText(scale)}. The final grade is the weighted total of the types below; work not submitted by its closing time counts as 0%.`, 9, false, 6);
  pdf.table([{ title: "Type", width: 180 }, { title: "Weight", width: 80, right: true }, { title: "Pieces counted", width: 110, right: true }, { title: "Average", width: 125, right: true }],
    g.categories.map((x) => [x.label, `${x.weight}%`, String(x.count), x.averagePct === null ? "-" : `${x.averagePct}%`]));
  pdf.heading("Attendance");
  pdf.para(r.attendance.pct === null ? "No classes recorded yet." : `${r.attendance.pct}%: ${r.attendance.attended} classes attended, ${r.attendance.missed} missed.`, 10, false, 4);
  pdf.heading("Modules");
  if (r.progress.modules.length) pdf.table([{ title: "Module", width: 320 }, { title: "Lessons completed", width: 110, right: true }, { title: "Status", width: 65 }],
    r.progress.modules.map((m) => [m.title, `${m.done} of ${m.lessons}`, m.complete ? "Complete" : "In progress"]));
  else pdf.para("No modules recorded for this programme.", 10, false, 4);
  pdf.heading("Assessment results");
  const shown = r.results.filter((x) => !x.superseded);
  if (shown.length) pdf.table([{ title: "Date", width: 95 }, { title: "Assessment", width: 200 }, { title: "Type", width: 85 }, { title: "Result", width: 115, right: true }],
    shown.map((x) => [dayText(x.date), `${x.title}${x.resit ? " (resit)" : ""}${x.corrected ? " *" : ""}`, x.categoryLabel,
      x.state === "marked" ? `${x.score}/${x.maxScore} (${x.pct}%)` : x.state === "missed" ? "Not submitted (0%)" : x.state === "awaiting_marking" ? "Awaiting marking" : "Open"]));
  else pdf.para("No assessments yet.", 10, false, 4);
  if (shown.some((x) => x.corrected)) pdf.para("* Mark corrected by the Academy after it was first given (recorded with the reason).", 8, false, 4);
  if (r.internship.months) { pdf.heading("Internship"); pdf.para(r.internship.completedAt ? `Completed (${dayText(r.internship.completedAt)}).` : "Not yet recorded as complete.", 10, false, 4); }
  pdf.y -= 10;
  pdf.para("This transcript reports the learner's recorded academic results at Skill Mountain Academy. It is not a guarantee of employment or of any outcome.", 8, false, 2);
  await c.audit("transcript.download", "enrolment", r.enrolmentId, { student: u.id });
  const name = `transcript-${(u.student_no ?? u.full_name).replace(/[^A-Za-z0-9]+/g, "-")}-${r.programme}.pdf`;
  return new Response(pdf.bytes(), { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="${name}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
});

// ======================= grade book =======================
async function gradebook(c: Ctx) {
  const programme = c.url.searchParams.get("programme");
  if (programme && !findProgramme(programme)) throw new ApiError(400, "invalid", "Choose a programme.");
  const ens = await gradebookEnrolments(c.db, { programme, instructorId: c.user.role === "instructor" ? c.user.id : null });
  const idsList = ens.map((e) => e.id);
  const [weights, scale, work, att] = await Promise.all([loadWeights(c.db), loadScale(c.db), workFor(c.db, idsList), attendanceFor(c.db, idsList)]);
  const rows = ens.map((e) => {
    const items = itemsOf(work.filter((w) => w.enrolment_id === e.id));
    const g = gradeOf(items, weights, scale);
    const a = att.find((x) => x.enrolment_id === e.id);
    const attended = a?.attended ?? 0, missed = a?.missed ?? 0;
    return { enrolmentId: e.id, studentId: e.student_id, studentName: e.full_name, studentNo: e.student_no, programme: e.programme_slug, programmeName: progName(e.programme_slug), status: e.status,
      instructorName: e.instructor_name, categories: Object.fromEntries(g.categories.map((x) => [x.category, round1(x.averagePct)])) as Record<Category, number | null>,
      finalPct: round1(g.pct), letter: g.letter, passed: g.passed, provisional: g.provisional, awaitingMarking: g.awaitingMarking, missed: g.missed,
      attendancePct: attended + missed ? Math.round((100 * attended) / (attended + missed)) : null, marked: items.filter((i) => i.state === "marked" && !i.superseded).length };
  });
  return { rows, weights, scale };
}
route("GET", "/api/app/gradebook", ["instructor", "admin"], async (c) => {
  await limit(c, "records-read", 600, 600);
  const g = await gradebook(c);
  return ok({ ...g, scaleText: bandText(g.scale) });
});
const csvCell = (v: unknown) => { const s = v === null || v === undefined ? "" : String(v); const t = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
route("GET", "/api/app/gradebook.csv", ["instructor", "admin"], async (c) => {
  await limit(c, "gradebook-csv", 60, 3600);
  const { rows } = await gradebook(c);
  const head = ["Student", "Registration No", "Programme", "Status", "Instructor", "Weekly tests %", "Assignments %", "Monthly exams %", "Final exam %", "Final grade %", "Letter", "Result", "Provisional", "Awaiting marking", "Missed", "Attendance %"];
  const lines = [head, ...rows.map((r) => [r.studentName, r.studentNo, r.programmeName, r.status, r.instructorName, r.categories.weekly_test, r.categories.assignment, r.categories.monthly_exam, r.categories.final_exam,
    r.finalPct, r.letter, r.passed === null ? "" : r.passed ? "Pass" : "Not yet a pass", r.provisional ? "yes" : "no", r.awaitingMarking, r.missed, r.attendancePct])].map((l) => l.map(csvCell).join(","));
  await c.audit("gradebook.export", "gradebook", c.url.searchParams.get("programme") ?? "all", { rows: rows.length });
  const name = `gradebook-${c.url.searchParams.get("programme") ?? "all"}-${new Date().toISOString().slice(0, 10)}.csv`;
  return new Response("﻿" + lines.join("\r\n") + "\r\n", { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
});

// ======================= corrections =======================
route("POST", "/api/app/admin/grades/correct", ["admin"], async (c) => {
  await limit(c, "grade-correct", 60, 3600);
  const b = await c.body();
  const ch = new Checker();
  const type = ch.oneOf(b.type, ["quiz", "assignment"] as const, "quiz or assignment");
  const id = ch.req(b.id, "The work", 64);
  const reason = ch.req(b.reason, "The reason for the correction", 1000);
  ch.done();
  const w = await workItem(c.db, type, id);
  if (!w) throw notFound("That work");
  if (!w.submitted) throw new ApiError(400, "not_submitted", "Only submitted work can be corrected. For work not taken, allow a resit instead.");
  const ch2 = new Checker();
  const score = ch2.int(b.score, 0, w.max_score, "The corrected score");
  ch2.done();
  if (w.score === score) throw new ApiError(400, "unchanged", "That is already the mark.");
  const at = nowIso();
  await applyCorrection(c.db, { id: crypto.randomUUID(), enrolment_id: w.enrolment_id, student_id: w.student_id, target_type: type, target_id: w.id, title: w.title, old_score: w.score, new_score: score,
    max_score: w.max_score, reason, corrected_by: c.user.id, corrected_at: at }, at);
  await c.audit("grade.correct", type, w.id, { student: w.student_id, from: w.score, to: score, max: w.max_score, reason });
  const st = await getUser(c.db, w.student_id);
  if (st) c.exec.waitUntil(notify(c.env, c.db, [{ id: st.id, email: st.email, name: st.full_name }], { kind: "quiz.graded", title: `Mark corrected: ${w.title}`,
    body: `Your mark for "${w.title}" was corrected from ${w.score ?? "none"} to ${score}/${w.max_score}. Reason: ${reason}`, link: "/app/" }).then(() => undefined));
  return ok({ score, previous: w.score });
});

// ======================= internship and completion =======================
async function adminEnrolment(c: Ctx) {
  const e = await getEnrolment(c.db, c.params.id) as Ext | null;
  if (!e) throw notFound("That enrolment");
  return e;
}
export async function completionFor(c: Ctx, e: Ext) {
  const u = await getUser(c.db, e.student_id);
  const [weights, scale, rules, work, att] = await Promise.all([loadWeights(c.db), loadScale(c.db), loadCompletion(c.db), workFor(c.db, [e.id]), attendanceFor(c.db, [e.id])]);
  return recordOf(c.db, e, u?.email ?? "", true, work, att[0], weights, scale, rules);
}
route("GET", "/api/app/admin/enrolments/:id/completion", ["admin"], async (c) => {
  await limit(c, "records-read", 600, 600);
  const r = await completionFor(c, await adminEnrolment(c));
  return ok({ completion: r.completion, grade: r.grade, attendance: r.attendance, internship: r.internship });
});
route("POST", "/api/app/admin/enrolments/:id/internship", ["admin"], async (c) => {
  await limit(c, "internship", 60, 3600);
  const e = await adminEnrolment(c);
  const b = await c.body();
  if (typeof b.completed !== "boolean") throw new ApiError(400, "invalid", "Say whether the internship is complete.");
  const ch = new Checker();
  const note = ch.opt(b.note, 1000);
  if (!b.completed) ch.req(b.note, "A reason for clearing the internship", 1000);
  ch.done();
  await setInternship(c.db, e.id, b.completed, c.user.id, note, nowIso());
  await c.audit(b.completed ? "internship.complete" : "internship.clear", "enrolment", e.id, { note });
  return ok({});
});

// Called by PATCH /api/app/admin/enrolments/:id before an enrolment becomes "completed": every completion rule must be
// met, or each unmet rule waived with a reason (recorded with the completion and in the audit log).
export async function requireCompletion(c: Ctx, e: Ext, waiver: unknown) {
  const r = await completionFor(c, e);
  const unmet = r.completion.checks.filter((x) => !x.met);
  const reason = typeof waiver === "string" ? waiver.trim().slice(0, 1000) : "";
  if (unmet.length && reason.length < 10)
    throw new ApiError(409, "completion_rules", `The completion rules are not all met: ${unmet.map((x) => `${x.label} (${x.detail.replace(/\.$/, "")})`).join("; ")}. To mark it completed anyway, give the reason for the exception.`);
  const snapshot = { at: nowIso(), by: c.user.id, grade: r.grade.pct, letter: r.grade.letter, passed: r.grade.passed, attendancePct: r.attendance.pct, checks: r.completion.checks,
    waived: unmet.map((x) => x.rule), exceptionReason: unmet.length ? reason : null };
  return async () => {
    await saveCompletion(c.db, e.id, JSON.stringify(snapshot));
    await c.audit(unmet.length ? "enrolment.complete_with_exception" : "enrolment.complete", "enrolment", e.id, snapshot);
  };
}
export const completionView = (json: string | null | undefined) => parseJsonCol(json ?? null, null);
