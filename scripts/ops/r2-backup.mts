// Restore tools for the daily in-Worker D1 backups in R2 (Prompt 04; Worker side: src/server/ops/backup.ts).
//
//   npm run ops:backup -- fetch   --date 2026-12-04 [--bucket sma-files] [--out backups/r2-2026-12-04]
//       Downloads one day's backup from the PRODUCTION R2 bucket with Wrangler (read only: `wrangler r2 object get`).
//       manifest.json first, then every part it lists. Needs `npx wrangler login`. Add --local [--persist-to dir]
//       [--config wrangler.jsonc] to read a LOCAL (wrangler dev) bucket instead, for practice runs.
//   npm run ops:backup -- restore --dir backups/r2-2026-12-04 [--keep]
//       Converts the backup into the Stage 3A logical SQL format (scripts/db/dump.mts), imports it into a NEW, EMPTY,
//       isolated LOCAL D1 and verifies it with the Stage 3A checks (schema, triggers, foreign keys, every table's row count
//       and SHA-256 of its rows, critical records, FTS5 index, migration history). Prints the row counts per table: in
//       the backup and in the restored database. Nothing remote is written.
//   npm run ops:backup -- sql     --dir backups/r2-2026-12-04
//       Only writes restore-<date>.sql and its manifest, for loading into a staging or new production database
//       (docs/ops/RESTORE.md). Treat the SQL as confidential: it contains every record.
import { gunzipSync } from "node:zlib";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { basename, dirname, join, resolve } from "node:path";
import { criticalOf, FORMAT, renderSql, sha256File, tableHash, type Manifest, type SchemaEntry, type TableInfo } from "../db/dump.mts";
import { CLASSIFICATION, isInstitutional } from "../db/classification.mts";
import { verifyRestore } from "../db/restore.mts";
import { localTarget, query, ROOT } from "../db/d1.mts";
import { isMain } from "../db/args.mts";

export const R2_FORMAT = "sma-r2-json-backup/1";
type R2Manifest = { format: string; database: string; runDate: string; startedAt: string; finishedAt: string; migration: string | null; schema: SchemaEntry[];
  tables: Record<string, { rows: number; columns: string[]; parts: string[]; virtual?: boolean; dataSkipped?: boolean }>; totals: { tables: number; rows: number } };

export function readR2Manifest(dir: string): R2Manifest {
  const f = join(resolve(dir), "manifest.json");
  if (!existsSync(f)) throw new Error(`${f} not found: a backup without manifest.json is incomplete (or not downloaded).`);
  const m = JSON.parse(readFileSync(f, "utf8")) as R2Manifest;
  if (m.format !== R2_FORMAT) throw new Error(`Unknown backup format ${m.format}; expected ${R2_FORMAT}.`);
  return m;
}

// Local path of a part key: the key without its "d1-backups/<date>/" prefix, under dir.
const partPath = (dir: string, m: R2Manifest, key: string) => join(resolve(dir), key.replace(`d1-backups/${m.runDate}/`, ""));

// Turns a downloaded R2 backup into a Stage 3A backup file (SQL) and manifest. Returns the SQL file path.
export function toStage3A(dir: string): { file: string; manifestFile: string; manifest: Manifest; r2: R2Manifest } {
  const m = readR2Manifest(dir);
  const data = new Map<string, { columns: string[]; rows: unknown[][] }>();
  const warnings: string[] = [];
  for (const e of m.schema.filter((x) => x.type === "table")) {
    const info = m.tables[e.name];
    if (!info) throw new Error(`Table ${e.name} is in the schema but not in the manifest.`);
    const rows: unknown[][] = [];
    for (const key of info.parts) {
      const p = partPath(dir, m, key);
      if (!existsSync(p)) throw new Error(`Part ${key} is missing (expected at ${p}).`);
      const part = JSON.parse(gunzipSync(readFileSync(p)).toString("utf8")) as { table: string; columns: string[]; rows: unknown[][] };
      if (part.table !== e.name || JSON.stringify(part.columns) !== JSON.stringify(info.columns)) throw new Error(`Part ${key} does not belong to table ${e.name}.`);
      rows.push(...part.rows);
    }
    if (rows.length !== info.rows) throw new Error(`Table ${e.name}: the parts hold ${rows.length} rows, the manifest says ${info.rows}.`);
    if (info.dataSkipped) warnings.push(`Rows of ${e.name} are not in this backup (by design; it changes while the backup runs).`);
    data.set(e.name, { columns: info.columns, rows });
  }
  const migrations = (data.get("d1_migrations")?.rows ?? []).map((r) => r[(data.get("d1_migrations")!.columns).indexOf("name")] as string);
  const outDir = resolve(dir);
  const file = join(outDir, `restore-${m.runDate}.sql`);
  const header = { created_at: m.startedAt, source: `r2:${m.database}:${m.runDate}`, migration: m.migration ?? "none" };
  const { sql, warnings: w2 } = renderSql(m.schema, data, header);
  writeFileSync(file, sql, { mode: 0o600 });
  const tables: Record<string, TableInfo> = {};
  for (const e of m.schema.filter((x) => x.type === "table")) {
    const d = data.get(e.name)!;
    tables[e.name] = { rows: d.rows.length, columns: d.columns, sha256: tableHash(d.rows), ...(/^CREATE\s+VIRTUAL/i.test(e.sql) ? { virtual: true } : {}) };
  }
  const classes: Manifest["classes"] = {};
  for (const [n, x] of Object.entries(tables)) { const c: string = CLASSIFICATION[n]?.class ?? "unclassified"; classes[c] = { tables: (classes[c]?.tables ?? 0) + 1, rows: (classes[c]?.rows ?? 0) + x.rows }; }
  const rows = Object.values(tables).reduce((a, x) => a + x.rows, 0);
  const manifest: Manifest = {
    format: FORMAT, createdAt: m.startedAt, source: { kind: "r2", database: m.database, label: `daily backup ${m.runDate}` },
    migration: { latest: m.migration, applied: migrations.length }, schema: m.schema, tables,
    totals: { tables: Object.keys(tables).length, rows, institutionalRows: Object.entries(tables).filter(([n]) => isInstitutional(n)).reduce((a, [, x]) => a + x.rows, 0) },
    classes, critical: criticalOf(data), triggers: m.schema.filter((e) => e.type === "trigger").map((e) => e.name), indexes: m.schema.filter((e) => e.type === "index").length,
    file: { name: basename(file), bytes: statSync(file).size, sha256: sha256File(file) }, warnings: [...warnings, ...w2],
  };
  const manifestFile = `${file}.manifest.json`;
  writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 });
  return { file, manifestFile, manifest, r2: m };
}

// Restores into a new local D1, verifies, and returns the per-table counts (backup vs restored).
export function restoreLocal(dir: string, opts: { keep?: boolean; isolatedDir?: string } = {}) {
  const { file, r2 } = toStage3A(dir);
  const report = verifyRestore(file, { keep: true, isolatedDir: opts.isolatedDir, reportFile: `${file}.restore-report.json` });
  const counts: { table: string; backup: number; restored: number | null }[] = [];
  if (report.checks.some((c) => c.name === "import" && c.ok)) {
    const t = localTarget(join(report.isolatedDir, "db"), { reuse: true });
    const names = r2.schema.filter((e) => e.type === "table").map((e) => e.name);
    const res = query(t, names.map((n) => `SELECT COUNT(*) AS n FROM "${n.replace(/"/g, '""')}"`).join("; "));
    names.forEach((n, i) => counts.push({ table: n, backup: r2.tables[n].rows, restored: Number((res[i]?.[0] as { n: number } | undefined)?.n ?? NaN) }));
  }
  if (!opts.keep) spawnSync("rm", ["-rf", opts.isolatedDir ? join(report.isolatedDir, "db") : report.isolatedDir]);
  return { report, counts, sqlFile: file };
}

export function fetchBackup(date: string, out: string, bucket = "sma-files", local?: { persistTo?: string; config?: string }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("--date must be YYYY-MM-DD.");
  if (!/^[a-z0-9][a-z0-9-]{1,62}$/.test(bucket)) throw new Error("--bucket is not a valid bucket name.");
  const dir = resolve(out);
  mkdirSync(dir, { recursive: true });
  const get = (key: string, file: string) => {
    mkdirSync(dirname(file), { recursive: true });
    const where = local ? ["--local", ...(local.persistTo ? ["--persist-to", resolve(local.persistTo)] : []), ...(local.config ? ["-c", resolve(local.config)] : [])] : ["--remote"];
    const r = spawnSync("npx", ["wrangler", "r2", "object", "get", `${bucket}/${key}`, "--file", file, ...where], { cwd: ROOT, encoding: "utf8", env: { ...process.env, WRANGLER_SEND_METRICS: "false" } });
    if (r.status !== 0) throw new Error(`Could not download ${key}: ${(r.stderr || r.stdout).split("\n").find((l) => /error/i.test(l)) ?? "wrangler failed"}`);
  };
  get(`d1-backups/${date}/manifest.json`, join(dir, "manifest.json"));
  const m = readR2Manifest(dir);
  let n = 0;
  for (const t of Object.values(m.tables)) for (const key of t.parts) { get(key, partPath(dir, m, key)); n++; }
  return { dir, parts: n, rows: m.totals.rows };
}

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2);
  const cmd = args[0];
  const val = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
  try {
    if (cmd === "fetch") {
      const date = val("--date") ?? "";
      const r = fetchBackup(date, val("--out") ?? join("backups", `r2-${date}`), val("--bucket") ?? "sma-files",
        args.includes("--local") ? { persistTo: val("--persist-to"), config: val("--config") } : undefined);
      console.log(`Downloaded ${r.parts} parts (${r.rows} rows) into ${r.dir}. Confidential: keep it off shared drives.`);
    } else if (cmd === "restore" || cmd === "sql") {
      const dir = val("--dir");
      if (!dir) throw new Error("--dir <folder with manifest.json> is required.");
      if (cmd === "sql") { const r = toStage3A(dir); console.log(`Wrote ${r.file} and ${basename(r.manifestFile)} (${r.manifest.totals.rows} rows, migration ${r.manifest.migration.latest}).`); }
      else {
        const r = restoreLocal(dir, { keep: args.includes("--keep") });
        for (const c of r.report.checks) console.log(`${c.ok ? "PASS" : "FAIL"}  ${c.name}: ${c.detail}`);
        console.log("\nTable                                   backup  restored");
        for (const c of r.counts) console.log(`${c.table.padEnd(38)} ${String(c.backup).padStart(7)} ${String(c.restored).padStart(9)}${c.restored === c.backup ? "" : "   MISMATCH"}`);
        console.log(`\nCompatibility with this Worker: ${r.report.compatibility.status} - ${r.report.compatibility.detail}`);
        console.log(r.report.ok ? "RESTORE VERIFIED" : "RESTORE NOT VERIFIED");
        process.exit(r.report.ok ? 0 : 1);
      }
    } else {
      console.error("Usage: npm run ops:backup -- fetch --date YYYY-MM-DD [--bucket sma-files] [--out dir] [--local --persist-to dir --config file] | restore --dir <dir> [--keep] | sql --dir <dir>");
      process.exit(2);
    }
  } catch (e) { console.error(`FAIL: ${(e as Error).message}`); process.exit(1); }
}
