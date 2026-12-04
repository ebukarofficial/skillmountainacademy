# Restoring the D1 database

Written for Prompt 04 (4 Dec 2026). Commands run from the `sma-site` folder after `npm ci` and `npx wrangler login`. Every restore here goes into a NEW, EMPTY database first, never on top of live data. Backups contain every record (students, payments, sessions, MFA secrets in encrypted form): keep downloaded copies off shared drives, and delete them when finished.

## 1. Which copy to use

| Copy | Where | How far back | Best for |
|---|---|---|---|
| **D1 Time Travel** (built in, nothing to set up) | Cloudflare | any minute in the last **7 days** on the Free plan (30 days on Workers Paid) | "Undo" a mistake from today or this week, to the exact minute |
| **Daily R2 backup** (this prompt) | R2 bucket `sma-files`, folder `d1-backups/<YYYY-MM-DD>/` | 30 daily + 12 monthly copies | Anything older than Time Travel; an independent copy; practice restores |
| **Encrypted off-Cloudflare backup** (Stage 3B, `backup.yml`) | your S3-compatible storage | as long as you keep it | Losing the Cloudflare account; only if you switched it on (`BACKUP_ENABLED`) |

Admin → **Security** → **Backups and alerts** lists every daily backup with its result, size and row count.

**Consistency.** The daily R2 backup reads the tables over about an hour from 02:00 UTC (in small steps, to stay inside the Free plan). A row written during that hour may or may not be in it. For an exact moment, use Time Travel.

## 2. Practice: restore a backup into a local database (do this monthly)

Nothing remote is written. The restore checks:
- schema, triggers and foreign keys;
- every table's row count and the SHA-256 of its rows;
- the owner record, the full-text search index and the migration history.

```
npm run ops:backup -- fetch --date 2026-12-04 --out backups/r2-2026-12-04
npm run ops:backup -- restore --dir backups/r2-2026-12-04
```

- **Expected result:** `PASS` lines, a table of row counts per table (`backup` and `restored`, which must be equal) and `RESTORE VERIFIED`.
- **To inspect the restored database:** add `--keep`. The folder is printed; delete it afterwards.
- **To practise against `wrangler dev`** (no production access): `npm run ops:backup -- fetch --date <today> --local --persist-to <dir> --config <wrangler.jsonc>`.

The first such restore was run on 4 Dec 2026: `docs/ops/RESTORE-DRILL-2026-12-04.md`.

## 3. Restore into staging (rehearsal with real data)

Staging holds production data only if you decide so. The R2 backup is **not anonymised**. For an anonymised copy, use `npm run db:anonymise` (Stage 3B) instead.

1. Download and convert:
   ```
   npm run ops:backup -- fetch --date <YYYY-MM-DD> --out backups/r2-<date>
   npm run ops:backup -- sql --dir backups/r2-<date>
   ```
   This writes `backups/r2-<date>/restore-<date>.sql` and its manifest.
2. Create a NEW empty database. Do not use the existing staging database if it holds anything:
   ```
   npx wrangler d1 create sma-restore-<date>
   ```
3. Import the SQL into it:
   ```
   npx wrangler d1 execute sma-restore-<date> --remote --file backups/r2-<date>/restore-<date>.sql
   ```
   If Cloudflare refuses a statement larger than 100 KB, the conversion printed a warning naming the table. Restore that one locally (section 2) instead.
4. **Check the row counts** against the manifest. Replace `users` with any table:
   ```
   npx wrangler d1 execute sma-restore-<date> --remote --command "SELECT COUNT(*) FROM users"
   ```
5. **Use it from staging:** put its `database_id` into `wrangler.staging.jsonc` and run `npm run staging:check`, then deploy staging (`docs/SMA_STAGE_3B_ENVIRONMENT_SEPARATION.md`).
6. **Afterwards:** `npx wrangler d1 delete sma-restore-<date>`. The Free plan allows 10 databases.

## 4. Restore production

Decide first what was lost and since when. In every case, take a fresh backup of the current state before changing anything:
```
npm run db:backup -- --remote --owner-approved --account-id "<account id>" --database-uuid "<D1 UUID>" --encrypt-for "<your backup public key>"
```
That way even a damaged database can be examined later. Do it at a quiet time, and tell staff that the platform may be unavailable for a few minutes.

### 4a. Within the Time Travel window (7 days on the Free plan): restore in place

1. Find the restore point:
   ```
   npx wrangler d1 time-travel info skillmountainacademy-db --timestamp="2026-12-04T09:30:00+01:00"
   ```
2. Restore to that point:
   ```
   npx wrangler d1 time-travel restore skillmountainacademy-db --timestamp="2026-12-04T09:30:00+01:00"
   ```
   **Write down the bookmark it prints:** restoring to it undoes this restore.
3. Open `https://skillmountainacademy.com/api/status`. `"schema"` → `"status"` must be `compatible`.
4. Sign in to check Admin → Overview and Payments.
5. Payments made after the restore point are no longer in the database, but they are in Paystack. Re-record them from Paystack's transaction list (Admin → Payments → Orders), and check the Paystack webhook log.

### 4b. Older than Time Travel: build a new production database from an R2 backup, then switch to it

The current database is never overwritten. Keep it untouched for at least 30 days.

1. Create a new database, import and verify it: steps 1–4 of section 3, with the database name `skillmountainacademy-db-restored-<date>`. Also run the local practice restore (section 2) on the same backup; it must say `RESTORE VERIFIED`.
2. Compare migrations. The restored database's latest migration (`SELECT name FROM d1_migrations ORDER BY id DESC LIMIT 1`) must equal the Worker's (`/api/status` → `"schema"` → `"expected"`). If it is older, apply the missing migrations to the NEW database with the gated procedure (`docs/SMA_STAGE_3A_PRODUCTION_MIGRATION_CHECKLIST.md`).
3. Switch the Worker to the new database. In `wrangler.jsonc`:
   - keep `"database_name": "skillmountainacademy-db"`;
   - set `"database_id"` to the NEW database's id (`npx wrangler d1 info skillmountainacademy-db-restored-<date>`);
   - then deploy (`npx wrangler deploy`, or push).

   **To go back:** put the old id back and deploy.
4. Check `/api/status`, sign in, and look at Overview, Payments and recent enrolments. Re-record any Paystack payments made after the backup date (4a step 5).
5. Rename nothing, delete nothing. After 30 days and your approval, the old database can be deleted with `npx wrangler d1 delete <old name>`.

### 4c. The Cloudflare account itself is lost

Use the encrypted off-Cloudflare backup and `docs/SMA_STAGE_3A_DISASTER_RECOVERY_RUNBOOK.md`. The daily R2 backups live in the same Cloudflare account, so they are lost with it.

## 5. Settings

| Variable (plain, `wrangler.jsonc` → `vars`) | Default | Meaning |
|---|---|---|
| `D1_BACKUP` | on | `"off"` stops the daily R2 backup |
| `BACKUP_KEEP_DAILY` | `30` | daily copies kept |
| `BACKUP_KEEP_MONTHLY` | `12` | monthly copies kept (the first backup of each month) |
| `ALERT_ERRORS_PER_HOUR` | `20` | alert when more errors than this are recorded in an hour |
| `ALERT_EMAIL` | first of `ADMIN_EMAILS` | where operations alerts go |
