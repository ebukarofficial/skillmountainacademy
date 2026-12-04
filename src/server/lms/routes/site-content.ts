// Website copy administration (Prompt 06): Admin > Website content.
//
//   GET /api/app/admin/site-content            catalogue read: the FAQ and admissions steps (saved or seed), with who
//                                              changed them and when
//   PUT /api/app/admin/site-content/:key       catalogue write (Academic or Super Administrators, and the owner):
//       {value}    save new copy for "faq" or "admission_steps" (validated: plain text, length limits, no promises of
//                  jobs, placement, guarantees or income)
//       {reset: true}  go back to the seed copy
//
// Every change is in the audit log (what changed, by whom, digests of the old and new copy); the full previous copy is
// kept in a history of the last 10 versions (app_settings site_content.history.<key>). The public pages are static: a saved change shows on
// the website after the next build and deployment (the build reads GET /api/site-content). The admissions assistant
// uses it immediately.
import { ApiError, nowIso } from "../../http";
import { ok, route } from "../api";
import { Repo } from "../../repo";
import { getSetting, putSetting } from "../data/engagement";
import { cleanCopy, SETTING_KEY, SITE_COPY_KEYS, type AdmissionStep, type FaqGroup, type SiteCopyKey } from "../../../../lib/site-copy.ts";
import { invalidateSiteContent, siteContent } from "../../site-content";

const META_KEY = "site_content.meta";
const HISTORY_KEY = (k: SiteCopyKey) => `site_content.history.${k}`;
const HISTORY_KEEP = 10;
type Meta = Partial<Record<SiteCopyKey, { at: string; by: string; byName: string | null }>>;
type Version = { at: string; by: string; value: unknown };

// Every piece of text with a readable label, to list what changed in the audit log (whose entries are size-limited, so
// the full previous copy is kept in a history of the last HISTORY_KEEP versions instead).
function labelled(key: SiteCopyKey, v: unknown): Map<string, string> {
  const m = new Map<string, string>();
  if (key === "faq") (v as FaqGroup[]).forEach((g, gi) => { m.set(`Group ${gi + 1} title`, g.title); g.items.forEach(([q, a], ii) => { m.set(`Group ${gi + 1} question ${ii + 1}`, q); m.set(`Group ${gi + 1} answer ${ii + 1}`, a); }); });
  else (v as AdmissionStep[]).forEach(([t, d], i) => { m.set(`Step ${i + 1} title`, t); m.set(`Step ${i + 1} text`, d); });
  return m;
}
function changes(key: SiteCopyKey, from: unknown, to: unknown) {
  const a = labelled(key, from), b = labelled(key, to);
  const all = [...new Set([...a.keys(), ...b.keys()])];
  const changed = all.filter((k) => a.get(k) !== b.get(k));
  return { changed: changed.slice(0, 25), more: Math.max(0, changed.length - 25), before: a.size, after: b.size };
}
async function digest(v: unknown) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(v)));
  return [...new Uint8Array(h)].slice(0, 8).map((x) => x.toString(16).padStart(2, "0")).join("");
}

route("GET", "/api/app/admin/site-content", ["admin"], async (c) => {
  await new Repo(c.db).limitOrThrow(`site-content-view:${c.user.id}`, 120, 600);
  invalidateSiteContent(); // staff always see what is saved now
  const [content, meta] = await Promise.all([siteContent(c.db), getSetting<Meta>(c.db, META_KEY)]);
  return ok({ ...content, changed: meta ?? {}, note: "Saved changes appear on the public website after the next build and deployment." });
});

route("PUT", "/api/app/admin/site-content/:key", ["admin"], async (c) => {
  const key = c.params.key as SiteCopyKey;
  if (!SITE_COPY_KEYS.includes(key)) throw new ApiError(404, "not_found", "Unknown content.");
  await new Repo(c.db).limitOrThrow(`site-content-edit:${c.user.id}`, 30, 3600);
  const b = await c.body<{ value?: unknown; reset?: unknown }>();
  invalidateSiteContent();
  const before = await siteContent(c.db);
  const field = key === "faq" ? "faq" : "admissionSteps";
  const at = nowIso();
  let value: unknown;
  if (b.reset === true) {
    value = null;
  } else {
    const r = cleanCopy(key, b.value);
    if (!r.ok) throw new ApiError(400, "invalid", r.errors.join(" "));
    value = r.value;
  }
  await putSetting(c.db, SETTING_KEY[key], value, c.user.id, at); // null = back to the seed copy
  const meta = (await getSetting<Meta>(c.db, META_KEY)) ?? {};
  meta[key] = { at, by: c.user.id, byName: c.user.full_name ?? null };
  await putSetting(c.db, META_KEY, meta, c.user.id, at);
  invalidateSiteContent();
  const after = await siteContent(c.db);
  const history = ((await getSetting<Version[]>(c.db, HISTORY_KEY(key))) ?? []).slice(0, HISTORY_KEEP - 1);
  await putSetting(c.db, HISTORY_KEY(key), [{ at, by: c.user.id, value: before[field] }, ...history], c.user.id, at);
  await c.audit("site_content.update", "site_content", key, { reset: b.reset === true, previousSource: before.source[field], newSource: after.source[field],
    ...changes(key, before[field], after[field]), fromDigest: await digest(before[field]), toDigest: await digest(after[field]), previousKeptIn: HISTORY_KEY(key) });
  return ok({ key, value: after[field], source: after.source[field], note: "Saved. The public website shows it after the next build and deployment." });
});
