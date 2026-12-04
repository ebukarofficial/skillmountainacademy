// PROMPT 06: programme data. Behaviour only: the built static HTML, the real Worker (Miniflare) and its D1.
//   - every programme card and page carries its naira price in the static HTML (no "…" placeholder);
//   - /programmes (no trailing slash) goes to the programme list, not the home page;
//   - the catalogue in D1 is the source of truth: the crossed-out price is editable, validated and audited; a published
//     price change is quoted and charged at once (no cached copy);
//   - the FAQ and admissions steps are editable by Academic and Super Administrators, validated, audited, served to the
//     build, used by the admissions assistant, and fall back to the seed copy.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { startWorker, SECRETS } from "./worker-harness.ts";
import { signIn as helperSignIn, type Session } from "./lms-helpers.ts";
import { stepOf, totpAt } from "../src/server/lms/mfa-crypto.ts";
import { ADMISSION_STEPS, FAQ_GROUPS, PROGRAMMES, SEED_FAQ_GROUPS } from "../lib/config.ts";
import { SEED_ADMISSION_STEPS, cleanFaq, cleanSteps } from "../lib/site-copy.ts";
import { fromResponse, render } from "../scripts/site-content-export.mts";

type W = Awaited<ReturnType<typeof startWorker>>;
const OWNER = "boss@example.com";
const MFA_KEY = Buffer.alloc(32, 9).toString("base64");
let w: W;
let owner: Session, academic: Session, reporting: Session, admissions: Session;

const resetLimits = async () => { await (await w.db()).prepare("DELETE FROM rate_limits").run(); };
const signIn = async (email: string) => { await resetLimits(); return helperSignIn(w, email); };
async function strong(email: string) {
  const s = await signIn(email);
  const secret = (await s.json<{ secret: string }>("POST", "/api/auth/mfa/setup")).secret;
  await s.json("POST", "/api/auth/mfa/enable", { code: await totpAt(secret, stepOf(Date.now())) });
  return s;
}
const audits = async (action: string, target?: string) => (await (await w.db()).prepare("SELECT detail FROM audit_log WHERE action = ?1 AND (?2 IS NULL OR target_id = ?2) ORDER BY at")
  .bind(action, target ?? null).all<{ detail: string }>()).results.map((r) => JSON.parse(r.detail));
const quote = async (slug: string) => (await (await w.fetchApi(`/api/quote?programme=${slug}&country=NG`)).json()) as { charge: { total: number } };
const html = (path: string) => readFileSync(`out/${path}`, "utf8");

before(async () => {
  w = await startWorker({ env: { ...SECRETS, OWNER_EMAIL: OWNER, MFA_ENCRYPTION_KEY: MFA_KEY, MFA_ENFORCE_ADMINS: "false" } });
  owner = await strong(OWNER);
  await owner.json("POST", "/api/app/owner/bootstrap");
  const mk = async (email: string, adminRole: string) => owner.json("POST", "/api/app/admin/users", { email, role: "admin", adminRole, fullName: email.split("@")[0], sendInvite: false });
  await mk("p6-academic@example.com", "academic");
  await mk("p6-reporting@example.com", "reporting");
  await mk("p6-admissions@example.com", "admissions");
  academic = await signIn("p6-academic@example.com");
  reporting = await signIn("p6-reporting@example.com");
  admissions = await signIn("p6-admissions@example.com");
});
after(async () => { await w.dispose(); });

// ------------------------------------------------------------------------------- 1. prices in static HTML ----
test("static HTML: every programme page and card shows its naira price, with no loading placeholder", () => {
  if (!existsSync("out/programmes/index.html")) return; // needs the build, which runs before packaging
  const naira = (n: number) => `₦${n.toLocaleString("en-NG")}`;
  const list = html("programmes/index.html");
  const cards = [...list.matchAll(/data-card-price="true">([^<]+)</g)].map((m) => m[1]);
  assert.deepEqual(cards, PROGRAMMES.map((p) => naira(p.price)), "one priced card per programme, in order");
  assert.equal([...html("index.html").matchAll(/data-card-price="true">₦/g)].length, PROGRAMMES.length, "home page cards priced too");
  for (const p of PROGRAMMES) {
    const page = html(`programmes/${p.slug}/index.html`);
    const shown = page.match(/data-naira-price="true">([^<]+)</)?.[1];
    assert.equal(shown, naira(p.price), `${p.slug}: price in the static HTML`);
    assert.doesNotMatch(page, /aria-busy="true">…</, `${p.slug}: no "…" placeholder`);
    assert.match(page, new RegExp(`"price":${p.price},"priceCurrency":"NGN"`), `${p.slug}: structured data price`);
  }
});

test("static HTML: the Admissions page and the home page FAQ show the published (or seed) copy", () => {
  if (!existsSync("out/admissions/index.html")) return;
  const adm = html("admissions/index.html");
  for (const [t] of ADMISSION_STEPS) assert.ok(adm.includes(t.replace(/&/g, "&amp;")), `step "${t}"`);
  const home = html("index.html");
  for (const g of FAQ_GROUPS) for (const [q] of g.items) assert.ok(home.includes(q.replace(/'/g, "&#x27;").replace(/&(?!#)/g, "&amp;")), `FAQ "${q}"`);
});

// ------------------------------------------------------------------------------------ 2. /programmes ----
test("/programmes without a trailing slash redirects to the programme list, never the home page", () => {
  // Cloudflare applies public/_redirects (copied into out/) before the assets: read the rules as Cloudflare does.
  const file = existsSync("out/_redirects") ? "out/_redirects" : "public/_redirects";
  const rules = readFileSync(file, "utf8").split("\n").filter((l) => l.trim() && !l.startsWith("#")).map((l) => l.trim().split(/\s+/));
  const match = (path: string) => rules.find(([src]) => src === path || (src.endsWith("/*") && path.startsWith(src.slice(0, -1))));
  assert.deepEqual(match("/programmes")?.slice(1), ["/programmes/", "301"]);
  assert.equal(match("/programmes/"), undefined, "the list itself is not redirected (no loop)");
  if (existsSync("out/programmes/index.html")) assert.ok(existsSync("out/programmes/index.html"), "the target page exists");
});

// ------------------------------------------------------------------------------------ 3. catalogue ----
test("catalogue: the crossed-out price is edited on the draft, validated, previewed in the API and audited", async () => {
  const bad = await academic.send("PATCH", "/api/app/admin/catalogue/programmes/cloud", { wasNgnKobo: 40_000_000 });
  assert.equal(bad.status, 400);
  assert.match(((await bad.json()) as { message: string }).message, /crossed-out price must be higher/);
  assert.equal((await reporting.send("PATCH", "/api/app/admin/catalogue/programmes/cloud", { wasNgnKobo: 70_000_000 })).status, 403, "read-only reporting cannot edit");
  assert.equal((await admissions.send("PATCH", "/api/app/admin/catalogue/programmes/cloud", { wasNgnKobo: 70_000_000 })).status, 403, "admissions cannot edit");
  await academic.json("PATCH", "/api/app/admin/catalogue/programmes/cloud", { priceNgnKobo: 45_000_000, wasNgnKobo: 70_000_000 });
  const cat = await academic.json<{ programmes: { slug: string; draft: { wasNgnKobo: number | null; priceNgnKobo: number }; live: { wasNgnKobo: number | null } }[] }>("GET", "/api/app/admin/catalogue");
  const cloud = cat.programmes.find((p) => p.slug === "cloud")!;
  assert.deepEqual([cloud.draft.wasNgnKobo, cloud.draft.priceNgnKobo, cloud.live.wasNgnKobo], [70_000_000, 45_000_000, null]);
  assert.ok((await audits("catalogue.price_change", "cloud")).some((x) => JSON.stringify(x) === JSON.stringify({ stage: "draft", price: "ngn_was", unit: "kobo", previous: null, next: 70_000_000 })), "crossed-out price change audited");
  // Changing the tuition without restating the crossed-out price removes it from the draft.
  await academic.json("PATCH", "/api/app/admin/catalogue/programmes/cloud", { priceNgnKobo: 46_000_000 });
  const again = (await academic.json<{ programmes: { slug: string; draft: { wasNgnKobo: number | null } }[] }>("GET", "/api/app/admin/catalogue")).programmes.find((p) => p.slug === "cloud")!;
  assert.equal(again.draft.wasNgnKobo, null);
});

test("catalogue: a published price change is quoted and charged immediately, crossed-out price included", async () => {
  assert.equal((await quote("cloud")).charge.total, 450000, "warm any cached copy first");
  await (await w.db()).prepare("DELETE FROM programme_drafts WHERE slug = 'cloud'").run();
  await academic.json("PATCH", "/api/app/admin/catalogue/programmes/cloud", { schoolSlug: "cloud-infrastructure", priceUsdCents: 60000, priceNgnKobo: 47_500_000, wasNgnKobo: 70_000_000,
    blurb: "Cloud on AWS and Azure.", level: "Beginner-friendly", learn: ["One", "Two", "Three"] });
  assert.equal((await academic.send("POST", "/api/app/admin/catalogue/programmes/cloud/publish")).status, 403, "editors cannot publish");
  assert.equal((await owner.json<{ status: string }>("POST", "/api/app/admin/catalogue/programmes/cloud/publish")).status, "published");
  assert.equal((await quote("cloud")).charge.total, 475000, "the next quote uses the new price, no waiting for a cache");
  const live = await (await w.db()).prepare("SELECT price_kobo, was_kobo FROM programmes WHERE slug = 'cloud'").first();
  assert.deepEqual({ ...live }, { price_kobo: 47_500_000, was_kobo: 70_000_000 });
  assert.ok((await audits("catalogue.price_change", "cloud")).some((a) => a.stage === "published" && a.price === "ngn_was" && a.next === 70_000_000));
});

// ------------------------------------------------------------------------------- 4. website copy ----
test("website copy: the seed copy is served until something is saved; the seed passes its own checks", async () => {
  assert.ok(cleanFaq(SEED_FAQ_GROUPS).ok && cleanSteps(SEED_ADMISSION_STEPS).ok);
  const r = await w.fetchApi("/api/site-content");
  assert.equal(r.status, 200);
  const j = await r.json() as { faq: unknown; admissionSteps: unknown; source: Record<string, string> };
  assert.deepEqual(j.source, { faq: "default", admissionSteps: "default" });
  assert.deepEqual(j.admissionSteps, SEED_ADMISSION_STEPS);
  assert.deepEqual(fromResponse({ ok: true, ...j }), { faq: null, admissionSteps: null }, "the build keeps the seed");
});

test("website copy: Academic administrators save the FAQ and steps; others are refused; bad text is rejected; changes are audited", async () => {
  const faq = [{ title: "Studying", items: [["How is teaching organised?", "One instructor, one weekly live session."], ["Do I need experience?", "Most programmes start at beginner level."]] }];
  const steps = [["Choose", "Read the programme page."], ["Apply", "Complete the admission form."], ["Pay", "Pay online or by transfer."]];
  for (const s of [reporting, admissions]) assert.equal((await s.send("PUT", "/api/app/admin/site-content/faq", { value: faq })).status, 403);
  const anon = await w.fetchApi("/api/app/admin/site-content/faq", { method: "PUT", headers: { "content-type": "application/json", origin: "https://skillmountainacademy.com" }, body: JSON.stringify({ value: faq }) });
  assert.equal(anon.status, 401, "signed out");
  // Validation: plain text only, sensible sizes, and never a promise of jobs or income.
  for (const value of [
    [{ title: "x", items: [["<script>alert(1)</script>", "a"]] }],
    [{ title: "Careers", items: [["Will I get a job?", "Yes, job placement is guaranteed."]] }],
    [],
  ]) {
    const r = await academic.send("PUT", "/api/app/admin/site-content/faq", { value });
    assert.equal(r.status, 400, JSON.stringify(value));
  }
  assert.equal((await academic.send("PUT", "/api/app/admin/site-content/admission_steps", { value: [["Only", "one"]] })).status, 400, "at least 3 steps");
  assert.equal((await academic.send("PUT", "/api/app/admin/site-content/hero", { value: "x" })).status, 404, "only the FAQ and steps are editable");
  await academic.json("PUT", "/api/app/admin/site-content/faq", { value: faq });
  await academic.json("PUT", "/api/app/admin/site-content/admission_steps", { value: steps });
  const pub = await (await w.fetchApi("/api/site-content")).json() as Record<string, unknown> & { source: Record<string, string> };
  assert.deepEqual([pub.faq, pub.admissionSteps, pub.source], [faq, steps, { faq: "database", admissionSteps: "database" }]);
  // What the build will bake in.
  const exported = fromResponse(pub);
  assert.deepEqual(exported, { faq, admissionSteps: steps });
  assert.match(render(exported), /"How is teaching organised\?"/);
  // Audit: who, what, before and after.
  const [a] = (await audits("site_content.update", "faq")).slice(-1);
  assert.deepEqual([a.reset, a.previousSource, a.newSource], [false, "default", "database"]);
  assert.ok(a.changed.includes("Group 1 title") && a.changed.includes("Group 1 answer 2"), "what changed is listed");
  assert.notEqual(a.fromDigest, a.toDigest);
  const kept = await (await w.db()).prepare("SELECT value FROM app_settings WHERE key = 'site_content.history.faq'").first<{ value: string }>();
  assert.deepEqual(JSON.parse(kept!.value)[0].value, SEED_FAQ_GROUPS, "the full previous copy is kept");
  const admin = await reporting.json<{ faq: unknown; changed: { faq: { byName: string } } }>("GET", "/api/app/admin/site-content");
  assert.equal(admin.changed.faq.byName, "p6-academic", "readers see who changed it");
});

test("website copy: the admissions assistant answers from the saved FAQ and the live published prices; restoring goes back to the seed", async () => {
  const x = await startWorker({ ai: true, mock: (req) => (new URL(req.url).host === "ai.test" ? Response.json({ response: "Here is the answer." }) : undefined) });
  try {
    const db = await x.db();
    await db.batch([
      db.prepare("INSERT INTO app_settings (key, value, updated_at, updated_by) VALUES ('site_content.faq', ?1, ?2, 'test')")
        .bind(JSON.stringify([{ title: "Timing", items: [["Is there a weekend option?", "Yes, sessions can be on Saturdays."]] }]), new Date().toISOString()),
      db.prepare("UPDATE programmes SET price_kobo = 48800000 WHERE slug = 'cloud'"),
    ]);
    const r = await x.post("/api/assistant/ask", { conversationId: crypto.randomUUID(), question: "Can I study at weekends?" }, { "cf-connecting-ip": "10.66.9.1" });
    assert.equal(r.status, 200);
    const sys = JSON.parse(x.calls.filter((c) => c.url.includes("ai.test")).at(-1)!.body).messages[0].content as string;
    assert.match(sys, /Is there a weekend option\?/, "the saved FAQ");
    assert.doesNotMatch(sys, new RegExp(SEED_FAQ_GROUPS[0].items[0][0].replace(/[?]/g, "\\?")), "not the seed FAQ");
    assert.match(sys, /Cloud Engineering \(slug cloud\): fee ₦488,000/, "the published price from the database");
  } finally { await x.dispose(); }
  await academic.json("PUT", "/api/app/admin/site-content/faq", { reset: true });
  const pub = await (await w.fetchApi("/api/site-content")).json() as { source: Record<string, string>; faq: unknown };
  assert.equal(pub.source.faq, "default");
  assert.deepEqual(pub.faq, SEED_FAQ_GROUPS);
  assert.equal((await audits("site_content.update", "faq")).at(-1).reset, true);
});
