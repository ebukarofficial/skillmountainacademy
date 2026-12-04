// Editable website copy (Prompt 06): the FAQ ("Before you apply") and the admissions steps ("How admission works").
// Pure: no imports, so the Worker, the build-time export and the website all share the same types, limits and checks.
//
// The database (app_settings, keys below) is the source of truth once an administrator saves a change in Admin >
// Website content. The website is static, so the pages show the saved copy after the next build and deployment
// (scripts/site-content-export.mts runs before every build). The defaults here are only the seed for a fresh database.

export type FaqGroup = { title: string; items: [string, string][] };
export type AdmissionStep = [string, string];
export type SiteCopyKey = "faq" | "admission_steps";
export const SITE_COPY_KEYS: SiteCopyKey[] = ["faq", "admission_steps"];
export const SETTING_KEY: Record<SiteCopyKey, string> = { faq: "site_content.faq", admission_steps: "site_content.admission_steps" };

export const LIMITS = {
  faq: { groups: [1, 8], groupTitle: 80, items: [1, 12], question: 200, answer: 1200 },
  steps: { items: [3, 12], title: 80, text: 600 },
} as const;

// The admissions page's nine steps, as they were in app/admissions/page.tsx before they became editable.
export const SEED_ADMISSION_STEPS: AdmissionStep[] = [
  ["Admission availability", "Each programme admits students in periods, and only while a verified instructor is available to teach them. The current status is shown above and on each programme page."],
  ["Requirements", "Most programmes begin at beginner level; each programme page states its level and who it suits. You need a computer and a reliable internet connection. Learners under 18 apply with a parent or guardian."],
  ["Choosing a programme", "Read the programme page: the discipline, curriculum, duration, weekly commitment, internship and investment. Admissions can advise if you are unsure."],
  ["Application", "Complete the admission form on the programme page. It asks for your details, country of residence and learning background."],
  ["Payment", "Pay on the same page, online with Paystack or by bank transfer. The fee is shown in the currency of your country of residence and charged in naira."],
  ["Confirmation", "Once your payment is verified, you receive your registration number and admission confirmation by email."],
  ["Onboarding", "A separate email gives you access to your learning space, where your programme, materials and weekly checklist are waiting."],
  ["Instructor allocation", "The Academy assigns your instructor and confirms your fixed weekly session time."],
  ["First session", "You join your first live session from your learning space, and your programme begins."],
];

// Words the Academy must never publish: no promise of a job, of being placed in work, of a guarantee or of income.
// Checked on every save.
const FORBIDDEN = /\b(guarantee[ds]?|job\s+placements?|placement\s+guarantee|get\s+hired|earn\s+(up\s+to|over|more\s+than)|income\s+of|salary\s+of|six[- ]figure|100%\s+jobs?)\b/i;
// Plain text only: no markup or links that could run in the page.
const UNSAFE = /[<>]|javascript:|data:text/i;

type Result<T> = { ok: true; value: T } | { ok: false; errors: string[] };

const text = (v: unknown, label: string, max: number, errors: string[]): string => {
  if (typeof v !== "string" || !v.trim()) { errors.push(`${label} is required.`); return ""; }
  const t = v.replace(/\s+/g, " ").trim();
  if (t.length > max) errors.push(`${label} must be at most ${max} characters.`);
  if (UNSAFE.test(t)) errors.push(`${label} must be plain text (no HTML or links).`);
  if (FORBIDDEN.test(t)) errors.push(`${label} must not promise jobs, placement, guarantees or income.`);
  return t;
};

export function cleanFaq(v: unknown): Result<FaqGroup[]> {
  const errors: string[] = [];
  const L = LIMITS.faq;
  if (!Array.isArray(v) || v.length < L.groups[0] || v.length > L.groups[1]) return { ok: false, errors: [`The FAQ needs ${L.groups[0]} to ${L.groups[1]} groups.`] };
  const groups = v.map((g, gi): FaqGroup => {
    const o = (g && typeof g === "object" ? g : {}) as { title?: unknown; items?: unknown };
    const title = text(o.title, `Group ${gi + 1} title`, L.groupTitle, errors);
    if (!Array.isArray(o.items) || o.items.length < L.items[0] || o.items.length > L.items[1]) { errors.push(`Group ${gi + 1} needs ${L.items[0]} to ${L.items[1]} questions.`); return { title, items: [] }; }
    const items = o.items.map((it, ii): [string, string] => {
      const pair = Array.isArray(it) ? it : [(it as { q?: unknown })?.q, (it as { a?: unknown })?.a];
      return [text(pair[0], `Group ${gi + 1}, question ${ii + 1}`, L.question, errors), text(pair[1], `Group ${gi + 1}, answer ${ii + 1}`, L.answer, errors)];
    });
    return { title, items };
  });
  return errors.length ? { ok: false, errors: [...new Set(errors)].slice(0, 10) } : { ok: true, value: groups };
}

export function cleanSteps(v: unknown): Result<AdmissionStep[]> {
  const errors: string[] = [];
  const L = LIMITS.steps;
  if (!Array.isArray(v) || v.length < L.items[0] || v.length > L.items[1]) return { ok: false, errors: [`Admissions need ${L.items[0]} to ${L.items[1]} steps.`] };
  const steps = v.map((s, i): AdmissionStep => {
    const pair = Array.isArray(s) ? s : [(s as { title?: unknown })?.title, (s as { text?: unknown })?.text];
    return [text(pair[0], `Step ${i + 1} title`, L.title, errors), text(pair[1], `Step ${i + 1} text`, L.text, errors)];
  });
  return errors.length ? { ok: false, errors: [...new Set(errors)].slice(0, 10) } : { ok: true, value: steps };
}

export const cleanCopy = (key: SiteCopyKey, v: unknown) => (key === "faq" ? cleanFaq(v) : cleanSteps(v));
