# Test restore, 4 Dec 2026 (local only)

**What was restored.** A copy of the local preview database: the demonstration records used for the dashboard and recruitment screenshots, at migration `0020_operations.sql`. 1,600 synthetic `error_log` rows were added so that one table needed several parts. Nothing came from production, and nothing remote was touched.

**How.**
1. Started `wrangler dev` with a local R2 bucket.
2. Triggered the 5-minute schedule by hand. The daily backup started on the first run and finished on the 12th, which would be about an hour in production: 78 tables, 1,790 rows, 41 compressed parts, about 101 KB.
3. Ran:
   ```
   npm run ops:backup -- fetch --date 2026-12-04 --local …
   npm run ops:backup -- restore --dir …
   ```

**Result: RESTORE VERIFIED.** Every check passed:
- schema identical (78 tables, 71 indexes, 17 triggers);
- triggers restored;
- no foreign-key violations;
- every table's row count and SHA-256 of its rows identical;
- critical records identical;
- the owner record usable;
- the full-text search index passed SQLite's integrity check;
- migration history restored (latest `0020_operations.sql`, compatible with this Worker).

Row counts, counted before the backup and in the restored database:

| Table | Before backup | After restore |
|---|---:|---:|
| app_settings | 1 | 1 |
| applicant_sessions | 1 | 1 |
| applicants | 4 | 4 |
| application_programmes | 1 | 1 |
| applications | 4 | 4 |
| assessment_attempts | 3 | 3 |
| assessment_items | 4 | 4 |
| assessment_responses | 8 | 8 |
| assessment_scores | 3 | 3 |
| assessments | 2 | 2 |
| audit_log | 31 | 31 |
| auth_sessions | 8 | 8 |
| auth_tokens | 2 | 2 |
| d1_migrations | 20 | 20 |
| departments | 2 | 2 |
| enrolments | 2 | 2 |
| error_log | 1602 | 1602 |
| id_sequences | 2 | 2 |
| instructor_programmes | 1 | 1 |
| interview_panel | 2 | 2 |
| interviews | 1 | 1 |
| mfa_factors | 1 | 1 |
| mfa_recovery_codes | 10 | 10 |
| owner_record | 1 | 1 |
| programme_admissions | 8 | 8 |
| programme_drafts | 21 | 21 |
| programmes | 9 | 9 |
| rate_limits | 4 | 4 |
| recruitment_outbox | 3 | 3 |
| recruitment_rankings | 1 | 1 |
| recruitment_stage_history | 4 | 4 |
| schools | 6 | 6 |
| staff_assignments | 3 | 3 |
| staff_invitations | 2 | 2 |
| users | 7 | 7 |
| vacancies | 3 | 3 |
| vacancy_programmes | 1 | 1 |
| vacancy_team | 2 | 2 |
| 40 other tables (empty in this copy) | 0 | 0 |
| **Total, 78 tables** | **1790** | **1790** |

`backup_runs` was empty before the backup. Its rows (the running backup itself) are deliberately not copied into the backup, only its schema.
