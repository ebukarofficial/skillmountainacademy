// Prompt 12: the assessment model's rules, kept free of the database so they can be tested on their own and shared by
// the routes: categories and weights, question types, the random draw from the question bank, automatic marking and
// the weighted course grade.

export const CATEGORIES = ["weekly_test", "assignment", "monthly_exam", "final_exam"] as const;
export type Category = (typeof CATEGORIES)[number];
export const CATEGORY_LABEL: Record<Category, string> = { weekly_test: "Weekly test", assignment: "Assignment", monthly_exam: "Monthly exam", final_exam: "Final exam" };
export const isExam = (c: string | null | undefined) => c === "monthly_exam" || c === "final_exam";
// Owner decision (Prompt 12): weekly tests 20%, assignments 30%, monthly exams 20%, final exam 30%. An administrator with
// the academic area can change them (audited); they must be whole numbers that total 100.
export const DEFAULT_WEIGHTS: Record<Category, number> = { weekly_test: 20, assignment: 30, monthly_exam: 20, final_exam: 30 };
export const WEIGHTS_KEY = "assessment_weights";
export function cleanWeights(raw: unknown): Record<Category, number> | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const w = {} as Record<Category, number>;
  for (const c of CATEGORIES) {
    const n = Number(o[c]);
    if (!Number.isInteger(n) || n < 0 || n > 100) return null;
    w[c] = n;
  }
  return Object.values(w).reduce((a, b) => a + b, 0) === 100 ? w : null;
}

// ---------- questions ----------
// Stored on each issued quiz (a snapshot: later bank edits never change an issued paper).
export type Question =
  | { type: "mcq"; prompt: string; options: string[]; answer: number; points: number; bankId?: string }
  | { type: "tf"; prompt: string; answer: boolean; points: number; bankId?: string }
  | { type: "short"; prompt: string; accepted: string[]; points: number; bankId?: string }
  | { type: "text"; prompt: string; points: number };
export type Answer = number | boolean | string | null;
// Objective questions are marked by the server; a short answer is too when accepted answers were given; everything
// else (written answers, short answers without accepted answers) waits for a person.
export const autoMarkable = (q: Question) => q.type === "mcq" || q.type === "tf" || (q.type === "short" && q.accepted.length > 0);
export const normalise = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[\s ]+/g, " ").trim().replace(/[.!?;:,]+$/, "").trim();

export type Mark = { n: number; points: number | null; max: number; auto: boolean; feedback?: string | null };
export function autoMark(qs: Question[], answers: Answer[]): { marks: Mark[]; auto: number; pending: number[] } {
  const marks = qs.map((q, n): Mark => {
    const a = answers[n];
    if (q.type === "mcq") return { n, points: a === q.answer ? q.points : 0, max: q.points, auto: true };
    if (q.type === "tf") return { n, points: a === q.answer ? q.points : 0, max: q.points, auto: true };
    if (q.type === "short" && q.accepted.length) return { n, points: typeof a === "string" && q.accepted.some((x) => normalise(x) === normalise(a)) ? q.points : 0, max: q.points, auto: true };
    return { n, points: null, max: q.points, auto: false };
  });
  return { marks, auto: marks.reduce((s, m) => s + (m.points ?? 0), 0), pending: marks.filter((m) => m.points === null).map((m) => m.n) };
}
// What a student may send for each question (anything else counts as no answer).
export function readAnswer(q: Question, raw: unknown): Answer {
  if (q.type === "mcq") return Number.isInteger(raw) && Number(raw) >= 0 && Number(raw) < q.options.length ? Number(raw) : null;
  if (q.type === "tf") return raw === true || raw === false ? raw : raw === "true" ? true : raw === "false" ? false : null;
  if (raw === null || raw === undefined) return null;
  const s = String(raw).slice(0, q.type === "short" ? 500 : 10_000);
  return s.trim() ? s : null;
}
// For a student before marking: no answers, no accepted answers.
export function publicQuestion(q: Question, n: number) {
  if (q.type === "mcq") return { n, type: q.type, prompt: q.prompt, options: q.options, points: q.points };
  if (q.type === "tf") return { n, type: q.type, prompt: q.prompt, options: ["True", "False"], points: q.points };
  return { n, type: q.type, prompt: q.prompt, points: q.points };
}

// ---------- question bank ----------
export type BankRow = { id: string; programme_slug: string; type: "mcq" | "tf" | "short"; prompt: string; options_json: string | null; answer_json: string; points: number;
  tags_json: string; difficulty: "easy" | "medium" | "hard"; created_by: string; created_at: string; updated_by: string; updated_at: string; archived_at: string | null };
export const DIFFICULTIES = ["easy", "medium", "hard"] as const;
export function bankToQuestion(b: BankRow, points?: number): Question {
  const answer = JSON.parse(b.answer_json) as unknown;
  const p = points ?? b.points;
  if (b.type === "mcq") return { type: "mcq", prompt: b.prompt, options: JSON.parse(b.options_json || "[]") as string[], answer: Number(answer), points: p, bankId: b.id };
  if (b.type === "tf") return { type: "tf", prompt: b.prompt, answer: answer === true, points: p, bankId: b.id };
  return { type: "short", prompt: b.prompt, accepted: Array.isArray(answer) ? (answer as string[]) : [], points: p, bankId: b.id };
}
export const tagsOf = (b: BankRow) => JSON.parse(b.tags_json || "[]") as string[];

// A rule draws `count` questions at random from the programme's bank, optionally only with a tag, a difficulty or a type;
// every drawn question is worth `points`, so every student's paper has the same total.
export type DrawRule = { count: number; points: number; tag?: string | null; difficulty?: "easy" | "medium" | "hard" | null; type?: "mcq" | "tf" | "short" | null };
export const matches = (b: BankRow, r: DrawRule) => !b.archived_at && (!r.tag || tagsOf(b).some((t) => t.toLowerCase() === r.tag!.toLowerCase())) && (!r.difficulty || b.difficulty === r.difficulty) && (!r.type || b.type === r.type);
const randomIndex = (n: number) => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; };
// One paper's random questions. Rules are filled most-constrained first (the rule with the fewest matching questions),
// and an unlucky draw (an earlier rule took questions a later one needed) is retried, so every student gets exactly the
// number asked for. null when the bank cannot satisfy the rules together.
export function draw(bank: BankRow[], rules: DrawRule[], exclude: Set<string>, pick = randomIndex, tries = 25): Question[] | null {
  const order = rules.map((r, i) => ({ r, i, size: bank.filter((b) => matches(b, r) && !exclude.has(b.id)).length })).sort((x, y) => x.size - y.size || x.i - y.i);
  for (let t = 0; t < tries; t++) {
    const used = new Set(exclude);
    const byRule: Question[][] = rules.map(() => []);
    let short = false;
    for (const { r, i } of order) {
      const pool = bank.filter((b) => matches(b, r) && !used.has(b.id));
      if (pool.length < r.count) { short = true; break; }
      for (let k = 0; k < r.count; k++) {
        const [b] = pool.splice(pick(pool.length), 1);
        used.add(b.id);
        byRule[i].push(bankToQuestion(b, r.points));
      }
    }
    if (!short) return byRule.flat();
  }
  return null;
}
export function drawShortfall(bank: BankRow[], rules: DrawRule[], exclude: Set<string>): string | null {
  for (const [i, r] of rules.entries()) {
    const n = bank.filter((b) => matches(b, r) && !exclude.has(b.id)).length;
    if (n < r.count) return `Random selection ${i + 1}: the question bank has ${n} matching question${n === 1 ? "" : "s"}, but ${r.count} ${r.count === 1 ? "is" : "are"} needed.`;
  }
  return draw(bank, rules, exclude) ? null : "The random selections overlap and the question bank cannot fill them all at once. Add questions or ask for fewer.";
}

// ---------- the weighted grade ----------
// One student on one enrolment: every marked piece of work as a percentage, grouped by category. Each category's
// average counts for its weight; while a category has no marked work yet, the grade so far is worked out from the
// categories that do (so it is not dragged down by exams that have not happened). Missed work is not marked, so it does
// not count here; it shows in the engagement alerts instead.
export type GradedItem = { category: Category; pct: number };
export function weightedGrade(items: GradedItem[], weights: Record<Category, number>) {
  const categories = CATEGORIES.map((c) => {
    const xs = items.filter((i) => i.category === c);
    return { category: c, label: CATEGORY_LABEL[c], weight: weights[c], count: xs.length, averagePct: xs.length ? Math.round((xs.reduce((s, x) => s + x.pct, 0) / xs.length) * 10) / 10 : null };
  });
  const counted = categories.filter((c) => c.averagePct !== null && c.weight > 0);
  const w = counted.reduce((s, c) => s + c.weight, 0);
  return {
    categories,
    gradeSoFarPct: w ? Math.round((counted.reduce((s, c) => s + c.weight * c.averagePct!, 0) / w) * 10) / 10 : null,
    weightCovered: w,
  };
}
// Work set before Prompt 12 has no category: assignments count as assignments, quizzes and assessments as weekly tests.
export const categoryOf = (form: "quiz" | "assignment", category: string | null | undefined): Category =>
  (CATEGORIES as readonly string[]).includes(category ?? "") ? (category as Category) : form === "assignment" ? "assignment" : "weekly_test";
