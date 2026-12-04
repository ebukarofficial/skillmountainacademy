// PROMPT 03: administrator security. Behaviour only: real Worker (Miniflare), real API calls.
//   - an administrator without the finance permission gets 403 on every payment route (server-enforced);
//   - administrators must pass a second factor: required by default once MFA_ENCRYPTION_KEY is set, enrolment on first
//     sign-in, the code at every later sign-in; "false" is the owner's opt-out; never enforced without a usable key;
//   - administrator sessions last 12 hours (cookie and server), then a new sign-in (and code) is needed;
//   - "sign out everywhere" deletes every session of the account; an administrator can sign another user out
//     (audited, rate limited, same authority rules as suspension).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { startWorker, SECRETS } from "./worker-harness.ts";
import { setup, signIn, session, type Session } from "./lms-helpers.ts";
import { stepOf, totpAt } from "../src/server/lms/mfa-crypto.ts";

type W = Awaited<ReturnType<typeof startWorker>>;
const MFA_KEY = Buffer.alloc(32, 4).toString("base64");
let w: W;
let owner: Session;
const ids: Record<string, string> = {};
const hashOf = (cookie: string) => createHash("sha256").update(`s|${cookie.split("=")[1]}`).digest("hex");
const sessionsOf = async (x: W, userId: string) => (await (await x.db()).prepare("SELECT COUNT(*) AS n FROM auth_sessions WHERE user_id = ?1").bind(userId).first<{ n: number }>())!.n;
const resetLimits = async (x: W) => { await (await x.db()).prepare("DELETE FROM rate_limits").run(); };
const signInFresh = async (x: W, email: string) => { await resetLimits(x); return signIn(x, email); };
// An administrator in a given group (fixture: the group is what the owner would assign in Security > All accounts).
async function adminIn(x: W, email: string, group: string | null) {
  const id = crypto.randomUUID();
  await (await x.db()).prepare("INSERT INTO users (id, email, role, status, full_name, created_at, admin_role) VALUES (?1, ?2, 'admin', 'active', ?3, ?4, ?5)")
    .bind(id, email, `Admin ${group ?? "unassigned"}`, new Date().toISOString(), group).run();
  return id;
}
const errorOf = async (r: Response) => ((await r.json()) as { error: string }).error;

before(async () => {
  w = await startWorker();
  const s = await setup(w);
  owner = s.admin;
  ids.stu = await s.make("student", "p3-stu@example.com", "Sade Student");
  ids.adm = await adminIn(w, "p3-admissions@example.com", "admissions");
  ids.aca = await adminIn(w, "p3-academic@example.com", "academic");
  ids.fin = await adminIn(w, "p3-finance@example.com", "finance");
  ids.sup = await adminIn(w, "p3-super@example.com", "super");
});
after(async () => { await w.dispose(); });

test("an administrator without the finance permission gets 403 on every payment route; finance gets through", async () => {
  const routes: [string, string, unknown?][] = [
    ["GET", "/api/app/admin/payments"], ["GET", "/api/app/admin/finance"], ["GET", "/api/app/admin/currency"],
    ["GET", "/api/app/admin/payments/attempts"], ["POST", "/api/app/admin/currency/refresh", {}],
    ["POST", "/api/app/admin/orders/SMA-TEST-REF/payments", { naira: 1000, method: "bank" }],
    ["POST", `/api/app/admin/payments/attempts/${crypto.randomUUID()}/check`, {}],
  ];
  for (const email of ["p3-admissions@example.com", "p3-academic@example.com"]) {
    const a = await signInFresh(w, email);
    for (const [m, p, body] of routes) {
      const r = await a.send(m, p, body);
      assert.equal(r.status, 403, `${email} ${m} ${p} -> ${r.status}`);
      const j = await r.json() as { error: string; message: string };
      assert.equal(j.error, "forbidden");
      assert.doesNotMatch(j.message, /finance|area|group|permission table/i, "generic message");
    }
    // The tab data they do hold still works (admissions -> admissions; academic -> enrolments).
    assert.equal((await a.get(email.includes("admissions") ? "/api/app/admin/admissions" : "/api/app/admin/enrolments")).status, 200);
    // /api/me tells the dashboard which tabs to hide: no finance area.
    const me = await a.json<{ admin: { areas: { read: string[] } | string[] } }>("GET", "/api/me");
    assert.ok(!JSON.stringify(me.admin.areas).includes("finance"), JSON.stringify(me.admin.areas));
  }
  const fin = await signInFresh(w, "p3-finance@example.com");
  assert.equal((await fin.get("/api/app/admin/payments")).status, 200);
  assert.equal((await fin.get("/api/app/admin/finance")).status, 200);
  // Refused changes leave a trail in the audit log (the route, never the body).
  const n = (await (await w.db()).prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'admin.access_refused' AND actor_id = ?1").bind(ids.adm).first<{ n: number }>())!.n;
  assert.ok(n >= 3, `refused writes audited (${n})`);
});

test("second factor is required for administrators by default once MFA_ENCRYPTION_KEY is set: enrol on first sign-in, code at every sign-in", async () => {
  const x = await startWorker({ env: { ...SECRETS, MFA_ENCRYPTION_KEY: MFA_KEY } });
  try {
    await adminIn(x, "p3-new-admin@example.com", "admissions");
    const a = await signInFresh(x, "p3-new-admin@example.com");
    // First sign-in: only the enrolment screen works.
    const blocked = await a.get("/api/app/admin/admissions");
    assert.equal(blocked.status, 403);
    assert.equal(await errorOf(blocked), "mfa_setup_required");
    const me = await a.json<{ mfa: { enforced: boolean; setupRequired: boolean } }>("GET", "/api/me");
    assert.deepEqual([me.mfa.enforced, me.mfa.setupRequired], [true, true]);
    const { secret } = await a.json<{ secret: string }>("POST", "/api/auth/mfa/setup");
    const en = await a.json<{ recoveryCodes: string[] }>("POST", "/api/auth/mfa/enable", { code: await totpAt(secret, stepOf(Date.now())) });
    assert.equal(en.recoveryCodes.length, 10, "10 one-time recovery codes");
    // Stored encrypted and hashed, never in plain text.
    const db = await x.db();
    const f = await db.prepare("SELECT f.* FROM mfa_factors f JOIN users u ON u.id = f.user_id WHERE u.email = 'p3-new-admin@example.com'").first<Record<string, string>>();
    assert.ok(f && !JSON.stringify(f).includes(secret), "secret encrypted at rest");
    const rc = (await db.prepare("SELECT code_hash FROM mfa_recovery_codes r JOIN users u ON u.id = r.user_id WHERE u.email = 'p3-new-admin@example.com'").all<{ code_hash: string }>()).results;
    assert.equal(rc.length, 10);
    assert.ok(rc.every((r) => !en.recoveryCodes.includes(r.code_hash)), "recovery codes hashed");
    assert.equal((await a.get("/api/app/admin/admissions")).status, 200, "enrolled: this device can work");
    // Next sign-in: the email link alone opens nothing until the code is entered.
    const again = await signInFresh(x, "p3-new-admin@example.com");
    const pending = await again.get("/api/app/admin/admissions");
    assert.equal(pending.status, 403);
    assert.equal(await errorOf(pending), "mfa_required");
    const v = await again.send("POST", "/api/auth/mfa/verify", { code: await totpAt(secret, stepOf(Date.now()) + 1) });
    assert.equal(v.status, 200);
    const strong = session(x, v.headers.getSetCookie().map((c) => c.split(";")[0]).join("; "));
    assert.equal((await strong.get("/api/app/admin/admissions")).status, 200);
    // Students are not asked for a second factor (fixture account; every administrator here is still un-enrolled).
    await db.prepare("INSERT INTO users (id, email, role, status, full_name, created_at) VALUES (?1, 'p3-plain@example.com', 'student', 'active', 'Plain Student', ?2)").bind(crypto.randomUUID(), new Date().toISOString()).run();
    const stu = await signInFresh(x, "p3-plain@example.com");
    const me2 = await stu.json<{ user: { role: string }; mfa: unknown }>("GET", "/api/me");
    assert.deepEqual([me2.user.role, me2.mfa], ["student", null]);
    assert.notEqual((await stu.get("/api/app/notifications")).status, 403);
  } finally { await x.dispose(); }
});

test("second factor: the owner's opt-out (\"false\") and no usable key never lock administrators out", async () => {
  for (const env of [{ MFA_ENCRYPTION_KEY: MFA_KEY, MFA_ENFORCE_ADMINS: "false" }, {}, { MFA_ENCRYPTION_KEY: "too-short" }]) {
    const x = await startWorker({ env: { ...SECRETS, ...env } });
    try {
      await setup(x);
      await adminIn(x, "p3-opt@example.com", "admissions");
      const a = await signInFresh(x, "p3-opt@example.com");
      assert.equal((await a.get("/api/app/admin/admissions")).status, 200, JSON.stringify(env));
      const me = await a.json<{ mfa: { enforced: boolean } }>("GET", "/api/me");
      assert.equal(me.mfa.enforced, false);
    } finally { await x.dispose(); }
  }
});

test("administrator sessions last 12 hours (cookie and server); then a new sign-in is needed", async () => {
  await resetLimits(w);
  const before = w.calls.length;
  await w.post("/api/auth/request", { email: "p3-academic@example.com", turnstileToken: "good-token" }, { "cf-connecting-ip": "10.33.0.1" });
  assert.ok(await w.waitFor((c) => c.slice(before).some((m) => m.url.includes("api.resend.com") && m.body.includes("p3-academic@example.com"))));
  const mail = w.calls.slice(before).filter((m) => m.url.includes("api.resend.com") && m.body.includes("p3-academic@example.com")).at(-1)!;
  const token = JSON.parse(mail.body).html.match(/\/app\/confirm\/\?t=([\w-]+)/)[1];
  const v = await w.post("/api/auth/verify", { token }, { "cf-connecting-ip": "10.33.0.1" });
  assert.match(v.headers.get("set-cookie") ?? "", /Max-Age=43200\b/, "12-hour administrator cookie");
  const a = session(w, v.headers.getSetCookie().map((c) => c.split(";")[0]).join("; "));
  assert.equal((await a.get("/api/app/admin/enrolments")).status, 200);
  // 11 hours in: still signed in, and use does not extend the lifetime.
  const db = await w.db();
  await db.prepare("UPDATE auth_sessions SET created_at = ?2, last_activity_at = ?3 WHERE token_hash = ?1").bind(hashOf(a.cookie), new Date(Date.now() - 11 * 3600_000).toISOString(), new Date().toISOString()).run();
  assert.equal((await a.get("/api/app/admin/enrolments")).status, 200);
  // Past 12 hours: ended for good, even though it was in use a moment ago.
  await db.prepare("UPDATE auth_sessions SET created_at = ?2 WHERE token_hash = ?1").bind(hashOf(a.cookie), new Date(Date.now() - 12 * 3600_000 - 60_000).toISOString()).run();
  const r = await a.get("/api/app/admin/enrolments");
  assert.equal(r.status, 401);
  assert.equal(await errorOf(r), "session_expired");
  assert.equal(await db.prepare("SELECT 1 FROM auth_sessions WHERE token_hash = ?1").bind(hashOf(a.cookie)).first(), null, "row deleted");
  // Instructors keep their existing policy (not changed by this prompt).
});

test("sign out everywhere deletes every session of the account, on every device", async () => {
  const one = await signInFresh(w, "p3-stu@example.com");
  const two = await signInFresh(w, "p3-stu@example.com");
  const three = await signInFresh(w, "p3-stu@example.com");
  assert.ok((await sessionsOf(w, ids.stu)) >= 3);
  assert.equal((await two.send("POST", "/api/auth/logout-all")).status, 200);
  assert.equal(await sessionsOf(w, ids.stu), 0, "no session row left");
  for (const s of [one, two, three]) assert.equal((await s.get("/api/me")).status, 401);
  assert.ok(await (await w.db()).prepare("SELECT 1 FROM audit_log WHERE actor_id = ?1 AND action LIKE '%logout%'").bind(ids.stu).first(), "audited");
});

test("an administrator can sign another user out everywhere (audited, rate limited); authority rules as for suspension", async () => {
  const a = await signInFresh(w, "p3-stu@example.com");
  const b = await signInFresh(w, "p3-stu@example.com");
  const r = await owner.json<{ sessionsEnded: number }>("POST", `/api/app/admin/users/${ids.stu}/sign-out`);
  assert.ok(r.sessionsEnded >= 2);
  assert.equal(await sessionsOf(w, ids.stu), 0);
  for (const s of [a, b]) assert.equal((await s.get("/api/me")).status, 401);
  const row = await (await w.db()).prepare("SELECT actor_id, detail FROM audit_log WHERE action = 'user.signed_out_everywhere' AND target_id = ?1 ORDER BY at DESC LIMIT 1").bind(ids.stu).first<{ actor_id: string; detail: string }>();
  assert.ok(row && JSON.parse(row.detail).sessionsEnded >= 2, "audited with the count");
  // A group without account management (finance) is refused; nobody uses this on themselves; unknown ids are 404.
  const fin = await signInFresh(w, "p3-finance@example.com");
  assert.equal((await fin.send("POST", `/api/app/admin/users/${ids.stu}/sign-out`)).status, 403);
  assert.equal((await owner.send("POST", `/api/app/admin/users/${(await owner.json<{ user: { id: string } }>("GET", "/api/me")).user.id}/sign-out`)).status, 400);
  assert.equal((await owner.send("POST", `/api/app/admin/users/${crypto.randomUUID()}/sign-out`)).status, 404);
  // Signing out an ADMINISTRATOR needs the owner or a Super Administrator AND a session that passed the code.
  const sup = await signInFresh(w, "p3-super@example.com");
  const adminTarget = await sup.send("POST", `/api/app/admin/users/${ids.aca}/sign-out`);
  assert.equal(adminTarget.status, 403, "email-link-only session refused for an administrator target");
  // Students and instructors cannot reach the route at all.
  const stu = await signInFresh(w, "p3-stu@example.com");
  assert.equal((await stu.send("POST", `/api/app/admin/users/${ids.aca}/sign-out`)).status, 403);
  // Rate limit: 30 per administrator per hour.
  await resetLimits(w);
  let last = 0;
  for (let i = 0; i < 31; i++) last = (await owner.send("POST", `/api/app/admin/users/${ids.stu}/sign-out`)).status;
  assert.equal(last, 429);
});
