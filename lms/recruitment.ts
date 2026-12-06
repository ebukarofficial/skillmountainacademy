// Careers and recruitment rules (pure; no SQL). Migration 0019; plan in docs/RECRUITMENT_PHASE_A_AUDIT_AND_PLAN.md.
// Who may do what (D-R1): recruitment is a CLOSED area. The Owner holds it; everyone else needs an Owner grant
// (recruitment_access: "manager" or "reviewer") and, for a vacancy's records, membership of that vacancy's team.
// Super Administrators and unassigned administrators get nothing implicitly. Interviewers see only their interviews.

export const STATUSES = ["started", "submitted", "awaiting_assessment", "assessment_in_progress", "assessment_completed", "awaiting_review", "shortlisted",
  "interview_invited", "interview_scheduled", "interview_completed", "practical_evaluation", "reference_check", "final_review", "offer_prepared", "offer_issued",
  "offer_accepted", "offer_declined", "hired", "not_selected", "withdrawn", "closed", "info_requested"] as const;
export type AppStatus = (typeof STATUSES)[number];
export type Access = { owner: boolean; role: "manager" | "reviewer" | null };

// Stages staff may set by hand. "Offer prepared" follows a hire recommendation and "offer sent" (offer_issued) an
// Owner-approved hiring decision (both enforced in the route). Reviewers (HR) work up to the interview, demonstration
// and reference stages and may ask the applicant for more information; managers and the Owner cover the rest.
const REVIEWER_TARGETS: AppStatus[] = ["awaiting_review", "shortlisted", "interview_invited", "interview_scheduled", "interview_completed", "practical_evaluation", "reference_check", "info_requested"];
const MANAGER_TARGETS: AppStatus[] = [...REVIEWER_TARGETS, "final_review", "offer_accepted", "offer_declined", "hired", "not_selected", "closed"];
export const TERMINAL: AppStatus[] = ["hired", "withdrawn"];
export const NEEDS_REASON: AppStatus[] = ["not_selected", "closed", "info_requested", "offer_declined"];
// Stages from which a request for more information makes sense (before shortlisting decisions are recorded).
const INFO_FROM: AppStatus[] = ["submitted", "awaiting_assessment", "assessment_completed", "awaiting_review", "shortlisted"];
export function stageRefusal(a: Access, from: AppStatus, to: AppStatus): string | null {
  if (TERMINAL.includes(from)) return "This application is final and cannot be moved.";
  if (from === "started") return "The applicant has not submitted this application yet.";
  if (from === to) return "The application is already at that stage.";
  const allowed = a.owner || a.role === "manager" ? MANAGER_TARGETS : a.role === "reviewer" ? REVIEWER_TARGETS : [];
  if (to === "offer_issued") return "An offer is sent only when the Owner approves a hiring decision.";
  if (to === "offer_prepared") return "An offer is prepared by recommending the candidate for hire.";
  if (!allowed.includes(to)) return "Your recruitment role cannot set this stage.";
  if (to === "info_requested" && !INFO_FROM.includes(from)) return "More information can be requested only before interviews start.";
  if (to === "offer_declined" && from !== "offer_issued") return "Only a sent offer can be recorded as declined.";
  if (from === "info_requested" && to !== "not_selected" && to !== "closed") return "Wait for the applicant to send the information (or close the application).";
  if (from === "offer_prepared") return "This candidate awaits the Owner's hiring decision.";
  return null;
}
// Staff names for each stage, following the institution's recruitment workflow.
export const STAFF_LABEL: Record<AppStatus, string> = {
  started: "Not submitted", submitted: "Application received", awaiting_assessment: "AI assessment pending", assessment_in_progress: "Assessment in progress",
  assessment_completed: "AI assessment completed", awaiting_review: "Awaiting human review", shortlisted: "Shortlisted", interview_invited: "Interview invited",
  interview_scheduled: "Interview scheduled", interview_completed: "First interview completed", practical_evaluation: "Technical or teaching demonstration",
  reference_check: "Reference verification", final_review: "Final interview", offer_prepared: "Offer prepared", offer_issued: "Offer sent", offer_accepted: "Offer accepted",
  offer_declined: "Offer declined", hired: "Hired", not_selected: "Unsuccessful", withdrawn: "Withdrawn", closed: "Closed", info_requested: "Additional information requested",
};

// What the applicant sees: plain stage names, never scores, rankings or internal notes.
export const APPLICANT_LABEL: Record<AppStatus, string> = {
  started: "Not submitted yet", submitted: "Received", awaiting_assessment: "Assessment to complete", assessment_in_progress: "Assessment in progress",
  assessment_completed: "Under review", awaiting_review: "Under review", shortlisted: "Under review", interview_invited: "Interview invitation", interview_scheduled: "Interview scheduled",
  interview_completed: "Interview completed", practical_evaluation: "Practical evaluation", reference_check: "Reference checks", final_review: "Final interview",
  offer_prepared: "Under review", offer_issued: "Offer issued", offer_accepted: "Offer accepted", offer_declined: "Offer declined", hired: "Hired", not_selected: "Unsuccessful",
  withdrawn: "Withdrawn", closed: "Closed", info_requested: "More information needed from you",
};

// ---------- vacancies ----------
export type VacancyState = { status: string; opens_at: string | null; closes_at: string | null };
export const isOpen = (v: VacancyState, now = Date.now()) =>
  v.status === "published" && (!v.opens_at || Date.parse(v.opens_at) <= now) && (!v.closes_at || Date.parse(v.closes_at) > now);
export const openness = (v: VacancyState, now = Date.now()) =>
  !isOpen(v, now) ? "closed" : v.closes_at && Date.parse(v.closes_at) - now < 7 * 86400_000 ? "closing_soon" : "open";
export const VACANCY_ACTIONS = { publish: ["draft", "paused"], pause: ["published"], close: ["draft", "published", "paused"], reopen: ["closed", "archived"], archive: ["closed"] } as const;
export const VACANCY_TARGET = { publish: "published", pause: "paused", close: "closed", reopen: "draft", archive: "archived" } as const;
export const CATEGORIES = ["academic", "institutional", "technology", "general"] as const;

// ---------- rubric, scoring, ranking ----------
export type Competency = { key: string; label: string; weight: number };
export type ItemScore = { itemId: string; competency: string; points: number | null; max: number; evidence: string[]; note: string; flag?: string };
export function rubricProblems(rubric: Competency[], items: { competency: string; kind: string; answer_key?: string | null; options_json?: string | null }[]): string[] {
  const p: string[] = [];
  if (!rubric.length) p.push("Add at least one competency.");
  const keys = new Set(rubric.map((r) => r.key));
  if (keys.size !== rubric.length) p.push("Competency keys must be unique.");
  const total = rubric.reduce((s, r) => s + r.weight, 0);
  if (rubric.some((r) => !Number.isInteger(r.weight) || r.weight < 1)) p.push("Each weight must be a whole number of at least 1.");
  if (total !== 100) p.push(`Competency weights must total 100 (now ${total}).`);
  if (!items.length) p.push("Add at least one question or task.");
  for (const r of rubric) if (!items.some((i) => i.competency === r.key)) p.push(`No question assesses "${r.label}".`);
  for (const i of items) {
    if (!keys.has(i.competency)) p.push("Every question must assess one of the rubric's competencies.");
    if (i.kind === "mcq") {
      const opts: string[] = (() => { try { return JSON.parse(i.options_json || "[]"); } catch { return []; } })();
      if (opts.length < 2 || !i.answer_key || !opts.includes(i.answer_key)) p.push("Each multiple-choice question needs at least two options and a correct answer among them.");
    }
  }
  return [...new Set(p)];
}
// Weighted, deterministic. A competency with no scorable item is null and the result needs human review.
export function combine(rubric: Competency[], items: ItemScore[]) {
  const competencies: Record<string, number | null> = {};
  let overall = 0, complete = true;
  for (const r of rubric) {
    const mine = items.filter((i) => i.competency === r.key && i.points !== null);
    const max = mine.reduce((s, i) => s + i.max, 0);
    const pct = max ? Math.round((mine.reduce((s, i) => s + (i.points ?? 0), 0) / max) * 1000) / 10 : null;
    competencies[r.key] = pct;
    if (pct === null) complete = false; else overall += (pct * r.weight) / 100;
  }
  return { competencies, overall: complete ? Math.round(overall * 10) / 10 : null };
}
// Ranking for ONE vacancy and ONE assessment version: overall score, then the competencies from the highest weight
// down (transparent tie-break); rows still equal on every figure share a rank and are marked tied.
export type RankRow = { id: string; overall: number; competencies: Record<string, number | null> };
export function rank<T extends RankRow>(rows: T[], rubric: Competency[]): (T & { rank: number; tied: boolean })[] {
  const order = [...rubric].sort((a, b) => b.weight - a.weight || a.key.localeCompare(b.key)).map((r) => r.key);
  const key = (r: RankRow) => [r.overall, ...order.map((k) => r.competencies[k] ?? -1)];
  const cmp = (a: RankRow, b: RankRow) => { const x = key(a), y = key(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i]; return 0; };
  const sorted = [...rows].sort((a, b) => cmp(a, b) || a.id.localeCompare(b.id));
  return sorted.map((r, i) => {
    let first = i;
    while (first > 0 && cmp(sorted[first - 1], r) === 0) first--;
    const tied = (i > 0 && cmp(sorted[i - 1], r) === 0) || (i < sorted.length - 1 && cmp(sorted[i + 1], r) === 0);
    return { ...r, rank: first + 1, tied };
  });
}
// Multiple-choice and exact short answers are marked in code, never by the AI.
export const autoMark = (answerKey: string, answer: string) => answer.trim().toLowerCase() === answerKey.trim().toLowerCase();

// ---------- AI reply checks (used by recruitment-ai.ts; pure, so they can be tested directly) ----------
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
export function parseJson(text: string): Record<string, unknown> | null {
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { const v = JSON.parse(text.slice(a, b + 1)); return v && typeof v === "object" && !Array.isArray(v) ? v : null; } catch { return null; }
}
// Turns one model reply into a checked item score. Exported for tests.
export function checkReply(item: { id: string; competency: string; max_points: number }, answer: string, reply: string | null): ItemScore {
  const base = { itemId: item.id, competency: item.competency, max: item.max_points };
  const j = reply ? parseJson(reply) : null;
  if (!j || typeof j.score !== "number" || !Number.isFinite(j.score)) return { ...base, points: null, evidence: [], note: "The AI reply could not be read.", flag: "unreadable" };
  const flags: string[] = [];
  if (j.score < 0 || j.score > item.max_points || !Number.isInteger(j.score)) flags.push("out_of_range");
  const points = Math.max(0, Math.min(item.max_points, Math.round(j.score)));
  const quotes = (Array.isArray(j.evidence) ? j.evidence : []).map(String).filter((q) => q.trim().length >= 3).slice(0, 3);
  const evidence = quotes.filter((q) => norm(answer).includes(norm(q)));
  if (quotes.length > evidence.length) flags.push("evidence_not_found");
  if (points > 0 && !evidence.length) flags.push("no_evidence");
  if (typeof j.confidence === "number" && j.confidence < 0.5) flags.push("low_confidence");
  if (j.injection === true || /ignore (all|the|previous)|full marks|system prompt|you are now/i.test(answer)) flags.push("possible_injection");
  return { ...base, points, evidence, note: [j.strengths, j.gaps].filter(Boolean).map(String).join(" ").slice(0, 600), flag: flags.join(",") || undefined };
}

export const newRef = () => `SMA-CAR-${new Date().getUTCFullYear()}-${Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 32]).join("")}`;
