-- 0020: operations (Prompt 04, 4 Dec 2026). ADDITIVE ONLY: two new tables; no existing table or row changes.
--   backup_runs  one row per daily in-Worker D1 backup to R2 (src/server/ops/backup.ts): progress, result, size, error.
--                The backup is written in small steps on the existing 5-minute schedule, so each run stays inside the
--                Workers Free plan limits. Kept: 30 daily copies and the first copy of each of the last 12 months
--                (older copies are deleted from R2 and the row is marked 'pruned').
--   ops_alerts   one row per operations alert email (too many errors in an hour, a failed backup, a failed scheduled
--                job), so alerts are sent at most once an hour and the owner can see what was sent.

CREATE TABLE IF NOT EXISTS backup_runs (
  id            TEXT PRIMARY KEY,
  run_date      TEXT NOT NULL UNIQUE,
  status        TEXT NOT NULL CHECK (status IN ('running', 'success', 'failed', 'pruned')),
  monthly       INTEGER NOT NULL DEFAULT 0,
  attempts      INTEGER NOT NULL DEFAULT 1,
  prefix        TEXT NOT NULL,
  tables_json   TEXT NOT NULL DEFAULT '[]',
  cursor_table  INTEGER NOT NULL DEFAULT 0,
  cursor_rowid  INTEGER NOT NULL DEFAULT 0,
  part_no       INTEGER NOT NULL DEFAULT 0,
  total_rows    INTEGER NOT NULL DEFAULT 0,
  bytes         INTEGER NOT NULL DEFAULT 0,
  migration     TEXT,
  error         TEXT,
  started_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  finished_at   TEXT,
  pruned_at     TEXT
);
CREATE INDEX IF NOT EXISTS backup_runs_status ON backup_runs(status, run_date);

CREATE TABLE IF NOT EXISTS ops_alerts (
  id            TEXT PRIMARY KEY,
  sent_at       TEXT NOT NULL,
  to_email      TEXT NOT NULL,
  reasons_json  TEXT NOT NULL,
  delivered     INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ops_alerts_sent ON ops_alerts(sent_at);
