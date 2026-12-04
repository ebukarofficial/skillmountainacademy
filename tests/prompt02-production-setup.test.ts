// PROMPT 02: production set-up. Behaviour only: real Worker (Miniflare), real API calls.
//   - /api/status reports the migration level, whether R2 is bound and the Paystack mode (from the key prefix) and
//     never any secret value;
//   - with no R2 binding, every upload answers a clear 503 and downloads fail safely; with R2 bound, uploads work;
//   - IP pseudonyms use IP_HASH_SALT, never a constant and never HOLD_SIGNING_KEY; IP_HASH_STRICT refuses without it;
//   - the wrangler configurations bind BUCKET (production "sma-files", staging its own bucket).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { startWorker, SECRETS } from "./worker-harness.ts";
import { setup, signIn } from "./lms-helpers.ts";
import { EXPECTED_MIGRATION } from "../src/server/schema-version.ts";

type W = Awaited<ReturnType<typeof startWorker>>;
const open: W[] = [];
const start = async (o: Parameters<typeof startWorker>[0] = {}) => { const w = await startWorker(o); open.push(w); return w; };
after(async () => { await Promise.all(open.map((w) => w.dispose())); });
type Status = { ok: boolean; ready: Record<string, boolean>; schema: { applied: string | null; expected: string; status: string };
  setup: { migration: string | null; r2Bound: boolean; paystackMode: string; emailConfigured: boolean; holdSigningKey: boolean; ipHashSalt: boolean } };
// The harness applies migration files directly; record them the way `wrangler d1 migrations apply` does, so /api/status
// reads the same d1_migrations table it reads in production.
const recordMigrations = async (w: W, upTo = "9999") => {
  const db = await w.db();
  await db.prepare("CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
  const names = readdirSync("migrations").filter((n) => n.endsWith(".sql") && n <= upTo).sort();
  await db.batch(names.map((n) => db.prepare("INSERT OR IGNORE INTO d1_migrations (name) VALUES (?1)").bind(n)));
};
const status = async (w: W) => { const r = await w.fetchApi("/api/status"); assert.equal(r.status, 200); return { body: await r.text(), headers: r.headers }; };

test("/api/status: migration level, R2 bound and Paystack TEST mode, with no secret in the answer", async () => {
  const salt = "ip-salt-for-tests-0123456789abcdef";
  const w = await start({ env: { ...SECRETS, IP_HASH_SALT: salt } });
  await recordMigrations(w);
  const { body, headers } = await status(w);
  const j = JSON.parse(body) as Status;
  assert.equal(j.setup.migration, EXPECTED_MIGRATION, "latest applied migration");
  assert.equal(j.schema.status, "compatible");
  assert.equal(j.setup.r2Bound, true);
  assert.equal(j.ready.uploads, true);
  assert.equal(j.setup.paystackMode, "test", "sk_test_ prefix");
  assert.deepEqual([j.setup.emailConfigured, j.setup.holdSigningKey, j.setup.ipHashSalt], [true, true, true]);
  assert.equal(headers.get("cache-control"), "no-store");
  for (const v of [...Object.values(SECRETS), salt, "sk_test"]) assert.ok(!body.includes(v), `secret material leaked: ${v.slice(0, 6)}…`);
});

test("/api/status: LIVE, unrecognised and missing Paystack keys; no R2; no salt", async () => {
  // Built from parts so the repository secret scan never sees a key-shaped literal (it is not a real key).
  const fakeLive = ["sk", "live", "fake-value"].join("_");
  const live = await start({ r2: false, env: { ...SECRETS, PAYSTACK_SECRET_KEY: fakeLive } });
  const a = await status(live);
  const ja = JSON.parse(a.body) as Status;
  assert.deepEqual([ja.setup.paystackMode, ja.setup.r2Bound, ja.ready.uploads, ja.setup.ipHashSalt], ["live", false, false, false]);
  assert.ok(!a.body.includes("sk_live") && !a.body.includes("fake-value"));
  const odd = await start({ env: { ...SECRETS, PAYSTACK_SECRET_KEY: "pk_live_wrongkind" } });
  const jo = JSON.parse((await status(odd)).body) as Status;
  assert.equal(jo.setup.paystackMode, "unrecognised", "a public key pasted as the secret is reported, not trusted");
  const none = await start({ env: { ...SECRETS, PAYSTACK_SECRET_KEY: "" } });
  const jn = JSON.parse((await status(none)).body) as Status;
  assert.deepEqual([jn.setup.paystackMode, jn.ready.payments], ["off", false]);
});

test("/api/status: an older database is reported as such (migration not yet applied)", async () => {
  const w = await start({ migrationsUpTo: "0007_refinement.sql" });
  await recordMigrations(w, "0007_refinement.sql");
  const j = JSON.parse((await status(w)).body) as Status;
  assert.equal(j.setup.migration, "0007_refinement.sql");
  assert.equal(j.schema.status, "database_older");
});

test("no R2 binding: every upload answers a clear 503 and nothing crashes; with R2 the same upload works", async () => {
  const pdf = "%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF";
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);
  const put = (w: W, cookie: string, path: string, name: string, body: string | Uint8Array, type: string) =>
    w.fetchApi(`${path}?name=${encodeURIComponent(name)}`, { method: "PUT", headers: { cookie, origin: "https://skillmountainacademy.com", "content-type": type, "content-length": String(typeof body === "string" ? body.length : body.byteLength) }, body });
  for (const r2 of [false, true]) {
    const w = await start({ r2 });
    const s = await setup(w);
    await s.make("instructor", "p2i@example.com", "Prompt Instructor");
    const ins = await signIn(w, "p2i@example.com");
    const res = await s.admin.json<{ resource: { id: string } }>("POST", "/api/app/resources", { programme: "webdev", title: "Guide", kind: "document" });
    // Profile photo (every role) and a learning-material file (staff).
    const photo = await put(w, ins.cookie, "/api/me/photo", "me.png", png, "image/png");
    const file = await put(w, s.admin.cookie, `/api/app/resources/${res.resource.id}/file`, "guide.pdf", pdf, "application/pdf");
    if (!r2) {
      for (const r of [photo, file]) {
        assert.equal(r.status, 503);
        const j = await r.json() as { error: string; message: string };
        assert.equal(j.error, "not_configured");
        assert.match(j.message, /not set up yet|not available yet/i);
        assert.doesNotMatch(j.message, /BUCKET|R2|binding|undefined|TypeError/, "no internal detail");
      }
      const me = await ins.json<{ user: { photo: string | null } }>("GET", "/api/me");
      assert.ok(!me.user.photo, "no photo was recorded");
      const st = JSON.parse((await status(w)).body) as Status;
      assert.equal(st.setup.r2Bound, false);
    } else {
      assert.equal(photo.status, 200, await photo.clone().text());
      assert.equal(file.status, 200, await file.clone().text());
    }
  }
});

test("IP pseudonyms use IP_HASH_SALT (HMAC), never a constant 'sma' and never HOLD_SIGNING_KEY; strict mode refuses without the salt", async () => {
  const salt = "ip-salt-for-tests-0123456789abcdef";
  const w = await start({ env: { ...SECRETS, IP_HASH_SALT: salt } });
  const ip = "203.0.113.7";
  // A rate-limited public call records the pseudonym of the caller's address.
  await w.fetchApi("/api/hold?programme=webdev", { headers: { "cf-connecting-ip": ip } });
  await w.post("/api/children-enquiry", { parentName: "A", email: "a@example.com", phone: "08030000000", childAge: 9, programme: "Not sure yet", consent: true, turnstileToken: "good-token" }, { "cf-connecting-ip": ip }).catch(() => null);
  const keys = (await (await w.db()).prepare("SELECT key FROM rate_limits").all<{ key: string }>()).results.map((r) => r.key).join(" ");
  const expected = createHmac("sha256", salt).update(`ip|${ip}`).digest("hex");
  const legacy = createHash("sha256").update(`${ip}|sma`).digest("hex");
  const holdKeyed = createHmac("sha256", SECRETS.HOLD_SIGNING_KEY).update(`ip|${ip}`).digest("hex");
  assert.ok(keys.includes(expected), "keyed with IP_HASH_SALT");
  assert.ok(!keys.includes(legacy) && !keys.includes(holdKeyed) && !keys.includes(ip), "no constant salt, no hold key, no raw address");
  // IP_HASH_STRICT="true" without a salt: the service refuses (503) rather than hash with anything weaker.
  const strict = await start({ env: { ...SECRETS, IP_HASH_STRICT: "true" } });
  const r = await strict.post("/api/children-enquiry", { parentName: "A", email: "a@example.com", phone: "08030000000", childAge: 9, programme: "Not sure yet", consent: true, turnstileToken: "good-token" });
  assert.equal(r.status, 503);
  assert.doesNotMatch(await r.text(), /IP_HASH|salt|secret/i, "generic message");
});

test("wrangler configurations bind R2 as BUCKET: production 'sma-files', staging its own bucket", () => {
  const read = (f: string) => JSON.parse(readFileSync(f, "utf8").replace(/^\s*\/\/.*$/gm, "").replace(/,(\s*[}\]])/g, "$1"));
  const prod = read("wrangler.jsonc"), staging = read("wrangler.staging.jsonc");
  assert.deepEqual(prod.r2_buckets, [{ binding: "BUCKET", bucket_name: "sma-files" }]);
  assert.equal(staging.r2_buckets.length, 1);
  assert.equal(staging.r2_buckets[0].binding, "BUCKET");
  assert.notEqual(staging.r2_buckets[0].bucket_name, "sma-files");
});
