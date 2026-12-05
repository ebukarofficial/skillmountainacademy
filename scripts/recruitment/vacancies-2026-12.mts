// The 21 instructor vacancies approved by the Owner on 5 Dec 2026, with their version 1 assessments.
// OWNER DECISION (recorded in HANDOVER and in the audit log by the migration): Ebuka Pascal Solomon, the Owner,
// approved publishing all 21 instructor vacancies with complete assessments so applicants can apply immediately.
// Assessments may be refined later; a change creates a new assessment version that applies only to new applications.
// Decisions used: part-time contract, remote, closing 31 January 2027 (end of the day, Lagos time), 2 positions each,
// objective test limited to 20 minutes.
import type { Essay, RoleSeed } from "./vacancy-types.mts";
import { SCHOOL1 } from "./school1-ai.mts";
import { SCHOOL2 } from "./school2-software.mts";
import { SCHOOL3 } from "./school3-cloud.mts";
import { SCHOOL4 } from "./school4-data.mts";
import { SCHOOL5 } from "./school5-creative.mts";
import { SCHOOL6 } from "./school6-business.mts";

export const ROLES: RoleSeed[] = [...SCHOOL1, ...SCHOOL2, ...SCHOOL3, ...SCHOOL4, ...SCHOOL5, ...SCHOOL6];

export const DECISIONS = {
  approvedBy: "Ebuka Pascal Solomon (Owner)",
  approvedOn: "2026-12-05",
  at: "2026-12-05T12:00:00.000Z",
  employmentType: "part_time",            // "part-time contract" (the type filter has no combined value; the summary says contract)
  arrangement: "remote",
  experience: "mid",
  closesAt: "2027-01-31T22:59:59.000Z",   // 23:59:59 on 31 January 2027 in Lagos (UTC+1)
  positions: 2,
  objectiveMinutes: 20,                   // the objective (multiple-choice) section, enforced on the server
  overallMinutes: 180,                    // the whole assessment once started (written answers and essays included)
  passMark: 60,
} as const;

// Word limits. Written knowledge answers are short; essays are longer.
export const WORDS = { written: 200, standardEssay: 250, roleEssay: 300 } as const;
export const POINTS = { mcq: 2, written: 10, essay: 10 } as const;

// The standard essays every instructor applicant writes (competency in brackets).
export const STANDARD_ESSAYS: Essay[] = [
  ["Describe your approach to teaching adults one-on-one online. How do you find out what a learner already knows, adapt when they struggle, and keep them motivated through a demanding programme? Give a real example. (Up to 250 words.)",
    "Look for: diagnosing prior knowledge, adapting pace and method, checking understanding, building motivation and accountability, and a concrete, believable example. Generic statements without an example score low."],
  ["How do you check that a learner can really do the work, not just describe it? Describe one practical assessment you have designed or would design for your subject, and how you give feedback on it. (Up to 250 words.)",
    "Look for: an authentic practical task, clear criteria, evidence of performance rather than recall, timely and specific feedback, and a chance to improve."],
  ["Tell us about a time you received critical feedback on your work or teaching, or had to handle a difficult situation with a learner or colleague. What did you do, and what changed afterwards? (Up to 250 words.)",
    "Look for: a specific situation, ownership, professional and respectful conduct, clear actions, and reflection with a lasting change. Blaming others or no real example scores low."],
];
export const STANDARD_COMPETENCY = ["teaching", "teaching", "professional"] as const;

export const rubricFor = (r: RoleSeed) => [
  { key: "knowledge", label: `Subject knowledge: ${r.area} (objective test)`, weight: 30 },
  { key: "applied", label: `Applied expertise in ${r.area} (written questions)`, weight: 30 },
  { key: "teaching", label: "Teaching ability (essays)", weight: 30 },
  { key: "professional", label: "Communication and professional conduct", weight: 10 },
];

const COMMON_DUTIES = [
  "Teach assigned learners one-on-one online, live, following the programme's curriculum and each learner's plan.",
  "Prepare sessions, set practical tasks and give timely, specific feedback on learners' work.",
  "Record attendance, progress and grades in the Academy's learning platform.",
  "Communicate professionally with learners and the academic team, and raise concerns early.",
];
const COMMON_SKILLS = ["Clear spoken and written English", "Reliable internet, a computer, a webcam and a headset for live online teaching"];
export const EDUCATION = ["A degree or recognised professional certification in a relevant field, or equivalent professional experience", "Teaching, training or mentoring experience is strongly preferred"];
export const SELECTION_STAGES = ["Online application", "Role assessment (objective test, written questions and essays)", "Human review", "Interview", "Teaching demonstration", "References and offer"];

export function vacancyFields(r: RoleSeed) {
  return {
    description: `${r.summary} This is a part-time, remote contract with Skill Mountain Academy's ${schoolName(r.school)}. Teaching is live and one-on-one through the Academy's learning platform and Google Meet, at agreed weekly times. ${r.planned ? `This role teaches ${r.planned}.` : ""}`.trim(),
    responsibilities: [...r.duties, ...COMMON_DUTIES],
    education: EDUCATION,
    skillsRequired: [...r.skills, ...COMMON_SKILLS],
    skillsDesirable: r.desirable,
    interviewStages: SELECTION_STAGES,
    summary: `${r.summary} Part-time contract, remote.`,
  };
}

export const SCHOOLS: Record<string, string> = {
  "ai-systems": "School of AI & Intelligent Systems", "software-engineering": "School of Software Engineering & Computing",
  "cloud-infrastructure": "School of Cloud, DevOps & Digital Infrastructure", "data-science": "School of Data Science & Analytics",
  "creative-technology": "School of Creative Technology & Digital Media", "business-operations": "School of Business, Management & Remote Operations",
};
export const schoolName = (s: string) => SCHOOLS[s] ?? s;

export type SeedItem = { id: string; position: number; section: "written" | "objective" | "essay"; kind: "mcq" | "written" | "scenario"; competency: string; prompt: string;
  options: string[] | null; answer: string | null; points: number; guide: string | null; words: number | null };
const pad = (n: number) => String(n).padStart(2, "0");
export const ids = (r: RoleSeed) => ({ vacancy: `vac-2026-12-${pad(r.n)}`, seedKey: `instructor-2026-12-${pad(r.n)}`, assessment: `asm-2026-12-${pad(r.n)}-v1` });

// Deterministic Fisher-Yates shuffle seeded from a string (FNV-1a hash, then a small LCG).
export function shuffle<T>(xs: T[], seed: string): T[] {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  for (let i = xs.length - 1; i > 0; i--) {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
    const k = h % (i + 1);
    [xs[i], xs[k]] = [xs[k], xs[i]];
  }
  return xs;
}

// Every item of a role's assessment, in the order the applicant sees them.
export function itemsFor(r: RoleSeed): SeedItem[] {
  const base = ids(r).assessment;
  const out: SeedItem[] = [];
  const add = (x: Omit<SeedItem, "id" | "position">) => out.push({ ...x, id: `${base}-${pad(out.length + 1)}`, position: out.length + 1 });
  for (const [prompt, guide] of r.written) add({ section: "written", kind: "written", competency: "applied", prompt: `${prompt} (Up to ${WORDS.written} words.)`, options: null, answer: null, points: POINTS.written, guide, words: WORDS.written });
  r.mcq.forEach(([prompt, options, correct], j) => {
    // The options are stored in a fixed, shuffled order (the same on every build), so the correct answer's position
    // carries no pattern; the answer key is the option's text.
    const shuffled = shuffle([...options], `${r.slug}:${j}`);
    add({ section: "objective", kind: "mcq", competency: "knowledge", prompt, options: shuffled, answer: options[correct], points: POINTS.mcq, guide: null, words: null });
  });
  STANDARD_ESSAYS.forEach(([prompt, guide], i) => add({ section: "essay", kind: "written", competency: STANDARD_COMPETENCY[i], prompt, options: null, answer: null, points: POINTS.essay, guide, words: WORDS.standardEssay }));
  for (const [prompt, guide] of r.essays) add({ section: "essay", kind: "scenario", competency: "teaching", prompt, options: null, answer: null, points: POINTS.essay, guide, words: WORDS.roleEssay });
  return out;
}

// Structural checks used by the generator and the tests. Returns the problems found (empty when all is well).
export function problems(): string[] {
  const p: string[] = [];
  if (ROLES.length !== 21) p.push(`expected 21 roles, found ${ROLES.length}`);
  const slugs = new Set<string>();
  ROLES.forEach((r, i) => {
    if (r.n !== i + 1) p.push(`${r.slug}: number ${r.n} out of order`);
    if (slugs.has(r.slug)) p.push(`${r.slug}: duplicate slug`); slugs.add(r.slug);
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(r.slug) || r.slug.length > 80) p.push(`${r.slug}: bad slug`);
    if (!SCHOOLS[r.school]) p.push(`${r.slug}: unknown school ${r.school}`);
    if (!r.programmes.length && !r.planned) p.push(`${r.slug}: needs a programme or a planned specialisation`);
    if (r.written.length !== 4) p.push(`${r.slug}: needs 4 written questions`);
    if (r.mcq.length !== 15) p.push(`${r.slug}: needs 15 objective questions, has ${r.mcq.length}`);
    if (r.essays.length !== 2) p.push(`${r.slug}: needs 2 role essays`);
    r.mcq.forEach(([q, opts, c], j) => {
      if (opts.length !== 4) p.push(`${r.slug} q${j + 1}: needs 4 options`);
      if (new Set(opts.map((o) => o.trim().toLowerCase())).size !== opts.length) p.push(`${r.slug} q${j + 1}: options must differ`);
      if (!(c >= 0 && c < opts.length)) p.push(`${r.slug} q${j + 1}: correct answer out of range`);
      if (!q.trim()) p.push(`${r.slug} q${j + 1}: empty question`);
    });
    const text = JSON.stringify(r);
    if (/\b(TODO|TBD|lorem|ipsum|placeholder text|FIXME)\b/i.test(text)) p.push(`${r.slug}: contains placeholder text`);
    const rub = rubricFor(r);
    if (rub.reduce((s, x) => s + x.weight, 0) !== 100) p.push(`${r.slug}: rubric weights must total 100`);
    for (const k of rub) if (!itemsFor(r).some((i) => i.competency === k.key)) p.push(`${r.slug}: nothing assesses ${k.key}`);
  });
  return p;
}
