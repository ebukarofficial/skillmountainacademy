// Prompt 12: the assessment model.
//   Question bank      GET|POST /api/app/question-bank, PATCH /api/app/question-bank/:id, POST /api/app/question-bank/:id/archive
//   Cohort work        GET|POST /api/app/assessment-sets, GET /api/app/assessment-sets/:id, POST /api/app/assessment-sets/:id/issue
//   Marking            POST /api/app/quizzes/:id/mark (per question, with feedback)
//   Resits             POST /api/app/admin/quizzes/:id/resit (administrators only, audited)
//   Weights            GET|PUT /api/app/admin/settings/assessment-weights; GET /api/app/assessment-weights
//   Calendars          GET /api/app/student/exams, GET /api/app/instructor/exams
//   Grades             GET /api/app/students/:id/assessment-summary (the weighted grade per enrolment)
// Work is created once and issued to every eligible student as their own assignment or quiz row, so the existing
// student, marking and progress screens keep working. An instructor works on their own students; an administrator
// with the academic area on every active enrolment of a programme.
import { findProgramme, PROGRAMMES } from "../../../../lib/config.ts";
import { ApiError, nowIso } from "../../http";
import { Repo } from "../../repo";
import { Checker } from "../../validate";
import { ALL, notFound, ok, parseJsonCol, route, type Ctx } from "../api";
import { assertStudentAccess } from "../access";
import {
  autoMark, bankToQuestion, CATEGORIES, CATEGORY_LABEL, categoryOf, cleanWeights, DEFAULT_WEIGHTS, DIFFICULTIES, draw, drawShortfall, isExam, tagsOf, weightedGrade, WEIGHTS_KEY,
  type Answer, type BankRow, type Category, type DrawRule, type Mark, type Question,
} from "../assessments";
import {
  bankByIds, calendarFor, cohort, createBankQuestion, createSet, getBankQuestion, getSet, gradedWork, issuedTo, issueStmts, insertQuiz, listBank, listSets, resitsOf, runIssue, saveMarks, setPapers,
  setAssignmentItems, setQuizItems, updateBankQuestion, type CalendarItem, type SetRow,
} from "../data/assessments";
import { getQuiz } from "../data/coursework";
import { instructorEnrolments, studentEnrolments } from "../data/enrolments";
import { getSetting, putSetting } from "../data/engagement";
import { getUser } from "../data/users";
import { notify, notifyMany } from "../notify";
import { lagosText, lagosToIso } from "../time";
import { attemptDeadline, quizStatus } from "./coursework";

const progName = (slug: string) => findProgramme(slug)?.name ?? slug;
const limit = (c: Ctx, key: string, n: number, sec: number) => new Repo(c.db).limitOrThrow(`${key}:${c.user.id}`, n, sec);
const readLimit = (c: Ctx) => limit(c, "assess-read", 600, 600);
const STAFF = ["admin", "instructor"] as const;

export async function loadWeights(db: D1Database): Promise<Record<Category, number>> {
  return cleanWeights(await getSetting(db, WEIGHTS_KEY)) ?? DEFAULT_WEIGHTS;
}
// Programmes a member of staff may set work for: an instructor, the ones they teach; an administrator, all of them.
async function myProgrammes(c: Ctx): Promise<string[]> {
  if (c.user.role === "admin") return PROGRAMMES.map((p) => p.slug);
  return [...new Set((await instructorEnrolments(c.db, c.user.id)).filter((e) => e.status !== "withdrawn").map((e) => e.programme_slug))];
}
async function programmeFor(c: Ctx, ch: Checker, v: unknown) {
  const mine = await myProgrammes(c);
  return ch.oneOf(v, mine, "one of your programmes");
}
// A time from either an ISO value or a Lagos date and time ("2027-01-15" and "09:00").
function when(ch: Checker, b: Record<string, unknown>, key: "opens" | "closes", label: string, required = true): string | null {
  const iso = b[`${key}At`], d = b[`${key}Date`], t = b[`${key}Time`];
  if (typeof iso === "string" && iso && !Number.isNaN(Date.parse(iso))) return new Date(iso).toISOString();
  if (typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d)) return lagosToIso(d, typeof t === "string" && /^\d{2}:\d{2}$/.test(t) ? t : key === "opens" ? "00:00" : "23:59");
  if (required) ch.errors.push(`Give the ${label}.`);
  return null;
}

// ======================= question bank =======================
function readBank(ch: Checker, b: Record<string, unknown>, n = "The question") {
  const type = ch.oneOf(b.type, ["mcq", "tf", "short"] as const, `${n}: the question type`);
  const prompt = ch.req(b.prompt, `${n}: the question`, 1000);
  const points = b.points === undefined ? 1 : ch.int(b.points, 1, 100, `${n}: points`);
  const difficulty = ch.oneOf(b.difficulty ?? "medium", DIFFICULTIES, `${n}: a difficulty`);
  const tags = Array.isArray(b.tags) ? [...new Set(b.tags.map((x) => String(x ?? "").trim().toLowerCase().slice(0, 40)).filter(Boolean))].slice(0, 10) : [];
  let options: string[] | null = null, answer: unknown = null;
  if (type === "mcq") {
    options = Array.isArray(b.options) ? b.options.map((x) => String(x ?? "").trim().slice(0, 300)).filter(Boolean) : [];
    if (options.length < 2 || options.length > 6) ch.errors.push(`${n}: give 2 to 6 options.`);
    if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) ch.errors.push(`${n}: the options must all be different.`);
    const a = Number(b.answer);
    if (!Number.isInteger(a) || a < 0 || a >= options.length) ch.errors.push(`${n}: choose the correct option.`);
    answer = a;
  } else if (type === "tf") {
    if (b.answer !== true && b.answer !== false) ch.errors.push(`${n}: choose true or false.`);
    answer = b.answer === true;
  } else {
    // Accepted answers (optional): with them the server marks the answer; without them the instructor does.
    answer = Array.isArray(b.accepted) ? [...new Set(b.accepted.map((x) => String(x ?? "").trim().slice(0, 200)).filter(Boolean))].slice(0, 10) : [];
  }
  return { type, prompt, points, difficulty, tags, options, answer };
}
const bankView = (b: BankRow, full: boolean) => ({
  id: b.id, programme: b.programme_slug, programmeName: progName(b.programme_slug), type: b.type, prompt: b.prompt, options: b.options_json ? JSON.parse(b.options_json) : null,
  answer: full ? JSON.parse(b.answer_json) : undefined, points: b.points, tags: tagsOf(b), difficulty: b.difficulty, archived: !!b.archived_at, createdBy: b.created_by, updatedAt: b.updated_at,
});
async function ownBank(c: Ctx, write: boolean) {
  const b = await getBankQuestion(c.db, c.params.id);
  if (!b || !(await myProgrammes(c)).includes(b.programme_slug)) throw notFound("That question");
  // Instructors edit their own questions; an administrator edits any.
  if (write && c.user.role === "instructor" && b.created_by !== c.user.id) throw new ApiError(403, "forbidden", "Only the instructor who wrote it, or an administrator, can change it.");
  return b;
}

route("GET", "/api/app/question-bank", [...STAFF], async (c) => {
  await readLimit(c);
  const ch = new Checker();
  const programme = await programmeFor(c, ch, c.url.searchParams.get("programme"));
  ch.done();
  const tag = (c.url.searchParams.get("tag") || "").toLowerCase(), difficulty = c.url.searchParams.get("difficulty"), type = c.url.searchParams.get("type");
  const rows = (await listBank(c.db, programme, c.url.searchParams.get("archived") === "1"))
    .filter((b) => (!tag || tagsOf(b).includes(tag)) && (!difficulty || b.difficulty === difficulty) && (!type || b.type === type));
  const all = await listBank(c.db, programme);
  return ok({ questions: rows.map((b) => bankView(b, true)), tags: [...new Set(all.flatMap(tagsOf))].sort(),
    counts: { total: all.length, ...Object.fromEntries(DIFFICULTIES.map((d) => [d, all.filter((b) => b.difficulty === d).length])) } });
});
route("POST", "/api/app/question-bank", [...STAFF], async (c) => {
  await limit(c, "bank-write", 300, 3600);
  const b = await c.body();
  const ch = new Checker();
  const programme = await programmeFor(c, ch, b.programme);
  const q = readBank(ch, b);
  ch.done();
  const at = nowIso();
  const row: BankRow = { id: crypto.randomUUID(), programme_slug: programme, type: q.type, prompt: q.prompt, options_json: q.options ? JSON.stringify(q.options) : null, answer_json: JSON.stringify(q.answer),
    points: q.points, tags_json: JSON.stringify(q.tags), difficulty: q.difficulty, created_by: c.user.id, created_at: at, updated_by: c.user.id, updated_at: at, archived_at: null };
  await createBankQuestion(c.db, row);
  await c.audit("bank.create", "question", row.id, { programme, type: q.type });
  return ok({ question: bankView(row, true) }, 201);
});
route("PATCH", "/api/app/question-bank/:id", [...STAFF], async (c) => {
  await limit(c, "bank-write", 300, 3600);
  const cur = await ownBank(c, true);
  const b = await c.body();
  const ch = new Checker();
  const q = readBank(ch, { type: cur.type, ...b });
  ch.done();
  // Issued papers keep the version they were issued with; only future papers use the change.
  const p = { type: q.type, prompt: q.prompt, options_json: q.options ? JSON.stringify(q.options) : null, answer_json: JSON.stringify(q.answer), points: q.points, tags_json: JSON.stringify(q.tags),
    difficulty: q.difficulty, updated_by: c.user.id, updated_at: nowIso() };
  await updateBankQuestion(c.db, cur.id, p);
  await c.audit("bank.update", "question", cur.id);
  return ok({ question: bankView({ ...cur, ...p }, true) });
});
route("POST", "/api/app/question-bank/:id/archive", [...STAFF], async (c) => {
  await limit(c, "bank-write", 300, 3600);
  const cur = await ownBank(c, true);
  const restore = (await c.body()).restore === true;
  await updateBankQuestion(c.db, cur.id, { archived_at: restore ? null : nowIso(), updated_by: c.user.id, updated_at: nowIso() });
  await c.audit(restore ? "bank.restore" : "bank.archive", "question", cur.id);
  return ok({});
});

// ======================= cohort work =======================
function readFixed(ch: Checker, raw: unknown): Question[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > 100) { ch.errors.push("Add at most 100 questions."); return []; }
  return raw.map((r, i) => {
    const o = (r ?? {}) as Record<string, unknown>;
    if (o.type === "text") return { type: "text" as const, prompt: ch.req(o.prompt, `Question ${i + 1}`, 1000), points: o.points === undefined ? 1 : ch.int(o.points, 1, 100, `Question ${i + 1}: points`) };
    const q = readBank(ch, o, `Question ${i + 1}`);
    if (q.type === "mcq") return { type: "mcq" as const, prompt: q.prompt, options: q.options ?? [], answer: Number(q.answer), points: q.points };
    if (q.type === "tf") return { type: "tf" as const, prompt: q.prompt, answer: q.answer === true, points: q.points };
    return { type: "short" as const, prompt: q.prompt, accepted: q.answer as string[], points: q.points };
  });
}
function readDraw(ch: Checker, raw: unknown): DrawRule[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > 10) { ch.errors.push("Use at most 10 random selections."); return []; }
  return raw.map((r, i) => {
    const o = (r ?? {}) as Record<string, unknown>;
    const n = `Random selection ${i + 1}`;
    return { count: ch.int(o.count, 1, 100, `${n}: number of questions`), points: o.points === undefined ? 1 : ch.int(o.points, 1, 100, `${n}: points each`),
      tag: typeof o.tag === "string" && o.tag.trim() ? o.tag.trim().toLowerCase().slice(0, 40) : null,
      difficulty: o.difficulty ? ch.oneOf(o.difficulty, DIFFICULTIES, `${n}: a difficulty`) : null,
      type: o.type ? ch.oneOf(o.type, ["mcq", "tf", "short"] as const, `${n}: a question type`) : null };
  });
}
// The fixed questions of a set: typed ones plus bank questions chosen by id (as they are now).
const fixedOf = async (db: D1Database, set: SetRow) => {
  const d = JSON.parse(set.questions_json) as { typed: Question[]; bankIds: string[] };
  const bank = await bankByIds(db, d.bankIds);
  return [...d.typed, ...d.bankIds.map((id) => bank.find((b) => b.id === id)).filter((b): b is BankRow => !!b).map((b) => bankToQuestion(b))];
};
// Builds one student's paper: the fixed questions, then a fresh random selection for this student.
async function paperFor(db: D1Database, set: SetRow, fixed: Question[], bank: BankRow[]): Promise<Question[]> {
  const rules = JSON.parse(set.draw_json) as DrawRule[];
  const exclude = new Set(fixed.map((q) => ("bankId" in q ? q.bankId : undefined)).filter((x): x is string => !!x));
  const drawn = rules.length ? draw(bank, rules, exclude) : [];
  if (!drawn) throw new ApiError(409, "bank_short", "The question bank no longer has enough questions for this paper's random selection. Add questions, then issue again.");
  return [...fixed, ...drawn];
}

type Cohort = Awaited<ReturnType<typeof cohort>>;
async function eligible(c: Ctx, set: SetRow): Promise<Cohort> {
  const rows = await cohort(c.db, set.programme_slug, set.instructor_id);
  if (set.audience === "programme") return rows;
  const want = new Set(JSON.parse(set.students_json) as string[]);
  return rows.filter((r) => want.has(r.student_id));
}
// Issues the set to every eligible student who does not have it yet (idempotent). One D1 batch per 50 students.
async function issue(c: Ctx, set: SetRow): Promise<{ issued: number; already: number; students: Cohort }> {
  const rows = await eligible(c, set);
  const have = await issuedTo(c.db, set.id, set.form);
  const todo = rows.filter((r) => !have.has(r.student_id));
  if (!todo.length) return { issued: 0, already: have.size, students: [] };
  const at = nowIso();
  let records: Record<string, string | number | null>[];
  if (set.form === "quiz") {
    const fixed = await fixedOf(c.db, set);
    const bank = (JSON.parse(set.draw_json) as DrawRule[]).length ? await listBank(c.db, set.programme_slug) : [];
    records = [];
    for (const r of todo) {
      const qs = await paperFor(c.db, set, fixed, bank);
      records.push({ id: crypto.randomUUID(), student_id: r.student_id, instructor_id: r.instructor_id ?? set.instructor_id ?? set.created_by, enrolment_id: r.enrolment_id,
        kind: qs.every((q) => q.type === "mcq" || q.type === "tf" || (q.type === "short" && q.accepted.length)) ? "quiz" : "assessment", title: set.title, instructions: set.instructions,
        duration_min: set.duration_min, due_at: set.closes_at, questions: JSON.stringify(qs), max_score: qs.reduce((n, q) => n + q.points, 0), created_at: at,
        set_id: set.id, category: set.category, opens_at: set.opens_at, resit_of: null });
    }
  } else {
    records = todo.map((r) => ({ id: crypto.randomUUID(), student_id: r.student_id, instructor_id: r.instructor_id ?? set.instructor_id ?? set.created_by, enrolment_id: r.enrolment_id,
      title: set.title, description: set.instructions, due_at: set.closes_at, max_score: set.max_score, created_at: at, set_id: set.id, category: set.category, opens_at: set.opens_at }));
  }
  await runIssue(c.db, issueStmts(c.db, set.form, records));
  const label = CATEGORY_LABEL[set.category];
  const timing = `Opens ${lagosText(set.opens_at)}, closes ${lagosText(set.closes_at)}.${set.duration_min ? ` ${set.duration_min} minutes once you start; one attempt.` : ""}`;
  c.exec.waitUntil(notifyMany(c.env, c.db, todo.map((r) => ({ to: { id: r.student_id, email: r.email, name: r.full_name },
    notice: { kind: set.form === "quiz" ? "quiz.new" : "assignment.new", title: `New ${label.toLowerCase()}: ${set.title}`, body: `${progName(set.programme_slug)}. ${timing}`, link: "/app/" } }))).then(() => undefined));
  return { issued: todo.length, already: have.size, students: todo };
}

const setView = (s: SetRow & { creator_name?: string | null }, stats?: ReturnType<typeof statsOf>) => ({
  id: s.id, programme: s.programme_slug, programmeName: progName(s.programme_slug), category: s.category, categoryLabel: CATEGORY_LABEL[s.category], exam: isExam(s.category), form: s.form,
  title: s.title, instructions: s.instructions, opensAt: s.opens_at, opensText: lagosText(s.opens_at), closesAt: s.closes_at, closesText: lagosText(s.closes_at), durationMin: s.duration_min,
  maxScore: s.max_score, audience: s.audience, draw: JSON.parse(s.draw_json), createdBy: s.creator_name ?? null, createdAt: s.created_at,
  state: Date.parse(s.opens_at) > Date.now() ? "scheduled" : Date.parse(s.closes_at) > Date.now() ? "open" : "closed", ...(stats ? { stats } : {}),
});
function statsOf(items: { submitted_at: string | null; graded_at: string | null; score: number | null; max_score: number; resit_of: string | null; student_id: string; created_at: string }[]) {
  // Per student, the latest paper counts (a resit replaces the original).
  const latest = new Map<string, (typeof items)[number]>();
  for (const i of items) { const p = latest.get(i.student_id); if (!p || i.created_at > p.created_at) latest.set(i.student_id, i); }
  const xs = [...latest.values()];
  const marked = xs.filter((x) => x.graded_at && x.score !== null && x.max_score > 0);
  return { students: xs.length, submitted: xs.filter((x) => x.submitted_at).length, marked: marked.length, toMark: xs.filter((x) => x.submitted_at && !x.graded_at).length,
    averagePct: marked.length ? Math.round(marked.reduce((n, x) => n + (100 * x.score!) / x.max_score, 0) / marked.length) : null, resits: items.filter((i) => i.resit_of).length };
}
async function visibleSet(c: Ctx) {
  const s = await getSet(c.db, c.params.id);
  if (!s) throw notFound("That assessment");
  if (c.user.role === "instructor") {
    const mine = s.instructor_id === c.user.id;
    const items = s.form === "quiz" ? await setQuizItems(c.db, s.id) : await setAssignmentItems(c.db, s.id);
    if (!mine && !items.some((i) => i.instructor_id === c.user.id)) throw notFound("That assessment");
    return { s, items: mine ? items : items.filter((i) => i.instructor_id === c.user.id) };
  }
  return { s, items: s.form === "quiz" ? await setQuizItems(c.db, s.id) : await setAssignmentItems(c.db, s.id) };
}

route("POST", "/api/app/assessment-sets", [...STAFF], async (c) => {
  await limit(c, "set-create", 30, 3600);
  const b = await c.body();
  const ch = new Checker();
  const programme = await programmeFor(c, ch, b.programme);
  const category = ch.oneOf(b.category, CATEGORIES, "the type of assessment");
  const form = ch.oneOf(b.form ?? (category === "assignment" ? "assignment" : "quiz"), ["quiz", "assignment"] as const, "a test or an assignment");
  const title = ch.req(b.title, "Title", 200);
  const instructions = ch.opt(b.instructions, 5000);
  const opens = when(ch, b, "opens", "opening date", false) ?? nowIso();
  const closes = when(ch, b, "closes", "closing date") ?? "";
  if (closes && Date.parse(closes) <= Date.parse(opens)) ch.errors.push("The closing time must be after the opening time.");
  if (closes && Date.parse(closes) <= Date.now()) ch.errors.push("The closing time must be in the future.");
  let duration: number | null = null;
  if (form === "quiz" && b.durationMin !== undefined && b.durationMin !== null && b.durationMin !== "") duration = ch.int(Number(b.durationMin), 1, 300, "Time limit (minutes)");
  if (form === "quiz" && isExam(category) && duration === null) ch.errors.push("Exams need a time limit.");
  const audience = ch.oneOf(b.audience ?? "programme", ["programme", "students"] as const, "who it is for");
  const studentIds = audience === "students" && Array.isArray(b.studentIds) ? [...new Set(b.studentIds.map(String))].slice(0, 500) : [];
  if (audience === "students" && !studentIds.length) ch.errors.push("Choose at least one student.");
  let typed: Question[] = [], bankIds: string[] = [], rules: DrawRule[] = [], maxScore = 0;
  if (form === "quiz") {
    typed = readFixed(ch, b.questions);
    bankIds = Array.isArray(b.bankIds) ? [...new Set(b.bankIds.map(String))].slice(0, 100) : [];
    rules = readDraw(ch, b.draw);
  } else maxScore = b.maxScore === undefined ? 100 : ch.int(b.maxScore, 1, 1000, "Maximum score");
  ch.done();

  if (form === "quiz") {
    const bank = await listBank(c.db, programme);
    const chosen = bankIds.map((id) => bank.find((x) => x.id === id));
    if (chosen.some((x) => !x)) throw new ApiError(400, "invalid", "A chosen bank question is not in this programme's bank (or is archived).");
    const total = typed.length + bankIds.length + rules.reduce((n, r) => n + r.count, 0);
    if (total < 1 || total > 100) throw new ApiError(400, "invalid", "A paper needs between 1 and 100 questions.");
    const short = drawShortfall(bank, rules, new Set(bankIds));
    if (short) throw new ApiError(400, "bank_short", short);
    maxScore = typed.reduce((n, q) => n + q.points, 0) + chosen.reduce((n, x) => n + x!.points, 0) + rules.reduce((n, r) => n + r.count * r.points, 0);
  }
  const instructorId = c.user.role === "instructor" ? c.user.id : null;
  const students = await cohort(c.db, programme, instructorId);
  if (audience === "students") {
    const ok2 = new Set(students.map((s) => s.student_id));
    if (studentIds.some((id) => !ok2.has(id))) throw new ApiError(400, "invalid", "Some of the chosen students are not active on this programme with you.");
  }
  if (!students.length) throw new ApiError(400, "no_students", "There are no active students on this programme to issue it to.");
  const at = nowIso();
  const set: SetRow = { id: crypto.randomUUID(), programme_slug: programme, category, form, title, instructions, opens_at: opens, closes_at: closes, duration_min: duration, max_score: maxScore,
    questions_json: JSON.stringify({ typed, bankIds }), draw_json: JSON.stringify(rules), audience, students_json: JSON.stringify(studentIds), instructor_id: instructorId, created_by: c.user.id,
    created_at: at, updated_at: at };
  await createSet(c.db, set);
  const r = await issue(c, set);
  await c.audit("assessment_set.create", "assessment_set", set.id, { programme, category, form, issued: r.issued, audience });
  return ok({ set: setView(set), issued: r.issued }, 201);
});

route("GET", "/api/app/assessment-sets", [...STAFF], async (c) => {
  await readLimit(c);
  const programme = c.url.searchParams.get("programme");
  const sets = await listSets(c.db, { programme, instructorId: c.user.role === "instructor" ? c.user.id : null, limit: 200 });
  // One query for every set's papers (D1 allows 50 queries per request on the Free plan).
  const ids = sets.map((s) => s.id);
  const items = await setPapers(c.db, ids);
  const mine = (i: { instructor_id: string }) => c.user.role !== "instructor" || i.instructor_id === c.user.id;
  return ok({ sets: sets.map((s) => setView(s, statsOf(items.filter((i) => i.set_id === s.id && (s.instructor_id === c.user.id || mine(i)))))), weights: await loadWeights(c.db) });
});

route("GET", "/api/app/assessment-sets/:id", [...STAFF], async (c) => {
  await readLimit(c);
  const { s, items } = await visibleSet(c);
  const rows = items.map((i) => ({ id: i.id, studentId: i.student_id, studentName: i.student_name, resitOf: i.resit_of, opensAt: i.opens_at, closesAt: i.due_at, maxScore: i.max_score,
    status: s.form === "quiz" ? quizStatus({ ...i, opens_at: i.opens_at }) : i.graded_at ? "graded" : i.submitted_at ? "submitted" : Date.parse(i.due_at) < Date.now() ? "missed" : i.opens_at && Date.parse(i.opens_at) > Date.now() ? "scheduled" : "open",
    score: i.graded_at ? i.score : null, pct: i.graded_at && i.score !== null && i.max_score ? Math.round((100 * i.score) / i.max_score) : null, submittedAt: i.submitted_at, feedback: i.feedback }));
  const all = await eligible(c, s);
  const have = new Set(items.map((i) => i.student_id));
  return ok({ set: setView(s, statsOf(items)), papers: rows, notIssued: all.filter((r) => !have.has(r.student_id) && (c.user.role !== "instructor" || r.instructor_id === c.user.id)).map((r) => ({ studentId: r.student_id, studentName: r.full_name })) });
});

// Issues the set to students who joined after it was created (or were missed). Not after it has closed.
route("POST", "/api/app/assessment-sets/:id/issue", [...STAFF], async (c) => {
  await limit(c, "set-issue", 60, 3600);
  const { s } = await visibleSet(c);
  if (c.user.role === "instructor" && s.instructor_id !== c.user.id) throw new ApiError(403, "forbidden", "Only the person who created it, or an administrator, can issue it.");
  if (Date.parse(s.closes_at) <= Date.now()) throw new ApiError(400, "closed", "This has closed.");
  const r = await issue(c, s);
  await c.audit("assessment_set.issue", "assessment_set", s.id, { issued: r.issued });
  return ok({ issued: r.issued, alreadyIssued: r.already });
});

// ======================= marking =======================
// Per question: objective answers arrive marked (they can be corrected); written answers are marked here, each with
// optional feedback, plus overall feedback. The paper is marked once every question has a mark.
route("POST", "/api/app/quizzes/:id/mark", [...STAFF], async (c) => {
  await limit(c, "quiz-mark", 600, 3600);
  const q = await getQuiz(c.db, c.params.id);
  if (!q || (c.user.role === "instructor" && q.instructor_id !== c.user.id)) throw notFound("That paper");
  if (!q.submitted_at) throw new ApiError(400, "not_submitted", "The student has not submitted yet.");
  const qs = JSON.parse(q.questions) as Question[];
  const answers = parseJsonCol<Answer[]>(q.answers, qs.map(() => null));
  const marks: Mark[] = q.marks_json ? (JSON.parse(q.marks_json) as Mark[]) : autoMark(qs, answers).marks;
  const b = await c.body();
  const ch = new Checker();
  if (!Array.isArray(b.marks)) ch.errors.push("Give the marks.");
  for (const [i, r] of (Array.isArray(b.marks) ? b.marks : []).entries()) {
    const o = (r ?? {}) as Record<string, unknown>;
    const n = Number(o.n);
    if (!Number.isInteger(n) || !marks[n]) { ch.errors.push(`Mark ${i + 1}: unknown question.`); continue; }
    marks[n] = { ...marks[n], points: ch.int(Number(o.points), 0, marks[n].max, `Question ${n + 1}`), feedback: ch.opt(o.feedback, 2000), auto: false };
  }
  const feedback = ch.opt(b.feedback, 5000);
  const missing = marks.filter((m) => m.points === null).map((m) => m.n + 1);
  if (missing.length) ch.errors.push(`Mark question${missing.length > 1 ? "s" : ""} ${missing.join(", ")} too.`);
  ch.done();
  const score = marks.reduce((n, m) => n + (m.points ?? 0), 0);
  const regrade = !!q.graded_at;
  await saveMarks(c.db, q.id, JSON.stringify(marks), score, feedback, c.user.id, nowIso());
  await c.audit(regrade ? "quiz.remark" : "quiz.mark", "quiz", q.id, { score, max: q.max_score });
  const st = await getUser(c.db, q.student_id);
  if (st) c.exec.waitUntil(notify(c.env, c.db, [{ id: st.id, email: st.email, name: st.full_name }], { kind: "quiz.graded", title: `Marked: ${q.title}`, body: `You scored ${score}/${q.max_score}.`, link: "/app/" }).then(() => undefined));
  return ok({ score, maxScore: q.max_score, marks });
});

// ======================= resits =======================
// One attempt per paper. An administrator (academic area) may allow a resit: a new paper for that student (a fresh random
// selection from the bank), with its own window. The original attempt and its mark are kept; the resit's mark replaces
// it in the weighted grade once marked. Always audited with the reason.
route("POST", "/api/app/admin/quizzes/:id/resit", ["admin"], async (c) => {
  await limit(c, "quiz-resit", 30, 3600);
  const q = await getQuiz(c.db, c.params.id);
  if (!q || !q.set_id) throw notFound("That paper");
  const set = await getSet(c.db, q.set_id);
  if (!set || set.form !== "quiz") throw notFound("That paper");
  const b = await c.body();
  const ch = new Checker();
  const reason = ch.req(b.reason, "The reason", 1000);
  const opens = when(ch, b, "opens", "opening date", false) ?? nowIso();
  const closes = when(ch, b, "closes", "closing date") ?? "";
  if (closes && (Date.parse(closes) <= Date.parse(opens) || Date.parse(closes) <= Date.now())) ch.errors.push("The closing time must be in the future and after the opening time.");
  ch.done();
  const root = q.resit_of ?? q.id;
  const chain = [root, ...(await resitsOf(c.db, root)).map((r) => r.id)];
  const latest = (await getQuiz(c.db, chain[chain.length - 1]))!;
  // The latest paper must be finished (submitted) or missed (closed without an attempt) before another is allowed.
  if (!latest.submitted_at && Date.parse(latest.due_at) > Date.now()) throw new ApiError(409, "still_open", "The student's latest paper is still open.");
  const fixed = await fixedOf(c.db, set);
  const bank = (JSON.parse(set.draw_json) as DrawRule[]).length ? await listBank(c.db, set.programme_slug) : [];
  const qs = await paperFor(c.db, set, fixed, bank);
  const id = crypto.randomUUID();
  await insertQuiz(c.db, { id, student_id: q.student_id, instructor_id: q.instructor_id, enrolment_id: q.enrolment_id,
    kind: qs.every((x) => x.type === "mcq" || x.type === "tf" || (x.type === "short" && x.accepted.length)) ? "quiz" : "assessment", title: `${set.title} (resit)`, instructions: set.instructions,
    duration_min: set.duration_min, due_at: closes, questions: JSON.stringify(qs), max_score: qs.reduce((n, x) => n + x.points, 0), created_at: nowIso(), set_id: set.id, category: set.category, opens_at: opens, resit_of: root });
  await c.audit("quiz.resit", "quiz", root, { resit: id, student: q.student_id, reason, opens, closes, attempt: chain.length + 1 });
  const st = await getUser(c.db, q.student_id);
  if (st) c.exec.waitUntil(notify(c.env, c.db, [{ id: st.id, email: st.email, name: st.full_name }], { kind: "quiz.new", title: `Resit allowed: ${set.title}`,
    body: `${progName(set.programme_slug)}. Opens ${lagosText(opens)}, closes ${lagosText(closes)}.${set.duration_min ? ` ${set.duration_min} minutes once you start; one attempt.` : ""}`, link: "/app/" }).then(() => undefined));
  return ok({ resitId: id }, 201);
});

// ======================= weights =======================
route("GET", "/api/app/admin/settings/assessment-weights", ["admin"], async (c) => ok({ weights: await loadWeights(c.db), defaults: DEFAULT_WEIGHTS, labels: CATEGORY_LABEL }));
route("PUT", "/api/app/admin/settings/assessment-weights", ["admin"], async (c) => {
  await limit(c, "weights", 30, 3600);
  const w = cleanWeights(await c.body());
  if (!w) throw new ApiError(400, "invalid", "Give a whole-number weight from 0 to 100 for each type; together they must make 100.");
  await putSetting(c.db, WEIGHTS_KEY, w, c.user.id, nowIso());
  await c.audit("settings.assessment_weights", "settings", WEIGHTS_KEY, w);
  return ok({ weights: w });
});
route("GET", "/api/app/assessment-weights", ALL, async (c) => { await readLimit(c); return ok({ weights: await loadWeights(c.db), labels: CATEGORY_LABEL }); });

// ======================= calendars =======================
function calendarView(i: CalendarItem, forStudent: boolean) {
  const status = i.graded_at ? "graded" : i.submitted_at ? "submitted" : i.started_at ? "in_progress" : Date.parse(i.due_at) < Date.now() ? "missed" : i.opens_at && Date.parse(i.opens_at) > Date.now() ? "scheduled" : "open";
  const deadline = i.started_at && !i.submitted_at ? attemptDeadline({ duration_min: i.duration_min, due_at: i.due_at, set_id: i.set_id }, i.started_at) : null;
  return { id: i.id, form: i.form, setId: i.set_id, category: i.category, categoryLabel: CATEGORY_LABEL[i.category as Category] ?? i.category, exam: isExam(i.category), title: i.title,
    programme: i.programme_slug, programmeName: progName(i.programme_slug), opensAt: i.opens_at, opensText: i.opens_at ? lagosText(i.opens_at) : null, closesAt: i.due_at, closesText: lagosText(i.due_at),
    durationMin: i.duration_min, status, resit: !!i.resit_of, deadlineAt: deadline ? new Date(deadline).toISOString() : null, maxScore: i.max_score,
    score: i.graded_at ? i.score : null, pct: i.graded_at && i.score !== null && i.max_score ? Math.round((100 * i.score) / i.max_score) : null,
    ...(forStudent ? {} : { studentId: i.student_id, studentName: i.student_name }) };
}
const split = <T extends { status: string }>(xs: T[]) => ({ upcoming: xs.filter((x) => ["scheduled", "open", "in_progress"].includes(x.status)), past: xs.filter((x) => !["scheduled", "open", "in_progress"].includes(x.status)).reverse() });
route("GET", "/api/app/student/exams", ["student"], async (c) => {
  await readLimit(c);
  return ok({ ...split((await calendarFor(c.db, { studentId: c.user.id, limit: 500 })).map((i) => calendarView(i, true))), weights: await loadWeights(c.db) });
});
// Instructor: one line per set (not per student), with how many have submitted and been marked.
route("GET", "/api/app/instructor/exams", ["instructor"], async (c) => {
  await readLimit(c);
  const items = (await calendarFor(c.db, { instructorId: c.user.id, limit: 2000 })).map((i) => calendarView(i, false));
  const bySet = new Map<string, typeof items>();
  for (const i of items) bySet.set(i.setId, [...(bySet.get(i.setId) ?? []), i]);
  const rows = [...bySet.values()].map((xs) => {
    const first = xs.find((x) => !x.resit) ?? xs[0];
    const marked = xs.filter((x) => x.pct !== null);
    const state = first.opensAt && Date.parse(first.opensAt) > Date.now() ? "scheduled" : Date.parse(first.closesAt) > Date.now() ? "open" : "closed";
    return { setId: first.setId, title: first.title, category: first.category, categoryLabel: first.categoryLabel, exam: first.exam, form: first.form, programmeName: first.programmeName,
      opensAt: first.opensAt, opensText: first.opensText, closesAt: first.closesAt, closesText: first.closesText, durationMin: first.durationMin, state, status: state === "closed" ? "closed" : "open",
      students: new Set(xs.map((x) => x.studentId)).size, submitted: xs.filter((x) => x.status === "submitted" || x.status === "graded").length, toMark: xs.filter((x) => x.status === "submitted").length,
      marked: marked.length, averagePct: marked.length ? Math.round(marked.reduce((n, x) => n + x.pct!, 0) / marked.length) : null };
  }).sort((a, b) => a.closesAt.localeCompare(b.closesAt));
  return ok({ upcoming: rows.filter((r) => r.state !== "closed"), past: rows.filter((r) => r.state === "closed").reverse() });
});

// ======================= the weighted grade =======================
route("GET", "/api/app/students/:id/assessment-summary", ALL, async (c) => {
  await readLimit(c);
  await assertStudentAccess(c.db, c.user, c.params.id);
  const weights = await loadWeights(c.db);
  let ens = (await studentEnrolments(c.db, c.params.id)).filter((e) => e.status !== "withdrawn");
  if (c.user.role === "instructor") ens = ens.filter((e) => e.instructor_id === c.user.id);
  const out = [];
  for (const e of ens.slice(0, 10)) {
    const work = await gradedWork(c.db, e.id);
    // Of an original paper and its resits, only the most recent marked one counts.
    const latest = new Map<string, (typeof work)[number]>();
    for (const w of work) { const p = latest.get(w.root); if (!p || w.created_at > p.created_at) latest.set(w.root, w); }
    const g = weightedGrade([...latest.values()].map((w) => ({ category: categoryOf(w.form, w.category), pct: (100 * w.score) / w.max_score })), weights);
    out.push({ enrolmentId: e.id, programme: e.programme_slug, programmeName: progName(e.programme_slug), ...g });
  }
  return ok({ weights, labels: CATEGORY_LABEL, enrolments: out });
});
