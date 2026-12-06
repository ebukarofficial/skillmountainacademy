// Daily D1 backup into R2 (Prompt 04, audit finding F3). Runs inside the Worker on the existing 5-minute schedule.
//
// Why in steps: the Workers Free plan allows about 10 ms of CPU and 50 D1 queries per scheduled run. Reading and
// compressing a whole database in one run would not fit, so each run does at most QUERY_BUDGET reads of ROWS_PER_PART
// rows, writes each read as one gzip-compressed JSON part to R2, records its progress in backup_runs, and the next run
// continues. A typical run of the whole database finishes within an hour of 02:00 UTC (03:00 Lagos).
//
// Layout in the BUCKET (private; never served publicly):
//   d1-backups/<YYYY-MM-DD>/schema.json                 the schema at the start (sqlite_master, as the Stage 3A tools read it)
//   d1-backups/<YYYY-MM-DD>/<table>/<00000>.json.gz     { table, columns, rows: [[...], ...] }, in rowid order
//   d1-backups/<YYYY-MM-DD>/manifest.json               written LAST: format, migration, every table's row count, columns and
//                                                       part keys. A backup without a manifest is incomplete.
// Restore: scripts/ops/restore-r2-backup.mts turns a downloaded backup into the Stage 3A SQL format and loads it into a
// local D1 (docs/ops/RESTORE.md).
//
// Consistency: the tables are read over several minutes, not as one snapshot. Rows written during the backup window may
// or may not be included. For an exact point in time use D1 Time Travel (docs/ops/RESTORE.md); this backup is the
// independent copy you keep for 30 days and 12 months.
//
// Retention (owner decision, default): the 30 most recent daily backups, plus the first backup of each of the last
// 12 months. Older copies are deleted from R2 (a little each run) and their row is marked 'pruned'.
import type { AppEnv } from "../env";

export const BACKUP_FORMAT = "sma-r2-json-backup/1";
export const BACKUP_PREFIX = "d1-backups";
export const ROWS_PER_PART = 500;
export const QUERY_BUDGET = 10;       // row reads per scheduled run
export const START_HOUR_UTC = 2;      // a quiet hour
export const MAX_ATTEMPTS = 3;        // per day
const STUCK_HOURS = 6;
const RETRY_AFTER_MIN = 10;
// Tables whose rows are not copied (their schema is): this table changes while the backup runs.
const SKIP_DATA = new Set(["backup_runs"]);
const FTS5_SHADOWS = ["data", "idx", "content", "docsize", "config"];

export type Retention = { daily: number; monthly: number };
const int = (v: string | undefined, lo: number, hi: number, d: number) => { const n = Number(v); return v && Number.isInteger(n) && n >= lo && n <= hi ? n : d; };
export const retention = (env: Pick<AppEnv, "BACKUP_KEEP_DAILY" | "BACKUP_KEEP_MONTHLY">): Retention =>
  ({ daily: int(env.BACKUP_KEEP_DAILY, 1, 365, 30), monthly: int(env.BACKUP_KEEP_MONTHLY, 0, 120, 12) });
// On whenever there is a database and an R2 bucket; D1_BACKUP="off" switches it off.
export const backupsEnabled = (env: AppEnv) => !!env.DB && !!env.BUCKET && env.D1_BACKUP !== "off";

export type SchemaEntry = { type: string; name: string; tbl_name: string; sql: string };
type TableState = { name: string; rows: number; parts: string[]; columns: string[] | null; done: boolean; virtual?: boolean; skipData?: boolean };
export type BackupRun = { id: string; run_date: string; status: "running" | "success" | "failed" | "pruned"; monthly: number; attempts: number; prefix: string;
  tables_json: string; cursor_table: number; cursor_rowid: number; part_no: number; total_rows: number; bytes: number; migration: string | null;
  error: string | null; started_at: string; updated_at: string; finished_at: string | null; pruned_at: string | null };

const q = (id: string) => `"${id.replace(/"/g, '""')}"`;
const iso = (d: Date) => d.toISOString();
const minutesSince = (at: string, now: Date) => (now.getTime() - Date.parse(at)) / 60_000;

async function gzip(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function readSchema(db: D1Database): Promise<SchemaEntry[]> {
  const all = (await db.prepare("SELECT type, name, tbl_name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY rowid").all<SchemaEntry>()).results;
  const shadows = new Set<string>();
  for (const e of all) {
    const m = e.sql.match(/^CREATE\s+VIRTUAL\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["`[]?(\w+)["`\]]?\s+USING\s+(\w+)/i);
    if (!m) continue;
    if (m[2].toLowerCase() !== "fts5") throw new Error(`virtual table ${m[1]} uses ${m[2]}; only fts5 is supported`);
    for (const s of FTS5_SHADOWS) shadows.add(`${m[1]}_${s}`);
  }
  return all.filter((e) => !shadows.has(e.name));
}

const check = (table: string, v: unknown) => {
  if (v === null || typeof v === "string") return v;
  if (typeof v === "number") { if (Number.isInteger(v) && !Number.isSafeInteger(v)) throw new Error(`table ${table} holds an integer beyond 2^53`); return v; }
  throw new Error(`table ${table} holds binary data, which this backup does not support`);
};

async function start(env: AppEnv, today: string, now: Date): Promise<BackupRun | null> {
  const db = env.DB!;
  const schema = await readSchema(db);
  for (const e of schema) if (e.type === "table" && /WITHOUT\s+ROWID/i.test(e.sql)) throw new Error(`table ${e.name} is WITHOUT ROWID`);
  const prefix = `${BACKUP_PREFIX}/${today}`;
  await env.BUCKET!.put(`${prefix}/schema.json`, JSON.stringify(schema), { httpMetadata: { contentType: "application/json" } });
  const tables: TableState[] = schema.filter((e) => e.type === "table").map((e) => ({ name: e.name, rows: 0, parts: [], columns: null, done: false,
    ...(/^CREATE\s+VIRTUAL/i.test(e.sql) ? { virtual: true } : {}), ...(SKIP_DATA.has(e.name) ? { skipData: true } : {}) }));
  const migration = await db.prepare("SELECT name FROM d1_migrations ORDER BY id DESC LIMIT 1").first<{ name: string }>().then((r) => r?.name ?? null).catch(() => null);
  await db.prepare(`INSERT INTO backup_runs (id, run_date, status, prefix, tables_json, migration, started_at, updated_at) VALUES (?1, ?2, 'running', ?3, ?4, ?5, ?6, ?6)
    ON CONFLICT(run_date) DO NOTHING`).bind(crypto.randomUUID(), today, prefix, JSON.stringify(tables), migration, iso(now)).run();
  return db.prepare("SELECT * FROM backup_runs WHERE run_date = ?1").bind(today).first<BackupRun>();
}

// One step of a running backup. Returns true when the backup is complete.
async function step(env: AppEnv, run: BackupRun, now: Date): Promise<boolean> {
  const db = env.DB!, bucket = env.BUCKET!;
  const tables = JSON.parse(run.tables_json) as TableState[];
  let ti = run.cursor_table, rowid = run.cursor_rowid, part = run.part_no, bytes = run.bytes, total = run.total_rows, reads = 0;
  while (ti < tables.length && reads < QUERY_BUDGET) {
    const t = tables[ti];
    if (t.skipData) { t.done = true; ti++; rowid = 0; part = 0; continue; }
    const res = await db.prepare(`SELECT rowid AS "__rowid", * FROM ${q(t.name)} WHERE rowid > ?1 ORDER BY rowid LIMIT ${ROWS_PER_PART}`).bind(rowid).all<Record<string, unknown>>();
    reads++;
    const rows = res.results;
    if (rows.length) {
      const columns = t.columns ?? Object.keys(rows[0]).filter((k) => k !== "__rowid");
      const values = rows.map((r) => columns.map((c) => check(t.name, r[c])));
      const key = `${run.prefix}/${t.name}/${String(part).padStart(5, "0")}.json.gz`;
      const body = await gzip(JSON.stringify({ table: t.name, columns, rows: values }));
      await bucket.put(key, body, { httpMetadata: { contentType: "application/gzip" } });
      t.columns = columns; t.parts.push(key); t.rows += rows.length;
      bytes += body.byteLength; total += rows.length; part++;
      rowid = Number(rows[rows.length - 1].__rowid);
    }
    if (!rows.length && !t.columns && reads < QUERY_BUDGET) {
      // An empty table: record its column names anyway, so a restore reproduces it exactly.
      t.columns = (await db.prepare(`PRAGMA table_info(${q(t.name)})`).all<{ name: string }>()).results.map((c) => c.name);
      reads++;
    }
    if (rows.length < ROWS_PER_PART) { t.done = true; ti++; rowid = 0; part = 0; }
  }
  const done = ti >= tables.length;
  await db.prepare("UPDATE backup_runs SET tables_json = ?2, cursor_table = ?3, cursor_rowid = ?4, part_no = ?5, bytes = ?6, total_rows = ?7, updated_at = ?8 WHERE id = ?1 AND status = 'running'")
    .bind(run.id, JSON.stringify(tables), ti, rowid, part, bytes, total, iso(now)).run();
  if (!done) return false;
  // Finish: the manifest is written last, so a backup without one is visibly incomplete.
  const schemaObj = await bucket.get(`${run.prefix}/schema.json`);
  const schema = schemaObj ? (JSON.parse(await schemaObj.text()) as SchemaEntry[]) : [];
  const manifest = {
    format: BACKUP_FORMAT, database: "skillmountainacademy-db", runDate: run.run_date, startedAt: run.started_at, finishedAt: iso(now), migration: run.migration,
    note: "Tables were read over several minutes (not one snapshot). Rows of backup_runs are not copied (its schema is).",
    schema, tables: Object.fromEntries(tables.map((t) => [t.name, { rows: t.rows, columns: t.columns ?? [], parts: t.parts, ...(t.virtual ? { virtual: true } : {}), ...(t.skipData ? { dataSkipped: true } : {}) }])),
    totals: { tables: tables.length, rows: total, compressedBytes: bytes },
  };
  const m = JSON.stringify(manifest);
  await bucket.put(`${run.prefix}/manifest.json`, m, { httpMetadata: { contentType: "application/json" } });
  // The first successful backup of a calendar month is that month's long-term copy.
  const month = run.run_date.slice(0, 7);
  const hasMonthly = await db.prepare("SELECT 1 FROM backup_runs WHERE monthly = 1 AND substr(run_date, 1, 7) = ?1 AND id != ?2 AND status IN ('success', 'pruned')").bind(month, run.id).first();
  await db.prepare("UPDATE backup_runs SET status = 'success', finished_at = ?2, updated_at = ?2, monthly = ?3, bytes = ?4, error = NULL WHERE id = ?1 AND status = 'running'")
    .bind(run.id, iso(now), hasMonthly ? 0 : 1, bytes + m.length).run();
  return true;
}

async function fail(env: AppEnv, run: BackupRun, now: Date, e: unknown) {
  const msg = String((e as Error)?.message ?? e).slice(0, 300);
  await env.DB!.prepare("UPDATE backup_runs SET status = 'failed', error = ?2, finished_at = ?3, updated_at = ?3 WHERE id = ?1").bind(run.id, msg, iso(now)).run();
  await env.DB!.prepare("INSERT INTO error_log (id, at, route, message) VALUES (?1, ?2, 'backup', ?3)").bind(crypto.randomUUID(), iso(now), `Backup ${run.run_date} failed (attempt ${run.attempts}): ${msg}`).run().catch(() => undefined);
}

// Deletes the oldest copy outside the retention, a bounded amount per run. Returns the run date pruned (or null).
export async function pruneOne(env: AppEnv, now: Date, keep = retention(env)): Promise<string | null> {
  const db = env.DB!, bucket = env.BUCKET!;
  const done = (await db.prepare("SELECT id, run_date, status, monthly, prefix FROM backup_runs WHERE status IN ('success', 'failed') ORDER BY run_date DESC").all<Pick<BackupRun, "id" | "run_date" | "status" | "monthly" | "prefix">>()).results;
  const ok = done.filter((r) => r.status === "success");
  const keepIds = new Set([...ok.slice(0, keep.daily).map((r) => r.id), ...ok.filter((r) => r.monthly === 1).slice(0, keep.monthly).map((r) => r.id)]);
  const today = iso(now).slice(0, 10);
  // Candidates: successful copies outside both windows; failed partial copies once they are older than the daily window.
  const cutoff = iso(new Date(now.getTime() - keep.daily * 86400_000)).slice(0, 10);
  const victim = done.filter((r) => r.run_date !== today && !keepIds.has(r.id) && (r.status === "success" || r.run_date < cutoff)).at(-1);
  if (!victim) return null;
  for (let page = 0; page < 3; page++) {
    const list = await bucket.list({ prefix: `${victim.prefix}/`, limit: 1000 });
    if (list.objects.length) await bucket.delete(list.objects.map((o) => o.key));
    if (!list.truncated) {
      await db.prepare("UPDATE backup_runs SET status = 'pruned', pruned_at = ?2, updated_at = ?2 WHERE id = ?1").bind(victim.id, iso(now)).run();
      return victim.run_date;
    }
  }
  return null; // more objects than one run deletes: continue next run
}

export type TickResult = { action: "disabled" | "waiting" | "started" | "progress" | "completed" | "failed" | "idle"; pruned?: string | null; runDate?: string };

export async function backupTick(env: AppEnv, now = new Date()): Promise<TickResult> {
  if (!backupsEnabled(env)) return { action: "disabled" };
  const db = env.DB!;
  const today = iso(now).slice(0, 10);
  let run = await db.prepare("SELECT * FROM backup_runs WHERE run_date = ?1").bind(today).first<BackupRun>();
  let action: TickResult["action"] = "idle";
  try {
    if (!run) {
      if (now.getUTCHours() < START_HOUR_UTC) return { action: "waiting" };
      run = await start(env, today, now);
      action = "started";
    } else if (run.status === "failed" && run.attempts < MAX_ATTEMPTS && minutesSince(run.updated_at, now) >= RETRY_AFTER_MIN) {
      // Retry from the beginning (part keys are deterministic, so earlier parts are overwritten).
      await db.prepare("UPDATE backup_runs SET status = 'running', attempts = attempts + 1, cursor_table = 0, cursor_rowid = 0, part_no = 0, total_rows = 0, bytes = 0, error = NULL, finished_at = NULL, updated_at = ?2, tables_json = ?3 WHERE id = ?1 AND status = 'failed'")
        .bind(run.id, iso(now), JSON.stringify((JSON.parse(run.tables_json) as TableState[]).map((t) => ({ ...t, rows: 0, parts: [], columns: null, done: false })))).run();
      run = await db.prepare("SELECT * FROM backup_runs WHERE id = ?1").bind(run.id).first<BackupRun>();
      action = "started";
    }
    if (run && run.status === "running") {
      if (minutesSince(run.started_at, now) > STUCK_HOURS * 60) throw new Error(`did not finish within ${STUCK_HOURS} hours`);
      const complete = await step(env, run, now);
      return { action: complete ? "completed" : action === "started" ? "started" : "progress", runDate: today };
    }
  } catch (e) {
    if (run) await fail(env, run, now, e);
    else await db.prepare("INSERT INTO error_log (id, at, route, message) VALUES (?1, ?2, 'backup', ?3)").bind(crypto.randomUUID(), iso(now), `Backup ${today} could not start: ${String((e as Error)?.message ?? e).slice(0, 300)}`).run().catch(() => undefined);
    return { action: "failed", runDate: today };
  }
  // Nothing to back up right now: use the run to delete one expired copy.
  const pruned = await pruneOne(env, now).catch(() => null);
  return { action, pruned, runDate: today };
}
