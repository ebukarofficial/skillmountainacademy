// Prompt 04: operations status for Admin > Security > Backups and alerts (read only). Security area (Super
// Administrators and the owner; Read-only Reporting does not hold it). Rate limited per administrator.
import { ok, route } from "../api";
import { Repo } from "../../repo";
import { backupsEnabled, retention, BACKUP_PREFIX, START_HOUR_UTC } from "../../ops/backup";
import { alertEmail, alertThreshold, opsOverview } from "../../ops/alerts";

route("GET", "/api/app/admin/ops", ["admin"], async (c) => {
  await new Repo(c.db).limitOrThrow(`ops-view:${c.user.id}`, 60, 600);
  const o = await opsOverview(c.env);
  return ok({
    backups: { enabled: backupsEnabled(c.env), r2Bound: !!c.env.BUCKET, switchedOff: c.env.D1_BACKUP === "off", retention: retention(c.env),
      schedule: `Daily, starting ${String(START_HOUR_UTC).padStart(2, "0")}:00 UTC, in small steps every 5 minutes`, location: `R2 bucket, folder ${BACKUP_PREFIX}/<date>/`, runs: o.runs },
    alerts: { threshold: alertThreshold(c.env), email: alertEmail(c.env), errorsLastHour: o.errorsLastHour, recent: o.alerts },
  });
});
