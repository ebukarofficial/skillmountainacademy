// The editable website copy as the Worker sees it (Prompt 06): the FAQ and the admissions steps. Saved values live in
// app_settings (lib/site-copy.ts SETTING_KEY); anything not saved, unreadable or invalid falls back to the seed copy.
// Read by GET /api/site-content (the build-time export and the admin preview) and by the admissions assistant.
import { SEED_FAQ_GROUPS } from "../../lib/config.ts";
import { cleanFaq, cleanSteps, SEED_ADMISSION_STEPS, SETTING_KEY, type AdmissionStep, type FaqGroup } from "../../lib/site-copy.ts";
import { getSetting } from "./lms/data/engagement";

export type SiteContent = {
  faq: FaqGroup[]; admissionSteps: AdmissionStep[];
  source: { faq: "database" | "default"; admissionSteps: "database" | "default" };
};

const TTL_MS = 60_000;
let memo: { at: number; value: SiteContent } | null = null;
export const invalidateSiteContent = () => { memo = null; };

export async function siteContent(db: D1Database | undefined, now = Date.now()): Promise<SiteContent> {
  if (memo && now - memo.at < TTL_MS) return memo.value;
  const [faqRaw, stepsRaw] = db ? await Promise.all([getSetting<unknown>(db, SETTING_KEY.faq), getSetting<unknown>(db, SETTING_KEY.admission_steps)]).catch(() => [null, null]) : [null, null];
  const faq = faqRaw == null ? null : cleanFaq(faqRaw);
  const steps = stepsRaw == null ? null : cleanSteps(stepsRaw);
  const value: SiteContent = {
    faq: faq?.ok ? faq.value : SEED_FAQ_GROUPS,
    admissionSteps: steps?.ok ? steps.value : SEED_ADMISSION_STEPS,
    source: { faq: faq?.ok ? "database" : "default", admissionSteps: steps?.ok ? "database" : "default" },
  };
  memo = { at: now, value };
  return value;
}
