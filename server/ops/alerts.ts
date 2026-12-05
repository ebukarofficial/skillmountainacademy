// Operations alerting (Prompt 04, audit finding F11). Checked on every scheduled run (cheap: three small queries).
// One email, at most once an hour, to the alert address when any of these is true:
//   - more than ALERT_ERRORS_PER_HOUR (default 20) new error_log rows in the last hour;
//   - a daily backup failed since the last alert;
//   - a part of the scheduled job failed since the last alert (error_log routes "cron:*", written by src/server/cron.ts).
// Address: ALERT_EMAIL, otherwise the first of ADMIN_EMAILS, otherwise ADMIN_EMAIL (owner decision, default).
// The email holds counts and the names of what failed, never personal data or error details; those are in
// Admin > Security > Backups and alerts. Every alert is recorded in ops_alerts.
import type { AppEnv } from "../env";
import { esc, notice, sendEmail } from "../email";
import { siteUrl } from "../env";

export const ALERT_INTERVAL_MIN = 60;
const int = (v: string | undefined, lo: number, hi: number, d: number) => { const n = Number(v); return v && Number.isInteger(n) && n >= lo && n <= hi ? n : d; };
export const alertThreshold = (env: Pick<AppEnv, "ALERT_ERRORS_PER_HOUR">) => int(env.ALERT_ERRORS_PER_HOUR, 1, 100_000, 20);
export const alertEmail = (env: Pick<AppEnv, "ALERT_EMAIL" | "ADMIN_EMAILS" | "ADMIN_EMAIL">) =>
  (env.ALERT_EMAIL ?? "").trim() || (env.ADMIN_EMAILS ?? "").split(",").map((s) => s.trim()).find(Boolean) || (env.ADMIN_EMAIL ?? "").trim() || null;

export type Reason = { kind: "errors" | "backup_failed" | "cron_failed"; count: number; detail: string };
export type AlertResult = { action: "none" | "sent" | "suppressed" | "no_address"; reasons: Reason[] };

export async function alertTick(env: AppEnv, now = new Date()): Promise<AlertResult> {
  if (!env.DB) return { action: "none", reasons: [] };
  const db = env.DB;
  const hourAgo = new Date(now.getTime() - 3600_000).toISOString();
  const last = await db.prepare("SELECT sent_at FROM ops_alerts ORDER BY sent_at DESC LIMIT 1").first<{ sent_at: string }>();
  // Backup and cron failures are reported once: only those after the last alert.
  const sinceAlert = last?.sent_at ?? "0000";
  const threshold = alertThreshold(env);
  const errors = (await db.prepare("SELECT COUNT(*) AS n FROM error_log WHERE at > ?1").bind(hourAgo).first<{ n: number }>())?.n ?? 0;
  const cron = (await db.prepare("SELECT route, COUNT(*) AS n FROM error_log WHERE at > ?1 AND at > ?2 AND route LIKE 'cron%' GROUP BY route").bind(hourAgo, sinceAlert).all<{ route: string; n: number }>()).results;
  const backups = (await db.prepare("SELECT run_date, attempts FROM backup_runs WHERE status = 'failed' AND finished_at > ?1 ORDER BY run_date DESC").bind(sinceAlert).all<{ run_date: string; attempts: number }>().catch(() => ({ results: [] as { run_date: string; attempts: number }[] }))).results;
  const reasons: Reason[] = [];
  if (errors > threshold) reasons.push({ kind: "errors", count: errors, detail: `${errors} errors were recorded in the last hour (alert threshold: ${threshold}).` });
  if (backups.length) reasons.push({ kind: "backup_failed", count: backups.length, detail: `The daily database backup failed: ${backups.map((b) => `${b.run_date} (attempt ${b.attempts})`).join(", ")}.` });
  const cronN = cron.reduce((a, r) => a + r.n, 0);
  if (cronN) reasons.push({ kind: "cron_failed", count: cronN, detail: `The scheduled job had ${cronN} failure(s): ${cron.map((r) => r.route.replace(/^cron:?/, "") || "job").join(", ")}.` });
  if (!reasons.length) return { action: "none", reasons };
  const to = alertEmail(env);
  if (!to) return { action: "no_address", reasons };
  // At most one alert an hour: claim the slot atomically, then send.
  const id = crypto.randomUUID();
  const claim = await db.prepare(`INSERT INTO ops_alerts (id, sent_at, to_email, reasons_json, delivered) SELECT ?1, ?2, ?3, ?4, 0
    WHERE NOT EXISTS (SELECT 1 FROM ops_alerts WHERE sent_at > ?5)`).bind(id, now.toISOString(), to, JSON.stringify(reasons), new Date(now.getTime() - ALERT_INTERVAL_MIN * 60_000).toISOString()).run();
  if (!claim.meta?.changes) return { action: "suppressed", reasons };
  const ok = await sendEmail(env, {
    to, subject: `Skill Mountain Academy: operations alert (${reasons.map((r) => r.kind.replace("_", " ")).join(", ")})`,
    html: notice("Operations alert", `<p>The platform found something that needs a look:</p><ul>${reasons.map((r) => `<li>${esc(r.detail)}</li>`).join("")}</ul>
      <p>Details: ${esc(siteUrl(env))}/app/login/ → Security → Backups and alerts, and Recent errors. You will not get another alert for at least an hour.</p>`),
  });
  await db.prepare("UPDATE ops_alerts SET delivered = ?2 WHERE id = ?1").bind(id, ok ? 1 : 0).run();
  return { action: "sent", reasons };
}

// For Admin > Security (read only).
export async function opsOverview(env: AppEnv) {
  const db = env.DB!;
  const runs = (await db.prepare("SELECT run_date, status, monthly, attempts, total_rows, bytes, migration, error, started_at, finished_at, pruned_at, tables_json FROM backup_runs ORDER BY run_date DESC LIMIT 45")
    .all<Record<string, string | number | null>>()).results.map(({ tables_json, ...r }) => ({ ...r, tables: (JSON.parse(String(tables_json ?? "[]")) as unknown[]).length }));
  const alerts = (await db.prepare("SELECT sent_at, to_email, reasons_json, delivered FROM ops_alerts ORDER BY sent_at DESC LIMIT 10").all<{ sent_at: string; to_email: string; reasons_json: string; delivered: number }>()).results
    .map((a) => ({ sentAt: a.sent_at, to: a.to_email, delivered: !!a.delivered, reasons: JSON.parse(a.reasons_json) as Reason[] }));
  const errorsLastHour = (await db.prepare("SELECT COUNT(*) AS n FROM error_log WHERE at > ?1").bind(new Date(Date.now() - 3600_000).toISOString()).first<{ n: number }>())?.n ?? 0;
  return { runs, alerts, errorsLastHour };
}
