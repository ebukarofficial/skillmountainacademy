// Build-time export of the website copy edited in Admin > Website content (Prompt 06): the FAQ and the admissions steps.
// Runs before every build (prebuild), after the catalogue export, in the same way: fetches GET <site>/api/site-content,
// validates it with the same rules the Worker uses (lib/site-copy.ts), and writes lib/site-content.published.ts.
// It NEVER fails the build: if the address cannot be reached or sends anything that does not validate, the file is left
// as it is (the website then uses the last exported copy, or the seed copy).
//
//   SMA_CATALOGUE_EXPORT=off     skip (the same switch as the catalogue export; keeps the current file)
//   SMA_CATALOGUE_URL=https://…  read from another deployment (for example staging); must be https
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { SITE_URL } from "../lib/config.ts";
import { cleanFaq, cleanSteps, type AdmissionStep, type FaqGroup } from "../lib/site-copy.ts";

const OUT = join(fileURLToPath(import.meta.url), "..", "..", "lib", "site-content.published.ts");
export type Published = { faq: FaqGroup[] | null; admissionSteps: AdmissionStep[] | null };

// Only copy that was really saved in the database (source "database") and that passes the checks is exported.
export function fromResponse(j: unknown): Published {
  const o = (j ?? {}) as { ok?: unknown; faq?: unknown; admissionSteps?: unknown; source?: { faq?: unknown; admissionSteps?: unknown } };
  if (o.ok !== true || !o.source) throw new Error("envelope");
  const faq = o.source.faq === "database" ? cleanFaq(o.faq) : null;
  const steps = o.source.admissionSteps === "database" ? cleanSteps(o.admissionSteps) : null;
  if (faq && !faq.ok) throw new Error(`faq: ${faq.errors[0]}`);
  if (steps && !steps.ok) throw new Error(`admission steps: ${steps.errors[0]}`);
  return { faq: faq?.ok ? faq.value : null, admissionSteps: steps?.ok ? steps.value : null };
}

export const render = (p: Published) => `// GENERATED at build time by scripts/site-content-export.mts from the copy saved in Admin > Website content (the
// database). A field left null means nothing was saved there (or the export could not reach the database), and the
// website uses the seed copy in lib/config.ts / lib/site-copy.ts. Do not edit by hand.
import type { AdmissionStep, FaqGroup } from "./site-copy.ts";

export const PUBLISHED_SITE_CONTENT: { faq: FaqGroup[] | null; admissionSteps: AdmissionStep[] | null } = ${JSON.stringify(p, null, 2)};
`;

async function main() {
  if (process.env.SMA_CATALOGUE_EXPORT === "off") return console.log("site content export: skipped (SMA_CATALOGUE_EXPORT=off); using lib/site-content.published.ts as it is.");
  const base = process.env.SMA_CATALOGUE_URL || SITE_URL;
  if (!/^https:\/\/[a-z0-9.-]+(\/|$)/i.test(base)) return console.warn("site content export: SMA_CATALOGUE_URL must be an https address; using the current file.");
  const url = `${base.replace(/\/+$/, "")}/api/site-content`;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { accept: "application/json" } });
    if (!r.ok) return console.warn(`site content export: ${url} answered ${r.status}; using the current file.`);
    const p = fromResponse(await r.json());
    writeFileSync(OUT, render(p));
    console.log(`site content export: FAQ ${p.faq ? "from the database" : "seed"}, admissions steps ${p.admissionSteps ? "from the database" : "seed"} (${url}).`);
  } catch (e) {
    console.warn(`site content export: ${(e as Error).message}; using the current file.`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
