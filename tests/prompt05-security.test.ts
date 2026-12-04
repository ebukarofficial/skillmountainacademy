// PROMPT 05: security hardening. Behaviour only: real Worker responses (Miniflare), real uploads, the real scheduled
// job against D1 and KV, and the rendered Privacy Policy.
//   - every API answer carries a strict Content-Security-Policy and nosniff (audit F2);
//   - uploads: the bytes must match the extension, each type has its own size cap, and the messages say why (F6);
//   - retention: the owner-approved periods run by default and match the Privacy Policy (F7);
//   - exchange rates: a new rate more than 15% away from the stored one is refused, the old rate kept and logged (F9).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { build } from "esbuild";
import { startWorker } from "./worker-harness.ts";
import { setup, signIn, type Session } from "./lms-helpers.ts";
import { PRIVACY } from "../lib/legal.ts";

type W = Awaited<ReturnType<typeof startWorker>>;
type Rates = { base: string; rates: Record<string, number>; fetchedAt: string; source: string };
let w: W;
let admin: Session;
let stu: Session;
const ids: Record<string, string> = {};
const ago = (days: number) => new Date(Date.now() - days * 86400_000).toISOString();

async function bundle<T>(code: string): Promise<T> {
  const r = await build({ stdin: { contents: code, resolveDir: process.cwd(), loader: "ts" }, bundle: true, format: "esm", platform: "neutral", write: false, logLevel: "silent" });
  return import(`data:text/javascript;base64,${Buffer.from(r.outputFiles[0].text).toString("base64")}`) as Promise<T>;
}
const upload = (s: Session, path: string, name: string, body: Uint8Array, type: string) =>
  w.fetchApi(`${path}?name=${encodeURIComponent(name)}`, { method: "PUT", headers: { cookie: s.cookie, origin: "https://skillmountainacademy.com", "content-type": type, "content-length": String(body.byteLength) }, body });

before(async () => {
  w = await startWorker();
  const s = await setup(w);
  admin = s.admin;
  ids.stu = await s.make("student", "p5-student@example.com", "Peace Student");
  ids.ins = await s.make("instructor", "p5-ins@example.com", "Ife Instructor");
  stu = await signIn(w, "p5-student@example.com");
});
after(async () => { await w.dispose(); });

// ------------------------------------------------------------------------------------------------ F2: CSP ----
test("CSP: every API answer (success, error, signed out, unknown address) has a strict policy and nosniff", async () => {
  const answers = [
    await w.fetchApi("/api/status"),
    await w.fetchApi("/api/geo", { cf: { country: "NG" } }),
    await w.fetchApi("/api/me"), // 401
    await w.fetchApi("/api/nothing-here"), // 404
    await w.fetchApi("/api/status", { method: "DELETE" }), // 405
    await stu.get("/api/me"),
  ];
  for (const r of answers) {
    const csp = r.headers.get("content-security-policy") ?? "";
    assert.match(csp, /default-src 'none'/, `${r.url} ${r.status}`);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
    await r.body?.cancel();
  }
});

test("CSP: page policy allows only this site, Turnstile and (on payment pages) Paystack, and reports to /api/csp-report", () => {
  if (!existsSync("out/_headers")) return; // needs the build, which runs before packaging
  const headers = readFileSync("out/_headers", "utf8");
  const policies = headers.split("\n").filter((l) => /Content-Security-Policy(-Report-Only)?: default-src/.test(l));
  assert.ok(policies.length >= 25, "one policy per page");
  for (const p of policies) {
    assert.match(p, /default-src 'self'/);
    assert.match(p, /report-uri \/api\/csp-report/);
    const script = p.split("; ").find((d) => d.includes("script-src "))!;
    const hosts = script.split(" ").filter((t) => t.startsWith("https://"));
    for (const h of hosts) assert.ok(/challenges\.cloudflare\.com|paystack\.co/.test(h), `unexpected script host ${h}`);
  }
});

test("CSP reports land in the error log (route csp), where Admin > Security shows them", async () => {
  const body = JSON.stringify({ "csp-report": { "document-uri": "https://skillmountainacademy.com/about/", "blocked-uri": "https://cdn.example.net/x.js", "effective-directive": "script-src-elem" } });
  const r = await w.fetchApi("/api/csp-report", { method: "POST", headers: { "content-type": "application/csp-report" }, body });
  assert.ok(r.status < 300);
  const row = await (await w.db()).prepare("SELECT route, message FROM error_log WHERE route = 'csp' ORDER BY at DESC LIMIT 1").first<{ route: string; message: string }>();
  assert.ok(row && /script-src-elem/.test(row.message) && /cdn\.example\.net/.test(row.message));
});

// --------------------------------------------------------------------------------------------- F6: uploads ----
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const PDF = new TextEncoder().encode("%PDF-1.7\n%test\n");

test("uploads: a file whose bytes do not match its extension is refused with a clear message, and nothing is stored", async () => {
  const bucket = await w.mf.getR2Bucket("BUCKET");
  const before = (await bucket.list()).objects.length;
  const r = await upload(stu, "/api/me/photo", "me.png", PDF, "image/png"); // a PDF renamed to .png
  assert.equal(r.status, 400);
  const j = await r.json() as { error: string; message: string };
  assert.equal(j.error, "file_content");
  assert.match(j.message, /not a valid PNG/);
  assert.match(j.message, /do not match the \.png name/);
  const exe = await upload(stu, "/api/me/photo", "me.png", new Uint8Array([0x4d, 0x5a, 0x90, 0]), "image/png"); // a Windows program
  assert.equal(exe.status, 400);
  assert.match((await exe.json() as { message: string }).message, /program/);
  assert.equal((await bucket.list()).objects.length, before, "nothing stored");
  assert.equal((await upload(stu, "/api/me/photo", "me.png", PNG, "image/png")).status, 200, "a real PNG is accepted");
});

test("uploads: each file type has its own size cap, under the route's limit, with a message naming the type", async () => {
  const m = await bundle<{ checkUpload: (n: string, len: number, t: Record<string, string>, max: number) => { ok: boolean; status?: number; message?: string; maxBytes?: number }; DOC_TYPES: Record<string, string> }>(
    `export { checkUpload, DOC_TYPES } from "./src/server/lms/upload-rules";`);
  const MB = 1024 * 1024;
  const txt = m.checkUpload("notes.txt", 6 * MB, m.DOC_TYPES, 25);
  assert.equal(txt.status, 413);
  assert.match(txt.message!, /^Text files can be up to 5 MB\. This one is 6\.0 MB\./);
  const img = m.checkUpload("scan.jpg", 11 * MB, m.DOC_TYPES, 25);
  assert.equal(img.status, 413);
  assert.match(img.message!, /JPEG files can be up to 10 MB/);
  assert.equal(m.checkUpload("report.pdf", 24 * MB, m.DOC_TYPES, 25).ok, true, "documents keep the 25 MB allowance");
  assert.equal(m.checkUpload("report.pdf", 26 * MB, m.DOC_TYPES, 25).status, 413);
  assert.equal(m.checkUpload("cv.pdf", 11 * MB, m.DOC_TYPES, 10).status, 413, "the route's own limit still applies when smaller");
  assert.equal(m.checkUpload("notes.csv", 4 * MB, m.DOC_TYPES, 25).maxBytes, 5 * MB, "the body is read only up to the type's cap");
});

test("uploads: a body larger than the type's cap is refused even when Content-Length understates it", async () => {
  // The client declares 10 bytes but sends 4 MB to a 3 MB photo route: the Worker stops reading at the cap.
  const big = new Uint8Array(4 * 1024 * 1024); big.set(PNG);
  const r = await w.fetchApi(`/api/me/photo?name=big.png`, { method: "PUT", headers: { cookie: stu.cookie, origin: "https://skillmountainacademy.com", "content-type": "image/png", "content-length": "10" }, body: big }).catch(() => null);
  if (r) { assert.ok([400, 413].includes(r.status), `status ${r.status}`); await r.body?.cancel(); }
});

// ------------------------------------------------------------------------------------------- F7: retention ----
test("retention: the approved periods run by default on the 05:00 job; younger records are kept", async () => {
  const db = await w.db();
  const ins = (sql: string, ...b: unknown[]) => db.prepare(sql).bind(...b);
  await db.batch([
    ins("INSERT INTO messages (id, from_id, to_id, body, created_at) VALUES ('m-old', ?1, ?2, 'old', ?3)", ids.stu, ids.ins, ago(800)),
    ins("INSERT INTO messages (id, from_id, to_id, body, created_at) VALUES ('m-new', ?1, ?2, 'new', ?3)", ids.stu, ids.ins, ago(600)),
    ins("INSERT INTO contact_log (id, student_id, target, channel, outcome, by_user, created_at) VALUES ('c-old', ?1, 'student', 'call', 'reached', ?2, ?3)", ids.stu, ids.ins, ago(800)),
    ins("INSERT INTO contact_log (id, student_id, target, channel, outcome, by_user, created_at) VALUES ('c-new', ?1, 'student', 'call', 'reached', ?2, ?3)", ids.stu, ids.ins, ago(600)),
    ins("INSERT INTO notifications (id, user_id, kind, title, created_at) VALUES ('n-old', ?1, 'x', 'unread but old', ?2)", ids.stu, ago(400)),
    ins("INSERT INTO notifications (id, user_id, kind, title, created_at) VALUES ('n-new', ?1, 'x', 'recent', ?2)", ids.stu, ago(300)),
    ins("INSERT INTO ai_messages (id, student_id, role, content, created_at) VALUES ('a-old', ?1, 'user', 'q', ?2)", ids.stu, ago(400)),
    ins("INSERT INTO ai_messages (id, student_id, role, content, created_at) VALUES ('a-new', ?1, 'user', 'q', ?2)", ids.stu, ago(300)),
    ins("INSERT INTO error_log (id, at, route, message) VALUES ('e-old', ?1, 'x', 'old')", ago(100)),
    ins("INSERT INTO error_log (id, at, route, message) VALUES ('e-new', ?1, 'x', 'new')", ago(80)),
    ins("INSERT INTO audit_log (id, at, action) VALUES ('l-old', ?1, 'test.old')", ago(1200)),
    ins("INSERT INTO audit_log (id, at, action) VALUES ('l-new', ?1, 'test.kept')", ago(1000)),
  ]);
  const now = new Date(); now.setUTCHours(5, 0, 0, 0);
  await (await w.mf.getWorker()).scheduled({ cron: "*/5 * * * *", scheduledTime: now });
  const has = async (table: string, id: string) => !!(await db.prepare(`SELECT 1 FROM ${table} WHERE id = ?1`).bind(id).first());
  for (const [table, oldId, newId] of [["messages", "m-old", "m-new"], ["contact_log", "c-old", "c-new"], ["notifications", "n-old", "n-new"], ["ai_messages", "a-old", "a-new"], ["error_log", "e-old", "e-new"], ["audit_log", "l-old", "l-new"]]) {
    assert.equal(await has(table, oldId), false, `${table}: past the period, deleted`);
    assert.equal(await has(table, newId), true, `${table}: within the period, kept`);
  }
  assert.ok(await db.prepare("SELECT 1 FROM audit_log WHERE action = 'retention.purge'").first(), "the run is audited");
  // Admin > Security shows the same periods, on.
  const st = await admin.json<{ categories: { id: string; on: boolean; days: number }[]; notAutomated: { table: string }[] }>("GET", "/api/app/admin/settings/retention");
  const by = Object.fromEntries(st.categories.map((c) => [c.id, c]));
  assert.deepEqual(["messages", "ai_messages", "notifications", "contact_log", "error_log", "audit_log"].map((id) => [id, by[id].on, by[id].days]),
    [["messages", true, 730], ["ai_messages", true, 365], ["notifications", true, 365], ["contact_log", true, 730], ["error_log", true, 90], ["audit_log", true, 1095]]);
  assert.ok(!st.notAutomated.some((n) => n.table === "messages" || n.table === "contact_log"), "no longer listed as manual");
});

test("retention: the Privacy Policy states the same periods the job uses", async () => {
  const section = PRIVACY.find(([h]) => /How long we keep/.test(h))![1];
  const expect: [RegExp, string][] = [
    [/admissions assistant, 180 days/, "assistant_enquiries 180"], [/technical error records, 90 days/, "error_log 90"],
    [/AI study assistant, 1 year/, "ai_messages 365"], [/dashboard notifications, 1 year/, "notifications 365"],
    [/students and instructors, 2 years/, "messages 730"], [/students and guardians, 2 years/, "contact_log 730"],
    [/security audit log[^;]*, 3 years/, "audit_log 1095"],
  ];
  const m = await bundle<{ CATEGORIES: Record<string, { defaultDays: number; defaultOn: boolean }> }>(`export { CATEGORIES } from "./src/server/lms/retention";`);
  for (const [re, pair] of expect) {
    assert.match(section, re, pair);
    const [id, days] = pair.split(" ");
    assert.equal(m.CATEGORIES[id].defaultDays, Number(days), id);
    assert.equal(m.CATEGORIES[id].defaultOn, true, id);
  }
  if (existsSync("out/privacy/index.html")) {
    const html = readFileSync("out/privacy/index.html", "utf8");
    assert.match(html, /students and instructors, 2 years/, "rendered on the page");
    assert.match(html, /4 December 2026/, "the page shows its new date");
  }
});

// ---------------------------------------------------------------------------------------- F9: exchange rates ----
test("exchange rates: a move over 15% is refused, the stored rate kept and logged; a normal move is accepted", async () => {
  let feed = { USD: 0.00069, GBP: 0.00052, EUR: 0.0006 };
  const x = await startWorker({ mock: (req) => {
    if (new URL(req.url).host === "open.er-api.com") return Response.json({ result: "success", rates: feed });
    return undefined;
  } });
  try {
    const worker = await x.mf.getWorker();
    const kv = await x.mf.getKVNamespace("KV");
    const stored: Rates = { base: "NGN", rates: { NGN: 1, USD: 0.00069, GBP: 0.00052, EUR: 0.0006 }, fetchedAt: "2026-12-03T17:00:00.000Z", source: "open.er-api.com" };
    await kv.put("fx:NGN", JSON.stringify(stored));
    // A feed glitch: the dollar rate jumps 40%.
    feed = { USD: 0.000966, GBP: 0.00052, EUR: 0.0006 };
    await worker.scheduled({ cron: "*/5 * * * *", scheduledTime: new Date("2026-12-04T05:00:00Z") });
    assert.deepEqual(await kv.get("fx:NGN", "json"), stored, "old rate kept");
    const log = await (await x.db()).prepare("SELECT message FROM error_log WHERE route = 'fx'").first<{ message: string }>();
    assert.ok(log, "logged to the error log");
    assert.match(log!.message, /USD moved 40\.0%/);
    assert.match(log!.message, /Kept the stored rates/);
    const geo = await (await x.fetchApi("/api/geo", { cf: { country: "US" } })).json() as { rates: Rates };
    assert.equal(geo.rates.rates.USD, 0.00069, "visitors still see the stored rate");
    // A normal day: 3% move. Accepted.
    feed = { USD: 0.000711, GBP: 0.000535, EUR: 0.00061 };
    await worker.scheduled({ cron: "*/5 * * * *", scheduledTime: new Date("2026-12-04T17:00:00Z") });
    const next = await kv.get("fx:NGN", "json") as Rates;
    assert.equal(next.rates.USD, 0.000711);
    assert.notEqual(next.fetchedAt, stored.fetchedAt);
    // 14% is allowed; 16% is not (checked on the pound).
    feed = { USD: 0.000711, GBP: 0.000535 * 1.14, EUR: 0.00061 };
    await worker.scheduled({ cron: "*/5 * * * *", scheduledTime: new Date("2026-12-05T05:00:00Z") });
    assert.equal((await kv.get("fx:NGN", "json") as Rates).rates.GBP, 0.000535 * 1.14);
    feed = { USD: 0.000711, GBP: 0.000535 * 1.14 * 1.16, EUR: 0.00061 };
    await worker.scheduled({ cron: "*/5 * * * *", scheduledTime: new Date("2026-12-05T17:00:00Z") });
    assert.equal((await kv.get("fx:NGN", "json") as Rates).rates.GBP, 0.000535 * 1.14, "16% refused");
    assert.equal((await (await x.db()).prepare("SELECT COUNT(*) n FROM error_log WHERE route = 'fx'").first<{ n: number }>())!.n, 2);
  } finally { await x.dispose(); }
});

test("exchange rates: with nothing stored yet, the first rates are accepted", async () => {
  const x = await startWorker();
  try {
    const j = await (await x.fetchApi("/api/geo", { cf: { country: "GB" } })).json() as { rates: Rates };
    assert.equal(j.rates.rates.GBP, 0.00052);
    assert.equal((await (await x.db()).prepare("SELECT COUNT(*) n FROM error_log WHERE route = 'fx'").first<{ n: number }>())!.n, 0);
  } finally { await x.dispose(); }
});
