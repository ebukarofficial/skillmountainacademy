// Careers go-live (5 Dec 2026): the 21 instructor vacancies (migrations 0023 and 0024), the standalone careers layout and
// the whole applicant journey. Behaviour only: the real Worker on an isolated local D1 and R2 with email, Turnstile and
// Workers AI mocked; the real page components rendered to HTML.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";
import { startWorker, SECRETS } from "./worker-harness.ts";
import { signIn as helperSignIn, type Session } from "./lms-helpers.ts";
import { stepOf, totpAt } from "../src/server/lms/mfa-crypto.ts";
import { rubricProblems } from "../src/server/lms/recruitment.ts";
import { buildSeedSql, SEED_FILE } from "../scripts/recruitment/build-seed.mts";
import { DECISIONS, ROLES } from "../scripts/recruitment/vacancies-2026-12.mts";
import { NAV } from "../lib/nav.ts";

type W = Awaited<ReturnType<typeof startWorker>>;
let w: W;
let owner: Session;
const OWNER = "boss@example.com";
const INBOX = "admission@skillmountainacademy.com";
const aiCalls: { messages: { role: string; content: string }[] }[] = [];
const sql = async <T = Record<string, unknown>>(s: string, ...a: unknown[]) => (await (await w.db()).prepare(s).bind(...a).all<T>()).results;
const one = async <T = Record<string, unknown>>(s: string, ...a: unknown[]) => (await sql<T>(s, ...a))[0];
const reset = async () => { await (await w.db()).prepare("DELETE FROM rate_limits").run(); };
const open = Date.now() < Date.parse(DECISIONS.closesAt);
const resend = (from: number) => w.calls.slice(from).filter((c) => c.url.includes("api.resend.com")).map((c) => JSON.parse(c.body) as { to: string | string[]; subject: string; html: string });
const toList = (t: string | string[]) => (Array.isArray(t) ? t : [t]);

// The migration's statements, split as Wrangler and the test harness split them.
const seedStatements = () => readFileSync(SEED_FILE, "utf8").replace(/^\s*--.*$/gm, "").split(/;\s*\n/).map((s) => s.trim()).filter(Boolean);

async function strong(email: string) {
  await reset();
  const s = await helperSignIn(w, email);
  const sec = (await s.json<{ secret: string }>("POST", "/api/auth/mfa/setup")).secret;
  await s.json("POST", "/api/auth/mfa/enable", { code: await totpAt(sec, stepOf(Date.now())) });
  return s;
}
type Ap = { send: (method: string, p: string, b?: unknown) => Promise<Response>; json: <T = Record<string, unknown>>(method: string, p: string, b?: unknown) => Promise<T>; upload: (appId: string, name: string, kind: string, bytes: Uint8Array) => Promise<Response> };
let ipN = 0;
async function applicant(email: string): Promise<Ap> {
  await reset();
  const before = w.calls.length;
  const ip = `10.77.0.${++ipN}`;
  const r = await w.post("/api/careers/link", { email, turnstileToken: "good-token" }, { "cf-connecting-ip": ip });
  assert.equal(r.status, 200, await r.clone().text());
  assert.ok(await w.waitFor((c) => c.slice(before).some((x) => x.url.includes("api.resend.com") && x.body.includes(email))), `link email to ${email}`);
  const mail = w.calls.slice(before).filter((x) => x.url.includes("api.resend.com") && x.body.includes(email)).at(-1)!;
  const token = JSON.parse(mail.body).html.match(/\/career\/apply\/\?t=([\w-]+)/)[1];
  const v = await w.post("/api/careers/verify", { token }, { "cf-connecting-ip": ip });
  assert.equal(v.status, 200, await v.clone().text());
  const cookie = v.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const send = (method: string, p: string, b?: unknown) => w.fetchApi(p, { method, headers: { cookie, "cf-connecting-ip": ip, origin: "https://skillmountainacademy.com", ...(b !== undefined ? { "content-type": "application/json" } : {}) }, body: b === undefined ? undefined : JSON.stringify(b) });
  return { send, json: async (m, p, b) => { const res = await send(m, p, b); const j = await res.json(); assert.ok(res.ok, `${m} ${p} -> ${res.status} ${JSON.stringify(j)}`); return j as never; },
    upload: (appId, name, kind, bytes) => w.fetchApi(`/api/careers/me/applications/${appId}/documents?name=${encodeURIComponent(name)}&kind=${kind}`, { method: "PUT", headers: { cookie, "cf-connecting-ip": ip, origin: "https://skillmountainacademy.com", "content-type": "application/octet-stream", "content-length": String(bytes.byteLength) }, body: bytes }) };
}
const PDF = new TextEncoder().encode("%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << >>\n%%EOF\n");
const PROFILE = { fullName: "Chidi Okafor", phone: "+2348098765432", country: "Nigeria", city: "Enugu", links: {} };
const consent = { accuracy: true, processing: true, privacy: true, ai: true, noGuarantee: true };

before(async () => {
  w = await startWorker({ ai: true, env: { ...SECRETS, OWNER_EMAIL: OWNER, MFA_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString("base64"), MFA_ENFORCE_ADMINS: "false" }, mock: (req, b) => {
    if (new URL(req.url).host !== "ai.test") return undefined;
    const j = JSON.parse(b);
    aiCalls.push(j);
    const sys = j.messages[0].content as string, user = j.messages.at(-1).content as string;
    if (sys.includes("neutral summary")) return Response.json({ response: JSON.stringify({ summary: "Clear teaching focus.", strengths: ["Structure"], gaps: ["Depth"], interviewQuestions: ["Walk us through a lesson."] }) });
    const answer = user.split("<answer>\n")[1]?.split("\n</answer>")[0] ?? "";
    return Response.json({ response: JSON.stringify({ score: 7, evidence: [answer.slice(0, 20)], strengths: "Clear.", gaps: "More depth.", confidence: 0.85, injection: false }) });
  } });
  owner = await strong(OWNER);
  await owner.json("POST", "/api/app/owner/bootstrap");
});
after(async () => { await w.dispose(); });

// ================================================================ the 21 vacancies ====
test("GL.1 the public API returns all 21 instructor vacancies: part-time, remote, 2 positions, closing 31 Jan 2027, under their schools", async () => {
  const r = await w.fetchApi("/api/careers/vacancies");
  assert.equal(r.status, 200);
  const j = await r.json<{ vacancies: { slug: string; title: string; employmentType?: string; employment_type?: string; department: { slug: string; name: string } | null }[]; departments: { slug: string; name: string }[]; total: number }>();
  if (!open) { assert.equal(j.total, 0, "after the closing date the vacancies are no longer listed"); return; }
  assert.equal(j.total, 21);
  assert.deepEqual(j.vacancies.map((v) => v.slug).sort(), ROLES.map((x) => x.slug).sort());
  assert.equal(j.departments.length, 6, "one filter entry per school");
  const rows = await sql<{ status: string; employment_type: string; work_arrangement: string; positions: number; closes_at: string; kind: string; school_slug: string }>("SELECT status, employment_type, work_arrangement, positions, closes_at, kind, school_slug FROM vacancies");
  assert.equal(rows.length, 21);
  for (const v of rows) assert.deepEqual([v.status, v.employment_type, v.work_arrangement, v.positions, v.closes_at, v.kind], ["published", "part_time", "remote", 2, "2027-01-31T22:59:59.000Z", "instructor"]);
  // Filters still work: one school, then a search term.
  const school = j.departments[0].slug;
  const f = await (await w.fetchApi(`/api/careers/vacancies?department=${encodeURIComponent(school)}`)).json<{ vacancies: unknown[] }>();
  assert.ok(f.vacancies.length >= 3 && f.vacancies.length <= 5, `school filter: ${f.vacancies.length}`);
  const one1 = ROLES[0];
  const d = await (await w.fetchApi(`/api/careers/vacancies/${one1.slug}`)).json<{ vacancy: { assessment: { questions: number; objectiveMinutes: number; timeLimitMin: number }; programmes: unknown[] } }>();
  assert.deepEqual([d.vacancy.assessment.questions, d.vacancy.assessment.objectiveMinutes], [24, 20]);
  assert.ok(d.vacancy.programmes.length >= 1, "every teaching role offers at least one specialisation to choose");
  // The Owner's decision is on record.
  const audit = await one<{ action: string; actor_email?: string; detail_json?: string }>("SELECT * FROM audit_log WHERE id = 'audit-owner-approval-vacancies-2026-12-05'");
  assert.ok(audit && JSON.stringify(audit).includes("Ebuka Pascal Solomon"), "owner approval recorded in the audit log");
});

test("GL.2 each vacancy has one complete, active assessment: 4 written, 15 objective with valid answers, 5 essays, weights total 100", async () => {
  const asms = await sql<{ id: string; vacancy_id: string; version: number; status: string; rubric_json: string; time_limit_min: number; objective_time_limit_min: number; approval_note: string; activated_by: string }>("SELECT * FROM assessments");
  assert.equal(asms.length, 21);
  for (const a of asms) {
    assert.deepEqual([a.version, a.status, a.objective_time_limit_min], [1, "active", 20]);
    assert.match(a.approval_note, /Approved by the Owner \(Ebuka Pascal Solomon\), 5 Dec 2026\. Version 1\./);
    const rubric = JSON.parse(a.rubric_json) as { key: string; weight: number }[];
    assert.equal(rubric.reduce((s, r) => s + r.weight, 0), 100);
    const items = await sql<{ kind: string; section: string; competency: string; prompt: string; options_json: string | null; answer_key: string | null; max_points: number; word_limit: number | null; guide: string | null }>("SELECT * FROM assessment_items WHERE assessment_id = ?1 ORDER BY position", a.id);
    assert.equal(items.length, 24);
    assert.deepEqual(rubricProblems(rubric as never, items), [], a.id);
    const by = (s: string) => items.filter((i) => i.section === s);
    assert.deepEqual([by("written").length, by("objective").length, by("essay").length], [4, 15, 5]);
    for (const m of by("objective")) {
      const opts = JSON.parse(m.options_json!) as string[];
      assert.equal(opts.length, 4);
      assert.equal(new Set(opts).size, 4, "distinct options");
      assert.ok(m.answer_key && opts.includes(m.answer_key), `answer is one of the options: ${m.prompt}`);
      assert.equal(m.max_points, 2);
    }
    for (const t of [...by("written"), ...by("essay")]) {
      assert.ok(t.word_limit && t.word_limit >= 200 && t.word_limit <= 300, "every written answer has a word limit");
      assert.ok(t.guide && t.guide.length > 20, "every written answer has a scoring guide");
    }
    assert.ok(!items.some((i) => /\b(TODO|TBC|lorem|placeholder)\b/i.test(`${i.prompt} ${i.guide ?? ""} ${i.options_json ?? ""}`)), "no placeholders");
    // The correct option is not always in the same place.
    const positions = new Set(by("objective").map((m) => (JSON.parse(m.options_json!) as string[]).indexOf(m.answer_key!)));
    assert.ok(positions.size >= 3, `${a.id}: correct answers spread over positions`);
  }
});

test("GL.3 the seed migration is the generated one and is idempotent: running it again changes nothing", async () => {
  assert.equal(readFileSync(SEED_FILE, "utf8"), buildSeedSql(), "migrations/0024 matches scripts/recruitment (npm run recruitment:seed)");
  const snap = async () => JSON.stringify(await Promise.all([
    sql("SELECT * FROM vacancies ORDER BY id"), sql("SELECT * FROM vacancy_programmes ORDER BY vacancy_id, programme_slug"), sql("SELECT * FROM assessments ORDER BY id"),
    sql("SELECT * FROM assessment_items ORDER BY id"), sql("SELECT id FROM audit_log WHERE id LIKE 'audit-owner-approval-vacancies%'"), sql("SELECT value FROM app_settings WHERE key = 'recruitment_policy'")]));
  const first = await snap();
  const db = await w.db();
  await db.batch(seedStatements().map((s) => db.prepare(s)));
  await db.batch(seedStatements().map((s) => db.prepare(s)));
  assert.equal(await snap(), first);
});

test("GL.4 over a database with a hand-made draft of one role, the migration publishes it without a duplicate; the Owner's later changes stay", async () => {
  const old = await startWorker({ env: { ...SECRETS }, migrationsUpTo: "0023_zz_vacancy_columns.sql" }); // production: 0023 and the Owner's 0023_zz applied
  try {
    const db = await old.db();
    const r = ROLES[4];
    await db.prepare("INSERT INTO vacancies (id, slug, title, kind, category, employment_type, work_arrangement, experience_level, summary, positions, status, version, created_by, created_at, updated_by, updated_at) VALUES ('hand-1', ?1, 'Draft title', 'instructor', 'academic', 'part_time', 'remote', 'mid', 'Draft', 1, 'draft', 1, 'owner', '2026-12-01T00:00:00Z', 'owner', '2026-12-01T00:00:00Z')").bind(r.slug).run();
    // A closed role stays closed: the migration never reopens what the Owner closed.
    const c = ROLES[5];
    await db.prepare("INSERT INTO vacancies (id, slug, title, kind, category, employment_type, work_arrangement, experience_level, summary, positions, status, version, created_by, created_at, updated_by, updated_at) VALUES ('hand-2', ?1, 'Closed role', 'instructor', 'academic', 'part_time', 'remote', 'mid', 'Closed', 1, 'closed', 1, 'owner', '2026-12-01T00:00:00Z', 'owner', '2026-12-01T00:00:00Z')").bind(c.slug).run();
    assert.deepEqual(await old.applyPending(), ["0024_instructor_vacancies.sql", "0025_teaching_sessions.sql", "0026_recruitment_schema_repair.sql", "0027_assessment_model.sql", "0028_grades_records.sql"]);
    const rows = (await db.prepare("SELECT id, status, school_slug FROM vacancies WHERE slug IN (?1, ?2) ORDER BY slug").bind(r.slug, c.slug).all<{ id: string; status: string; school_slug: string }>()).results;
    assert.equal(rows.length, 2, "no duplicates");
    const byId = Object.fromEntries(rows.map((x) => [x.id, x]));
    assert.equal(byId["hand-1"].status, "published");
    assert.equal(byId["hand-1"].school_slug, r.school);
    assert.equal(byId["hand-2"].status, "closed");
    assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM vacancies").first<{ n: number }>())!.n, 21);
    assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM assessments WHERE status = 'active'").first<{ n: number }>())!.n, 21);
    // Paused later by the Owner: running the statements again does not republish it.
    await db.prepare("UPDATE vacancies SET status = 'closed' WHERE id = 'hand-1'").run();
    await db.batch(seedStatements().map((s) => db.prepare(s)));
    assert.equal((await db.prepare("SELECT status FROM vacancies WHERE id = 'hand-1'").first<{ status: string }>())!.status, "closed");
  } finally { await old.dispose(); }
});

test("GL.5 the admin screen can still pause, publish, close and edit a seeded vacancy; a changed assessment becomes version 2 for new applicants only", async () => {
  const v = (await one<{ id: string; slug: string }>("SELECT id, slug FROM vacancies WHERE seed_key = 'instructor-2026-12-21'"))!;
  await owner.json("POST", `/api/app/recruitment/vacancies/${v.id}/status`, { action: "pause", reason: "Checking the advert" });
  if (open) assert.equal((await w.fetchApi(`/api/careers/vacancies/${v.slug}`)).status, 404, "a paused vacancy is not public");
  // Edited the way the admin screen saves it: every field of the form.
  const cur = (await owner.json<{ vacancy: Record<string, unknown> }>("GET", `/api/app/recruitment/vacancies/${v.id}`)).vacancy;
  await owner.json("PATCH", `/api/app/recruitment/vacancies/${v.id}`, { title: cur.title, kind: cur.kind, category: cur.category, employmentType: cur.employment_type, workArrangement: cur.work_arrangement,
    location: cur.location, experienceLevel: cur.experience_level, summary: "Updated summary for this teaching role, written by the Owner.", description: cur.description, responsibilities: cur.responsibilities,
    education: cur.education, skillsRequired: cur.skillsRequired, skillsDesirable: cur.skillsDesirable, interviewStages: cur.interviewStages, positions: cur.positions, closesAt: cur.closes_at });
  const kept = (await one<{ school_slug: string; planned_programme: string | null; seed_key: string; positions: number }>("SELECT school_slug, planned_programme, seed_key, positions FROM vacancies WHERE id = ?1", v.id))!;
  assert.deepEqual([kept.school_slug, kept.seed_key, kept.positions], [ROLES[20].school, "instructor-2026-12-21", 2], "an edit keeps the school, the seed key and the positions");
  await owner.json("POST", `/api/app/recruitment/vacancies/${v.id}/status`, { action: "publish" });
  assert.equal((await one<{ status: string; summary: string }>("SELECT status, summary FROM vacancies WHERE id = ?1", v.id))!.summary, "Updated summary for this teaching role, written by the Owner.");
  // A new assessment version starts as a copy of the active one.
  const active = (await one<{ id: string }>("SELECT id FROM assessments WHERE vacancy_id = ?1 AND status = 'active'", v.id))!;
  const nv = await owner.json<{ assessment: { id: string; version: number } }>("POST", `/api/app/recruitment/vacancies/${v.id}/assessments`, { copyFrom: active.id });
  assert.equal(nv.assessment.version, 2);
  const copy = await one<{ status: string; objective_time_limit_min: number }>("SELECT status, objective_time_limit_min FROM assessments WHERE id = ?1", nv.assessment.id);
  assert.deepEqual([copy!.status, copy!.objective_time_limit_min], ["draft", 20]);
  assert.equal((await one<{ n: number }>("SELECT COUNT(*) AS n FROM assessment_items WHERE assessment_id = ?1 AND word_limit IS NOT NULL", nv.assessment.id))!.n, 9, "word limits copied");
  // Duplicating a seeded vacancy gives an unpublished copy with the same questions and timer, without the seed key.
  const dup = await owner.json<{ vacancy: { id: string; status: string } }>("POST", `/api/app/recruitment/vacancies/${v.id}/duplicate`);
  const copied = (await one<{ seed_key: string | null; school_slug: string; n: number; obj: number }>("SELECT v.seed_key, v.school_slug, (SELECT COUNT(*) FROM assessment_items i JOIN assessments a ON a.id = i.assessment_id WHERE a.vacancy_id = v.id) AS n, (SELECT objective_time_limit_min FROM assessments WHERE vacancy_id = v.id) AS obj FROM vacancies v WHERE v.id = ?1", dup.vacancy.id))!;
  assert.deepEqual([dup.vacancy.status, copied.seed_key, copied.school_slug, copied.n, copied.obj], ["draft", null, ROLES[20].school, 24, 20]);
  await owner.json("POST", `/api/app/recruitment/vacancies/${v.id}/status`, { action: "close", reason: "Test close" });
  assert.equal((await one<{ status: string }>("SELECT status FROM vacancies WHERE id = ?1", v.id))!.status, "closed");
});

// ================================================================ the careers pages ====
async function render(entry: string) { return (await load(`import { renderToStaticMarkup } from "react-dom/server"; import { createElement } from "react"; import Page from "${entry}"; export const html = renderToStaticMarkup(createElement(Page));`)).html as string; }
async function load(contents: string): Promise<Record<string, unknown>> {
  const r = await build({
    stdin: { contents, resolveDir: process.cwd(), loader: "tsx" },
    bundle: true, format: "esm", platform: "node", write: false, logLevel: "silent", jsx: "automatic", alias: { "@": process.cwd() },
    external: ["react", "react-dom"], loader: { ".webp": "empty", ".png": "empty", ".jpg": "empty", ".mp4": "empty", ".svg": "empty", ".css": "empty" },
    // next/link and next/image are CommonJS in node_modules: load them as Next ships them and take their default export.
    plugins: [{ name: "next-cjs", setup(b) {
      b.onResolve({ filter: /^next\/(link|image)$/ }, (a) => ({ path: a.path, namespace: "next-cjs" }));
      b.onLoad({ filter: /.*/, namespace: "next-cjs" }, (a) => ({ contents: `import m from "${a.path}.js"; export default m.default ?? m;`, loader: "js", resolveDir: process.cwd() }));
      // Outside a Next router the page is rendered as if at "/" (the main header marks its current link from it).
      b.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: "nav", namespace: "next-nav" }));
      b.onLoad({ filter: /.*/, namespace: "next-nav" }, () => ({ contents: `export const usePathname = () => "/"; export const useSearchParams = () => new URLSearchParams(); export const useRouter = () => ({ push() {}, replace() {} });`, loader: "js" }));
      b.onResolve({ filter: /^next(\/.*)?\.js$/ }, (a) => ({ path: a.path, external: true }));
    } }],
  });
  const dir = join("node_modules", ".cache", "career-golive"); mkdirSync(dir, { recursive: true });
  const file = join(process.cwd(), dir, `m-${Date.now()}-${Math.random().toString(36).slice(2)}.mjs`);
  writeFileSync(file, r.outputFiles[0].text);
  return (await import(file)) as Record<string, unknown>;
}
const PAGES: [string, string][] = [["/career/", "./app/career/page"], ["/career/apply/", "./app/career/apply/page"], ["/career/privacy/", "./app/career/privacy/page"]];
const wrap = (component: string) => `./node_modules/.cache/career-golive/wrap-${component}.tsx`;

test("GL.6 careers pages render standalone: no main navigation, Apply button, menu or assistant; logo not a link; minimal footer", async () => {
  for (const [path, entry] of PAGES) {
    const html = await render(entry);
    assert.ok(!/aria-label="Main"/.test(html), `${path}: main navigation`);
    assert.ok(!/aria-label="Menu"/.test(html), `${path}: mobile menu`);
    assert.ok(!/href="\/admissions\/"/.test(html) && !/>Apply<\/a>/.test(html), `${path}: Apply button`);
    assert.ok(!/Ask Admissions|assistant/i.test(html), `${path}: admissions assistant`);
    assert.ok(!/href="\/"/.test(html), `${path}: no link back to the main site`);
    const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1].replace(/\/$/, ""));
    for (const [h] of NAV) assert.ok(!hrefs.includes(h.replace(/\/$/, "")), `${path}: main-site link ${h}`);
    assert.ok(hrefs.every((h) => h.startsWith("/career") || h.startsWith("mailto:") || h.startsWith("#")), `${path}: only careers links: ${hrefs.filter((h) => !h.startsWith("/career") && !h.startsWith("mailto:") && !h.startsWith("#"))}`);
    // The logo: same image, alt text and size classes; not inside a link.
    const img = html.match(/<img[^>]*alt="Skill Mountain Academy"[^>]*>/);
    assert.ok(img, `${path}: logo present`);
    assert.match(img![0], /class="h-10 w-auto sm:h-11"/);
    const before = html.slice(0, html.indexOf(img![0]));
    assert.ok(before.lastIndexOf("<a") <= before.lastIndexOf("</a>"), `${path}: the logo is not inside a link`);
    assert.match(html, /Track my application/);
    assert.match(html, /© 2026 Skill Mountain Academy/);
    assert.match(html, /href="\/career\/privacy\/?"/);
    assert.match(html, /mailto:admission@skillmountainacademy\.com/);
  }
  const careers = await render("./app/career/page");
  assert.match(careers, /expression of interest|Expression of interest|general application/i, "the expression-of-interest route stays");
});

test("GL.7 the main site's header is unchanged: logo links home, full navigation, Apply button and menu", async () => {
  const dir = join("node_modules", ".cache", "career-golive"); mkdirSync(dir, { recursive: true });
  writeFileSync(wrap("header"), `import { SiteHeader } from "../../../app/header"; export default function P() { return <SiteHeader />; }`);
  const html = await render(wrap("header"));
  assert.match(html, /aria-label="Main"/);
  const home = html.match(/<a [^>]*aria-label="Skill Mountain Academy home"[^>]*>(<img[^>]*>)<\/a>/);
  assert.ok(home && /href="\/"/.test(home[0]) && /alt="Skill Mountain Academy"/.test(home[1]) && /class="h-10 w-auto sm:h-11"/.test(home[1]), "the main logo still links home at the same size");
  const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1].replace(/\/$/, ""));
  for (const [h, t] of NAV) assert.ok(hrefs.includes(h.replace(/\/$/, "")) && html.includes(t), `main nav keeps ${t}`);
  assert.match(html, /href="\/admissions\/?"[^>]*>Apply<\/a>/);
  assert.match(html, /aria-label="Menu"/);
  // The careers pages stay out of the sitemap and ask not to be indexed.
  const sm = await load(`import sitemap from "./app/sitemap"; export const urls = (await sitemap()).map((e) => e.url);`);
  assert.ok((sm.urls as string[]).length > 5 && !(sm.urls as string[]).some((u) => u.includes("/career")), "careers pages are not in the sitemap");
  for (const [, entry] of PAGES) {
    const m = await load(`export { metadata } from "${entry}";`);
    assert.equal((m.metadata as { robots: { index: boolean } }).robots.index, false, `${entry} is noindex`);
  }
});

// ================================================================ the whole journey ====
async function waitScored(appId: string) {
  for (let i = 0; i < 200; i++) {
    const r = await one<{ score_status: string }>("SELECT score_status FROM assessment_attempts WHERE application_id = ?1", appId);
    if (r && !["pending", "scoring"].includes(r.score_status)) return r.score_status;
    await new Promise((res) => setTimeout(res, 50));
  }
  throw new Error("not scored");
}
const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(" ");

async function apply(email: string, role = ROLES[0]) {
  const ap = await applicant(email);
  await ap.json("PUT", "/api/careers/me/profile", { ...PROFILE, fullName: email.split("@")[0] + " Applicant" });
  const detail = await ap.json<{ vacancy: { programmes: { programme_slug: string }[] } }>("GET", `/api/careers/vacancies/${role.slug}`);
  const created = await ap.json<{ application: { id: string; ref: string } }>("POST", "/api/careers/me/applications", { vacancy: role.slug });
  const id = created.application.id;
  await ap.json("PATCH", `/api/careers/me/applications/${id}`, { experience: "6 years teaching adults online", education: "BSc", skills: ["Teaching"], motivation: "I enjoy teaching.",
    programmes: [{ slug: detail.vacancy.programmes[0].programme_slug, teachingExperience: "3 years", years: 6 }] });
  assert.equal((await ap.upload(id, "cv.exe", "cv", PDF)).status, 400, "executables refused");
  assert.equal((await ap.upload(id, "cv.pdf", "cv", new TextEncoder().encode("MZ\x90\x00 not a pdf"))).status, 400, "content checked, not just the name");
  assert.equal((await ap.upload(id, "CV.pdf", "cv", PDF)).status, 201);
  return { ap, id, ref: created.application.ref };
}

test("GL.8 full journey: verify email, save and resume, upload, submit with reference and tracking, timed objective test, autosave, AI scoring, ranking, private documents", async () => {
  const role = ROLES[0];
  const vac = (await one<{ id: string }>("SELECT id FROM vacancies WHERE slug = ?1", role.slug))!;
  if (!open) return; // after the closing date nobody can apply; GL.1 checks that
  const t0 = w.calls.length;
  const { id, ref } = await apply("chidi@example.com", role);
  // Save and resume: a fresh session (new emailed link) finds the same draft.
  const again = await applicant("chidi@example.com");
  const mine = await again.json<{ applications: { id: string; status: string }[] }>("GET", "/api/careers/me");
  assert.deepEqual(mine.applications.map((a) => [a.id, a.status]), [[id, "started"]]);
  const sub = await again.json<{ application: { status: string } }>("POST", `/api/careers/me/applications/${id}/submit`, { consent });
  assert.equal(sub.application.status, "awaiting_assessment");
  assert.match(ref, /\w{4,}/);
  await again.send("PATCH", `/api/careers/me/applications/${id}`, { experience: "changed" }).then((r) => assert.equal(r.status, 409, "answers locked after submission"));
  // Emails: the applicant (with reference and tracking link) and the recruitment inbox.
  assert.ok(await w.waitFor(() => resend(t0).some((m) => toList(m.to).includes(INBOX) && /New application/.test(m.subject))), "recruitment inbox told");
  assert.ok(await w.waitFor(() => resend(t0).some((m) => toList(m.to).includes("chidi@example.com") && m.html.includes(ref) && /\/career\/apply\//.test(m.html))), "applicant receives the reference and tracking link");
  assert.equal((await one<{ status: string }>("SELECT status FROM recruitment_outbox WHERE application_id = ?1 AND kind = 'application_received'", id))!.status, "sent", "applicant emails are on (Owner decision)");

  // The assessment: the vacancy's own 24 questions; objective questions hidden until the 20-minute timer starts.
  await again.json("POST", `/api/careers/me/applications/${id}/assessment/start`);
  const a1 = await again.json<{ items: { id: string; kind: string; section: string; wordLimit: number | null }[]; objective: { state: string }; objectiveQuestions: number; questions: number; deadlineAt: string }>("GET", `/api/careers/me/applications/${id}/assessment`);
  assert.deepEqual([a1.questions, a1.objectiveQuestions, a1.objective.state], [24, 15, "not_started"]);
  assert.equal(a1.items.length, 9, "written and essays only before the objective timer starts");
  assert.ok(Date.parse(a1.deadlineAt) - Date.now() > 170 * 60_000, "server deadline set (180 minutes)");
  const keys = await sql<{ id: string; answer_key: string; options_json: string }>("SELECT id, answer_key, options_json FROM assessment_items WHERE assessment_id = (SELECT assessment_id FROM applications WHERE id = ?1) AND kind = 'mcq'", id);
  const early = await again.json<{ saved: number; refused: number }>("PUT", `/api/careers/me/applications/${id}/assessment/answers`, { answers: { [keys[0].id]: keys[0].answer_key } });
  assert.deepEqual([early.saved, early.refused], [0, 1], "objective answers refused before the timer starts");
  await again.json("POST", `/api/careers/me/applications/${id}/assessment/objective/start`);
  const a2 = await again.json<{ items: { id: string; kind: string; prompt: string; options: string[] | null }[]; objective: { state: string; deadlineAt: string } }>("GET", `/api/careers/me/applications/${id}/assessment`);
  assert.equal(a2.objective.state, "open");
  assert.ok(Math.abs(Date.parse(a2.objective.deadlineAt) - Date.now() - 20 * 60_000) < 60_000, "20-minute objective deadline from the server");
  assert.equal(a2.items.length, 24);
  assert.ok(!/answer_?key|guide/i.test(JSON.stringify(a2)), "answer keys and guides never reach the applicant");
  // Autosave: all objective answers correct, an option that is not on the list refused, long answers trimmed to the limit.
  const ans: Record<string, string> = {};
  for (const k of keys) ans[k.id] = k.answer_key;
  ans[keys[1].id] = "Not an option";
  for (const i of a1.items) ans[i.id] = `A considered answer about ${i.section}. ${words(i.wordLimit! + 40)}`;
  const saved = await again.json<{ saved: number; refused: number; trimmed: number }>("PUT", `/api/careers/me/applications/${id}/assessment/answers`, { answers: ans });
  assert.deepEqual([saved.saved, saved.refused, saved.trimmed], [23, 1, 9]);
  await again.json("PUT", `/api/careers/me/applications/${id}/assessment/answers`, { answers: { [keys[1].id]: keys[1].answer_key } });
  const longest = await sql<{ answer: string; word_limit: number }>("SELECT r.answer, i.word_limit FROM assessment_responses r JOIN assessment_items i ON i.id = r.item_id WHERE i.word_limit IS NOT NULL AND r.attempt_id = (SELECT id FROM assessment_attempts WHERE application_id = ?1)", id);
  assert.ok(longest.length === 9 && longest.every((r) => r.answer.split(/\s+/).length <= r.word_limit), "answers kept within their word limits");

  const t1 = w.calls.length, ai0 = aiCalls.length;
  await again.json("POST", `/api/careers/me/applications/${id}/assessment/submit`);
  const locked = await again.json<{ saved: number }>("PUT", `/api/careers/me/applications/${id}/assessment/answers`, { answers: { [a1.items[0].id]: "changed" } }).catch(() => ({ saved: -1 }));
  assert.notEqual(locked.saved, 1, "answers locked after submission");
  assert.equal(await waitScored(id), "scored");
  // Automatic marking for the objective test; one AI call per written answer plus one summary (the usage reported in HANDOVER).
  assert.equal(aiCalls.length - ai0, 10, "9 written answers + 1 summary = 10 Workers AI calls per application");
  const s = (await one<{ overall: number; items_json: string; source: string }>("SELECT s.overall, s.items_json, s.source FROM assessment_scores s JOIN assessment_attempts t ON t.id = s.attempt_id WHERE t.application_id = ?1", id))!;
  const items = JSON.parse(s.items_json) as { itemId: string; points: number | null; max: number; note: string }[];
  const mcqPts = items.filter((i) => keys.some((k) => k.id === i.itemId)).reduce((n, i) => n + (i.points ?? 0), 0);
  assert.equal(mcqPts, 30, "all 15 objective answers marked correct automatically");
  assert.ok(s.overall > 0 && s.overall <= 100);
  assert.ok(await w.waitFor(() => resend(t1).some((m) => toList(m.to).includes(INBOX) && /Assessment submitted/.test(m.subject))), "recruitment inbox told about the assessment");
  // Ranking under the right vacancy; the CV only for authorised staff.
  const rk = await owner.json<{ rows: { id: string; rank: number }[] }>("GET", `/api/app/recruitment/vacancies/${vac.id}/rankings`);
  assert.deepEqual(rk.rows.map((r) => r.id), [id]);
  const other = (await one<{ id: string }>("SELECT id FROM vacancies WHERE slug = ?1", ROLES[1].slug))!;
  assert.deepEqual((await owner.json<{ rows: unknown[] }>("GET", `/api/app/recruitment/vacancies/${other.id}/rankings`)).rows, []);
  const det = await owner.json<{ documents: { id: string; kind: string }[] }>("GET", `/api/app/recruitment/applications/${id}`);
  const doc = det.documents.find((d) => d.kind === "cv")!;
  const dl = await owner.get(`/api/app/recruitment/applications/${id}/documents/${doc.id}`);
  assert.equal(dl.status, 200);
  assert.match(await dl.text(), /^%PDF/);
  await reset();
  const student = await helperSignIn(w, "learner@example.com").catch(() => null);
  if (student) assert.ok([401, 403].includes((await student.get(`/api/app/recruitment/applications/${id}/documents/${doc.id}`)).status), "not for other users");
  assert.equal((await w.fetchApi(`/api/app/recruitment/applications/${id}/documents/${doc.id}`)).status, 401, "not without signing in");
  // The applicant never sees a score.
  const view = await again.json("GET", `/api/careers/me/applications/${id}`);
  assert.ok(!/overall|competenc|"rank"/i.test(JSON.stringify(view)));
});

test("GL.9 when AI scoring is unavailable the answers wait for a person: no score is invented", async () => {
  if (!open) return;
  await reset();
  await owner.json("PUT", "/api/app/recruitment/policy", { includeDrafts: false, aiDailyCap: 0, emailEnabled: true });
  try {
    const { ap, id } = await apply("ngozi@example.com", ROLES[7]);
    await ap.json("POST", `/api/careers/me/applications/${id}/submit`, { consent });
    await ap.json("POST", `/api/careers/me/applications/${id}/assessment/start`);
    const a = await ap.json<{ items: { id: string }[] }>("GET", `/api/careers/me/applications/${id}/assessment`);
    await ap.json("PUT", `/api/careers/me/applications/${id}/assessment/answers`, { answers: Object.fromEntries(a.items.map((i) => [i.id, "An answer that a person will read."])) });
    const ai0 = aiCalls.length;
    await ap.json("POST", `/api/careers/me/applications/${id}/assessment/submit`);
    assert.equal(await waitScored(id), "needs_review");
    assert.equal(aiCalls.length, ai0, "no model call");
    const s = (await one<{ items_json: string; needs_review: number; review_reasons_json: string }>("SELECT s.items_json, s.needs_review, s.review_reasons_json FROM assessment_scores s JOIN assessment_attempts t ON t.id = s.attempt_id WHERE t.application_id = ?1", id))!;
    assert.equal(s.needs_review, 1);
    assert.match(s.review_reasons_json, /ai_unavailable/);
    const written = (JSON.parse(s.items_json) as { points: number | null; flag?: string }[]).filter((i) => i.flag === "ai_unavailable");
    assert.equal(written.length, 9);
    assert.ok(written.every((i) => i.points === null), "written answers carry no invented score");
  } finally {
    await owner.json("PUT", "/api/app/recruitment/policy", { includeDrafts: false, aiDailyCap: 150, emailEnabled: true });
  }
});

test("GL.10 public endpoints are protected: Turnstile on the email link, rate limits on the vacancy list", async () => {
  await reset();
  const bad = await w.post("/api/careers/link", { email: "x@example.com", turnstileToken: "bad-token" }, { "cf-connecting-ip": "10.88.0.1" });
  assert.equal(bad.status, 400);
  let last = 200;
  for (let i = 0; i < 125 && last === 200; i++) last = (await w.fetchApi("/api/careers/vacancies", { headers: { "cf-connecting-ip": "10.88.0.2" } })).status;
  assert.equal(last, 429, "the public vacancy list is rate limited per address");
  await reset();
});
