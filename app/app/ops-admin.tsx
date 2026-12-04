"use client";
// Prompt 04: Admin > Security > Backups and alerts. Read only: the daily D1 backup to R2 (each run, success or
// failure), the retention, and the operations alerts. The server decides everything (GET /api/app/admin/ops).
import { Badge, Card, Empty, Stat, useLoad, when } from "./ui";

type Run = { run_date: string; status: string; monthly: number; attempts: number; total_rows: number; bytes: number; migration: string | null; error: string | null;
  started_at: string; finished_at: string | null; pruned_at: string | null; tables: number };
type Ops = { backups: { enabled: boolean; r2Bound: boolean; switchedOff: boolean; retention: { daily: number; monthly: number }; schedule: string; location: string; runs: Run[] };
  alerts: { threshold: number; email: string | null; errorsLastHour: number; recent: { sentAt: string; to: string; delivered: boolean; reasons: { kind: string; detail: string }[] }[] } };

const size = (b: number) => (b >= 1_048_576 ? `${(b / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const STATUS: Record<string, string> = { success: "completed", running: "pending", failed: "overdue", pruned: "closed" };

export function OpsSettings() {
  const { data, error } = useLoad<Ops>("/api/app/admin/ops");
  if (error) return <Card title="Backups and alerts"><Empty>{error}</Empty></Card>;
  if (!data) return <Card title="Backups and alerts"><Empty>Loading…</Empty></Card>;
  const b = data.backups, a = data.alerts;
  const last = b.runs.find((r) => r.status === "success");
  return (
    <Card title="Backups and alerts">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Daily database backup" value={b.enabled ? "On" : "Off"} note={b.enabled ? b.schedule : b.switchedOff ? "Switched off (D1_BACKUP)" : "Needs the R2 bucket"} />
        <Stat label="Last good backup" value={last ? last.run_date : "None yet"} note={last ? `${last.total_rows} rows · ${size(last.bytes)}` : undefined} />
        <Stat label="Kept" value={`${b.retention.daily} daily`} note={`plus ${b.retention.monthly} monthly copies`} />
        <Stat label="Errors in the last hour" value={a.errorsLastHour} note={`Alert above ${a.threshold}`} tone={a.errorsLastHour > a.threshold ? "alert" : "plain"} />
      </div>
      <p className="mt-3 text-sm text-ink/70">Backups go to the private {b.location}. Alerts go to <b>{a.email ?? "no address set"}</b>, at most once an hour, when errors pass the threshold, a backup fails or the scheduled job fails. Restore steps: docs/ops/RESTORE.md.</p>
      <h3 className="mt-5 font-display font-semibold text-ink">Backup runs</h3>
      {b.runs.length ? <div className="relative -mx-2 mt-2 overflow-x-auto"><table className="w-full min-w-[40rem] text-left text-sm">
        <thead><tr className="border-b border-ink/10 text-ink/70"><th className="px-2 py-2 font-semibold">Date</th><th className="px-2 py-2 font-semibold">Result</th><th className="px-2 py-2 font-semibold">Tables</th><th className="px-2 py-2 font-semibold">Rows</th><th className="px-2 py-2 font-semibold">Size</th><th className="px-2 py-2 font-semibold">Finished</th></tr></thead>
        <tbody>{b.runs.map((r) => <tr key={r.run_date} className="border-b border-ink/[0.06] last:border-0">
          <td className="px-2 py-2 font-semibold">{r.run_date}{r.monthly ? <span className="ml-1 text-ink/60">(monthly)</span> : null}</td>
          <td className="px-2 py-2"><Badge s={STATUS[r.status] ?? r.status} /> <span className="text-ink/70">{r.status === "pruned" ? "deleted (past retention)" : r.status}{r.attempts > 1 ? `, attempt ${r.attempts}` : ""}</span>{r.error ? <span className="block text-brand-red">{r.error}</span> : null}</td>
          <td className="px-2 py-2">{r.tables}</td><td className="px-2 py-2">{r.total_rows}</td><td className="px-2 py-2">{r.bytes ? size(r.bytes) : "–"}</td>
          <td className="px-2 py-2">{r.finished_at ? when(r.finished_at) : "–"}</td></tr>)}</tbody></table></div> : <Empty>No backup has run yet. The first one starts after 02:00 UTC once the R2 bucket is connected.</Empty>}
      <h3 className="mt-5 font-display font-semibold text-ink">Recent alerts</h3>
      {a.recent.length ? <ul className="mt-2 space-y-2 text-sm">{a.recent.map((x) => <li key={x.sentAt} className="rounded-lg bg-ink/[0.03] p-2"><b>{when(x.sentAt)}</b> to {x.to}{x.delivered ? "" : " (not delivered: check the email set-up)"}<ul className="mt-1 list-disc pl-5 text-ink/75">{x.reasons.map((r, i) => <li key={i}>{r.detail}</li>)}</ul></li>)}</ul> : <Empty>No alerts sent.</Empty>}
    </Card>
  );
}
