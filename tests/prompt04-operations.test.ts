// PROMPT 04: operations. Behaviour only: the real Worker's scheduled job (Miniflare), its D1 and R2, real API calls,
// and the real restore script against an isolated local D1 (Wrangler local; nothing remote).
//   - the daily backup writes every table to R2 as gzip JSON in steps, records the run, and writes a manifest last;
//   - the backup restores into an empty local D1 with identical row counts and content (Stage 3A checks);
//   - retention keeps the 30 newest daily copies and 12 monthly copies and deletes the rest from R2;
//   - a failed backup is recorded, retried, and alerted; alerts go at most once an hour, to the first ADMIN_EMAILS
//     address, for too many errors, a failed backup or a failed scheduled job;
//   - Admin > Security reads it all through GET /api/app/admin/ops (Security area only).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { startWorker, SECRETS } from "./worker-harness.ts";
import { setup, signIn, type Session } from "./lms-helpers.ts";
import { restoreLocal } from "../scripts/ops/r2-backup.mts";

type W = Awaited<ReturnType<typeof startWorker>>;
let w: W;
let owner: Session;
const DAY = "2027-01-10";
const at = (hhmm: string, day = DAY) => new Date(`${day}T${hhmm}:00Z`);
const tick = async (x: W, when: Date) => { const worker = await x.mf.getWorker(); await worker.scheduled({ cron: "*/5 * * * *", scheduledTime: when }); };
const one = async <T,>(x: W, sql: string, ...b: unknown[]) => (await x.db()).prepare(sql).bind(...b).first<T>();
const count = async (x: W, table: string) => (await one<{ n: number }>(x, `SELECT COUNT(*) AS n FROM "${table}"`))!.n;
const alertMails = (x: W) => x.calls.filter((c) => c.url.includes("api.resend.com") && c.body.includes("operations alert"));
// Runs the 5-minute schedule until today's backup has finished (or fails), as production would from 02:00 UTC.
async function runBackup(x: W, day = DAY, startAt = "02:05") {
  let t = at(startAt, day);
  for (let i = 0; i < 60; i++) {
    await tick(x, t);
    const r = await one<{ status: string }>(x, "SELECT status FROM backup_runs WHERE run_date = ?1", day);
    if (r && r.status !== "running") return r.status;
    t = new Date(t.getTime() + 5 * 60_000);
  }
  return "timeout";
}

before(async () => {
  w = await startWorker({ env: { ...SECRETS, ADMIN_EMAILS: "owner@example.com, second@example.com" } });
  const s = await setup(w);
  owner = s.admin;
  await s.make("student", "p4-stu@example.com", "Bisi Backup");
  // Enough rows in one table to need several parts (500 rows per part), dated long ago so they do not trip the alert.
  const db = await w.db();
  const stmts = Array.from({ length: 1234 }, (_, i) => db.prepare("INSERT INTO error_log (id, at, route, message) VALUES (?1, '2026-01-01T00:00:00.000Z', 'seed', ?2)").bind(`seed-${i}`, `seed row ${i} with 'quotes' and ünïcode`));
  for (let i = 0; i < stmts.length; i += 100) await db.batch(stmts.slice(i, i + 100));
});
after(async () => { await w.dispose(); });

test("no backup before 02:00 UTC; nothing without R2 or when switched off", async () => {
  await tick(w, at("01:30"));
  assert.equal(await one(w, "SELECT 1 FROM backup_runs WHERE run_date = ?1", DAY), null, "waits for the quiet hour");
  for (const env of [{ ...SECRETS, D1_BACKUP: "off" }]) {
    const x = await startWorker({ env });
    try { await tick(x, at("02:05")); assert.equal(await count(x, "backup_runs"), 0, "switched off"); } finally { await x.dispose(); }
  }
  const noR2 = await startWorker({ r2: false });
  try { await tick(noR2, at("02:05")); assert.equal(await count(noR2, "backup_runs"), 0, "no bucket, no backup"); } finally { await noR2.dispose(); }
});

let backupDir = "";
test("daily backup: every table into R2 as gzip JSON, in steps, recorded in backup_runs, manifest last; restores with identical counts", async () => {
  assert.equal(await runBackup(w), "success");
  const run = (await one<{ status: string; total_rows: number; bytes: number; monthly: number; attempts: number; prefix: string; migration: string }>(w, "SELECT * FROM backup_runs WHERE run_date = ?1", DAY))!;
  assert.deepEqual([run.status, run.monthly, run.attempts, run.prefix], ["success", 1, 1, `d1-backups/${DAY}`]);
  assert.ok(run.total_rows >= 1234 && run.bytes > 0);
  const bucket = await w.mf.getR2Bucket("BUCKET");
  const manifest = JSON.parse(await (await bucket.get(`d1-backups/${DAY}/manifest.json`))!.text());
  assert.equal(manifest.format, "sma-r2-json-backup/1");
  assert.ok(manifest.tables.error_log.parts.length >= 3, "the big table is split into parts");
  for (const t of ["users", "programmes", "error_log", "owner_record", "audit_log"].filter((n) => manifest.tables[n]))
    assert.equal(manifest.tables[t].rows, await count(w, t), `${t}: rows in the backup equal the live table`);
  assert.equal(manifest.tables.backup_runs.dataSkipped, true);
  assert.ok(manifest.schema.some((e: { name: string }) => e.name === "resource_chunks"), "the search index table is included");
  // Download everything (as `npm run ops:backup -- fetch` does) and restore into a new, empty local D1.
  backupDir = mkdtempSync(join(tmpdir(), "sma-r2-backup-"));
  writeFileSync(join(backupDir, "manifest.json"), JSON.stringify(manifest));
  for (const t of Object.values(manifest.tables) as { parts: string[] }[]) for (const key of t.parts) {
    const file = join(backupDir, key.replace(`d1-backups/${DAY}/`, ""));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, new Uint8Array(await (await bucket.get(key))!.arrayBuffer()));
  }
  const r = restoreLocal(backupDir);
  assert.equal(r.report.ok, true, r.report.checks.filter((c) => !c.ok).map((c) => `${c.name}: ${c.detail}`).join(" | "));
  assert.ok(r.counts.length >= 70);
  for (const c of r.counts) assert.equal(c.restored, c.backup, `${c.table}: restored ${c.restored}, backup ${c.backup}`);
  assert.equal(r.counts.find((c) => c.table === "error_log")!.restored, manifest.tables.error_log.rows);
  rmSync(backupDir, { recursive: true, force: true });
});

test("retention: the 30 newest daily copies and 12 monthly copies are kept; older copies are deleted from R2", async () => {
  const x = await startWorker();
  try {
    const db = await x.db();
    const bucket = await x.mf.getR2Bucket("BUCKET");
    const today = new Date("2027-06-30T00:00:00Z");
    const dates: string[] = [];
    for (let d = 0; d < 400; d += (d < 60 ? 1 : 7)) dates.push(new Date(today.getTime() - (d + 1) * 86400_000).toISOString().slice(0, 10));
    const firstOfMonth = new Set<string>();
    for (const dt of [...dates].sort()) if (![...firstOfMonth].some((f) => f.slice(0, 7) === dt.slice(0, 7))) firstOfMonth.add(dt);
    for (const dt of dates) {
      await db.prepare("INSERT INTO backup_runs (id, run_date, status, monthly, prefix, started_at, updated_at, finished_at) VALUES (?1, ?2, 'success', ?3, ?4, ?5, ?5, ?5)")
        .bind(crypto.randomUUID(), dt, firstOfMonth.has(dt) ? 1 : 0, `d1-backups/${dt}`, `${dt}T02:30:00.000Z`).run();
      await bucket.put(`d1-backups/${dt}/manifest.json`, "{}");
      await bucket.put(`d1-backups/${dt}/users/00000.json.gz`, "x");
    }
    // Today's backup is already done, so each run deletes one expired copy.
    await db.prepare("INSERT INTO backup_runs (id, run_date, status, monthly, prefix, started_at, updated_at, finished_at) VALUES ('today', '2027-06-30', 'success', 0, 'd1-backups/2027-06-30', ?1, ?1, ?1)").bind("2027-06-30T02:40:00.000Z").run();
    for (let i = 0; i < dates.length; i++) await tick(x, new Date(`2027-06-30T03:${String(10 + (i % 40)).padStart(2, "0")}:00Z`));
    // Today's copy counts as one of the 30 daily copies.
    const rows = (await db.prepare("SELECT run_date, status, monthly FROM backup_runs ORDER BY run_date DESC").all<{ run_date: string; status: string; monthly: number }>()).results;
    const kept = rows.filter((r) => r.status === "success");
    const daily30 = rows.slice(0, 30).map((r) => r.run_date);
    const monthly12 = rows.filter((r) => r.monthly === 1).slice(0, 12).map((r) => r.run_date);
    assert.deepEqual(kept.map((r) => r.run_date).sort(), [...new Set([...daily30, ...monthly12])].sort(), "exactly 30 daily + 12 monthly kept");
    assert.ok(rows.some((r) => r.status === "pruned"));
    for (const r of rows.filter((x) => x.run_date !== "2027-06-30")) {
      const left = await bucket.list({ prefix: `d1-backups/${r.run_date}/` });
      assert.equal(left.objects.length === 0, r.status === "pruned", `${r.run_date} ${r.status}: R2 objects ${left.objects.length}`);
    }
  } finally { await x.dispose(); }
});

test("a failed backup is recorded, alerted once, and retried; the retry succeeds", async () => {
  const x = await startWorker({ env: { ...SECRETS, ADMIN_EMAILS: "ops@example.com" } });
  try {
    const db = await x.db();
    // Binary data cannot be written into the JSON backup: the run must fail loudly, not silently skip it.
    await db.prepare("INSERT INTO error_log (id, at, route, message) VALUES ('blob', '2026-01-01T00:00:00.000Z', 'seed', X'00FF')").run();
    assert.equal(await runBackup(x, "2027-02-01"), "failed");
    const r = (await one<{ error: string; attempts: number }>(x, "SELECT error, attempts FROM backup_runs WHERE run_date = '2027-02-01'"))!;
    assert.match(r.error, /binary data/);
    assert.ok(await one(x, "SELECT 1 FROM error_log WHERE route = 'backup' AND message LIKE 'Backup 2027-02-01 failed%'"));
    assert.ok(await x.waitFor((c) => c.some((m) => m.url.includes("api.resend.com") && m.body.includes("operations alert") && m.body.includes("ops@example.com"))), "alert emailed");
    const mail = alertMails(x).at(-1)!;
    assert.match(mail.body, /backup failed|database backup failed/i);
    assert.doesNotMatch(mail.body, /00FF|blob/i, "no data or error details in the email");
    // Fix the cause; the next run at least 10 minutes later retries from the start and succeeds (attempt 2).
    await db.prepare("DELETE FROM error_log WHERE id = 'blob'").run();
    assert.equal(await runBackup(x, "2027-02-01", "03:30"), "success");
    assert.equal((await one<{ attempts: number }>(x, "SELECT attempts FROM backup_runs WHERE run_date = '2027-02-01'"))!.attempts, 2);
  } finally { await x.dispose(); }
});

test("alerts: more than 20 errors in an hour emails the first ADMIN_EMAILS address once an hour at most; 20 or fewer does not; a failed scheduled job alerts", async () => {
  const x = await startWorker({ env: { ...SECRETS, ADMIN_EMAILS: "first@example.com,second@example.com" } });
  try {
    const db = await x.db();
    const t0 = new Date("2027-03-01T10:00:00Z");
    const errors = async (n: number, when: Date, route = "/api/x") => { for (let i = 0; i < n; i++) await db.prepare("INSERT INTO error_log (id, at, route, message) VALUES (?1, ?2, ?3, 'e')").bind(crypto.randomUUID(), new Date(when.getTime() - i * 1000).toISOString(), route).run(); };
    await errors(20, t0);
    await tick(x, t0);
    assert.equal(alertMails(x).length, 0, "20 errors: no alert (threshold is more than 20)");
    await errors(1, t0);
    await tick(x, new Date(t0.getTime() + 60_000));
    assert.ok(await x.waitFor(() => alertMails(x).length === 1));
    const m = alertMails(x)[0];
    assert.ok(m.body.includes("first@example.com") && !m.body.includes("second@example.com"), "first ADMIN_EMAILS address only");
    assert.match(m.body, /21 errors/);
    // Still over the threshold 30 minutes later: no second email within the hour.
    await errors(30, new Date(t0.getTime() + 30 * 60_000));
    await tick(x, new Date(t0.getTime() + 30 * 60_000));
    assert.equal(alertMails(x).length, 1, "at most one alert an hour");
    // After an hour, with a failed part of the scheduled job: a new alert naming it.
    await errors(1, new Date(t0.getTime() + 62 * 60_000), "cron:lms");
    await tick(x, new Date(t0.getTime() + 62 * 60_000));
    assert.ok(await x.waitFor(() => alertMails(x).length === 2));
    assert.match(alertMails(x)[1].body, /scheduled job had 1 failure\(s\): lms/);
    assert.equal(await count(x, "ops_alerts"), 2);
    // ALERT_ERRORS_PER_HOUR and ALERT_EMAIL override the defaults.
    const y = await startWorker({ env: { ...SECRETS, ALERT_ERRORS_PER_HOUR: "3", ALERT_EMAIL: "alerts@example.com" } });
    try {
      const ydb = await y.db();
      for (let i = 0; i < 4; i++) await ydb.prepare("INSERT INTO error_log (id, at, route, message) VALUES (?1, ?2, 'r', 'e')").bind(crypto.randomUUID(), t0.toISOString()).run();
      await tick(y, new Date(t0.getTime() + 60_000));
      assert.ok(await y.waitFor((c) => c.some((m) => m.url.includes("api.resend.com") && m.body.includes("operations alert") && m.body.includes("alerts@example.com"))));
    } finally { await y.dispose(); }
  } finally { await x.dispose(); }
});

test("a failing exchange-rate service at 05:00 does not stop the backup", async () => {
  // A broken exchange-rate service at 05:00 must not stop anything else.
  const x = await startWorker({ env: { ...SECRETS, ADMIN_EMAILS: "crash@example.com" }, mock: (req) => (req.url.includes("open.er-api") || req.url.includes("exchangerate") ? Promise.reject(new Error("rate service down")) : undefined) as never });
  try {
    await tick(x, new Date("2027-04-01T05:00:00Z"));
    await tick(x, new Date("2027-04-01T05:05:00Z"));
    assert.ok(await one(x, "SELECT 1 FROM backup_runs WHERE run_date = '2027-04-01'"), "the backup still ran");
  } finally { await x.dispose(); }
});

test("Admin > Security reads backups and alerts (GET /api/app/admin/ops): Security area only", async () => {
  const r = await owner.json<{ backups: { enabled: boolean; retention: { daily: number; monthly: number }; runs: { run_date: string; status: string; tables: number }[] }; alerts: { threshold: number; email: string } }>("GET", "/api/app/admin/ops");
  assert.equal(r.backups.enabled, true);
  assert.deepEqual(r.backups.retention, { daily: 30, monthly: 12 });
  assert.ok(r.backups.runs.some((x) => x.run_date === DAY && x.status === "success" && x.tables >= 70));
  assert.deepEqual([r.alerts.threshold, r.alerts.email], [20, "owner@example.com"]);
  const db = await w.db();
  const fid = crypto.randomUUID();
  await db.prepare("INSERT INTO users (id, email, role, status, full_name, created_at, admin_role) VALUES (?1, 'p4-fin@example.com', 'admin', 'active', 'Finance Admin', ?2, 'finance')").bind(fid, new Date().toISOString()).run();
  const fin = await signIn(w, "p4-fin@example.com");
  assert.equal((await fin.get("/api/app/admin/ops")).status, 403, "finance group has no Security area");
  const stu = await signIn(w, "p4-stu@example.com");
  assert.equal((await stu.get("/api/app/admin/ops")).status, 403);
  assert.equal((await w.fetchApi("/api/app/admin/ops")).status, 401);
});
