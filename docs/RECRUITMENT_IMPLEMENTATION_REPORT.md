# Careers, Recruitment and Hiring Funnel: Implementation Report (Phases B–G)

Status: **built and tested locally only.** Nothing has been deployed, no production migration has been applied, no vacancy is public, no email has been sent to a real applicant, no staff account has been created, and no grant of recruitment access exists anywhere. Production changes: **zero** (§10).

The Owner's decisions D-R1 to D-R9 were taken as recommended (see `RECRUITMENT_PHASE_A_AUDIT_AND_PLAN.md`):

| Decision | What was built |
|---|---|
| D-R1 HR access | A closed "recruitment" area. Only the Owner holds it; anyone else needs a per-person Owner grant (manager or reviewer). No administrator, including Super Administrators, gains anything automatically. |
| D-R2 Applicant identity | Applicants use one-time email links (30 minutes) and a 2-hour applicant session. No user account, no password, no second authentication system. |
| D-R3 Teaching options | Published and paused programmes from the catalogue; draft programmes only if the Owner switches on "recruit ahead of launch". Retired programmes never. |
| D-R4 AI provider | The existing Workers AI binding and model (`@cf/meta/llama-3.1-8b-instruct-fast`). No new provider, key or account. |
| D-R5 CV handling | CVs and documents are reviewed by people only. They are never sent to AI. |
| D-R6 Publishing | Publishing a vacancy needs a manager or the Owner, with an authenticator-verified session. |
| D-R7 Storage | Uploads use the existing R2 `BUCKET` binding. Tested locally (Miniflare); R2 is not activated in production. Without a bucket, applicants give links instead. |
| D-R8 Retention | Applicant link and session clean-up is on (short-lived rows). Clean-up of the email record is off until the Owner approves. Anonymisation is a manual Owner action. |
| D-R9 Pay | Compensation wording is shown publicly only after the Owner approves that exact wording. Any edit withdraws the approval. |

## 1. What was implemented

**Public careers page (`/careers/`).** The page has:
- the hero with the brief's headline and copy, and the two calls to action, "Explore Opportunities" and "Become an Instructor" (the second filters to teaching roles);
- a "how hiring works" section and the values section;
- the vacancy catalogue, with search and filters for department, employment type, work arrangement and experience level, plus instructor/staff chips;
- a general expression of interest and secure application tracking.

The catalogue lists only vacancies that are published and inside their opening window. Today there are none, so the page shows an honest empty state. A Careers link was added to the site footer and `/careers/` to the sitemap.

**Applicant journey (`/careers/apply/`).** The page is not indexed. The journey runs:
1. **Sign-in by email link.** Protected by Turnstile, limited per IP and per address, and every request gets the same answer whatever the address.
2. **Application in five saved steps:** details, experience, teaching (instructor roles), documents, then review and submit. Applicants can save and come back later.
3. **Teaching evidence.** For each programme chosen: teaching and professional experience, years, qualifications, tools, projects, industry experience, availability and a portfolio link. The programme's name and lifecycle state are stored as they were at that moment.
4. **Documents.** PDF, DOC, DOCX, PNG and JPG files, up to 10 MB each and 8 in total. Each file's content must match its extension.
5. **Five required consents,** with optional marketing consent kept separate.
6. **The role assessment.** It has a start screen and a visible countdown. Answers autosave every 15 seconds and when the applicant leaves a field. Answers are submitted automatically at the deadline, and the server also expires overdue attempts.
7. **After submitting:** a status view, withdrawal, and a request for human review of an assessment issue.

Applicants never see scores, rankings, answer keys, scoring guides or internal notes.

**Vacancy management.**
- Vacancies have the fields the brief lists: department, type, employment type, arrangement, location, level, summary, description, responsibilities, education, required and desirable skills, selection stages, positions, opening and closing dates, and compensation (subject to D-R9).
- Every edit increases the vacancy's version.
- The states are draft, published, paused and closed. Changes use compare-and-set, so two people cannot apply conflicting changes. Pausing, closing and reopening need a reason.
- Publishing needs an authenticator-verified session, a department, an active assessment, programmes (for teaching roles) and a closing date in the future.
- Each vacancy has its own team. Only team members (and the Owner) see its applications.

**Instructor recruitment linked to the catalogue.** Teaching options come from the live catalogue (programmes plus drafts, as D-R3 allows). The catalogue holds 22 distinct programmes today (9 published and 13 drafts not yet published), not 30. The list grows automatically as programmes are published, with no code change.

**Role-specific assessments.**
- Each vacancy has its own versioned assessment, with a rubric of competencies whose weights must total 100.
- Question types: multiple choice, short answer, written, scenario and practical. Each question has points, an optional answer key (multiple choice and short answer) and a scoring guide that applicants never see.
- An optional time limit, passing score and opening/closing window.
- An active version never changes. Applicants are scored against the version they took, and a new version starts as a copy.
- Eight starter templates are included: instructor, software developer, cloud/DevOps, cybersecurity, marketing, admissions, finance and management. A manager copies one and adapts it; nothing is applied automatically.

**Scoring, ranking and fairness.**
- Multiple-choice and keyed short answers are marked automatically.
- Each written, scenario and practical answer is scored separately by Workers AI against its guide. The model must reply in strict JSON. The server then:
  - clamps the score to the question's range;
  - checks that every evidence quote really appears in the answer.
- Uncertain results are **flagged for human review**. The flags are: unanswered, unreadable reply, out of range, evidence not found, no evidence, low confidence, possible instruction injection, AI unavailable and incomplete score.
- A summary call adds strengths, gaps and suggested interview questions. These are advisory.
- Rankings cover **one vacancy and one assessment version** at a time. The order is overall score, then each competency from the highest weight down. Equal candidates share a rank and are marked as tied.
- Flagged evaluations are listed under "awaiting human review" and are **not ranked** until a person reviews them.
- A person's correction is a **new score row** with a reason, linked to the row it supersedes. The original AI row cannot be changed or deleted (database triggers), and every correction is audited.
- After scoring, an application moves only to "awaiting review". Nothing advances, rejects or hires automatically.

**Pipeline.**
- All 19 stages, with an append-only stage history (database triggers).
- Reviewers can move applications through the review and interview stages.
- Managers can also move them to final review, not selected and closed. "Not selected" and "closed" need a reason.
- "Offer issued" can be reached **only** through an Owner-approved hiring decision.
- "Offer accepted" and "hired" need that approval to exist.

**Interviews.**
- Interviews have rounds, proposed or confirmed times (Lagos time), a duration, a location and a panel drawn from active administrators and verified instructors.
- Applicants receive individual invitation and rescheduling emails.
- Panel members, including instructors, get a "Recruitment Interviews" view. It shows the candidate's application and the assessment summary, never the rankings or internal notes.
- The evaluation form rates five criteria from 1 to 5 and records a recommendation (progress, hold or do not progress) and notes.

**Hiring and onboarding.**
1. A manager recommends a hire: job title, department, arrangement, start date, and account type (instructor, or administrator with a group; Super Administrator cannot be chosen).
2. The Owner approves or rejects it with an authenticator-verified session.
3. Approval records the decision, creates an **existing staff invitation** (72 hours), links the two and moves the application to "offer issued", all in one database batch. It then sends the standard invitation email and an offer email.
4. No account exists until the person accepts through the existing `/api/auth/invitations/accept`. An instructor then starts unverified ("application received"); verification and programme eligibility stay with Faculty Management.
5. Approval is refused if an account or a pending invitation already exists for that email.

**Dashboards.** One "Careers and recruitment" workspace serves the Owner, managers, reviewers and panel members. It has:
- **Overview:** the Owner's pending hiring decisions; filters (vacancy, department, stage, assessment state, country, date range); figures for published vacancies, applications, assessments completed with a completion rate, average score, shortlisted, interviews scheduled, offers and hires; the pipeline by stage; applications not moved for 7 days; results by vacancy and by country; and a CSV export (managers and the Owner, authenticator-verified, protected against spreadsheet formula injection).
- **Vacancies:** editor, team, assessment builder with templates, and ranking.
- **Applications:** filters, search and pagination; the full record with documents, answers and evidence; scores and their history; corrections; scoring again; stage changes with history; review requests; interviews; the hire recommendation; internal notes; and, for the Owner, anonymisation.
- **My interviews.**
- **Access and settings** (Owner only): grant and revoke recruitment roles, the recruitment settings, and the record of applicant emails.

The tab appears only for the Owner, people holding a recruitment role, and interview panel members. The planned-workspaces note on the Owner's overview now points to it.

**Notifications.** Every email to an applicant is individual and recorded in `recruitment_outbox`; there is no bulk sending.
- **Emails sent:** application received, assessment received, interview invitation and rescheduling, not selected, closed, offer, and the assessment reminder (off by default).
- **Emails never include** scores or rankings.
- **Sign-in link emails** are stored with the link removed.
- **Staff alerts** about new applications go only to the vacancy's team.

**Scheduled work (every 5 minutes, existing cron).** Each run expires up to 3 overdue attempts and scores 1 waiting attempt. One claim on a compare-and-set means only one scorer works on an attempt at a time. Reminders go out in the morning, only if the Owner has switched them on, and at most once per application.

## 2. Files

New:
- `migrations/0019_recruitment.sql`
- `src/server/lms/recruitment.ts`: pure rules (stages, permissions, rubric checks, combining, ranking, auto-marking, reply validation)
- `src/server/lms/recruitment-ai.ts`: prompts, policy and `scoreAttempt`
- `src/server/lms/data/recruitment.ts`: all SQL
- `src/server/lms/routes/careers.ts`: public and applicant routes
- `src/server/lms/routes/recruitment.ts`: staff routes and `recruitmentTick`
- `app/careers/page.tsx`, `app/careers/careers-client.tsx`, `app/careers/apply/page.tsx`, `app/careers/apply/apply-client.tsx`
- `app/app/recruitment-admin.tsx` (staff workspace and interview views), `app/app/recruitment-templates.ts`
- `tests/recruitment.test.ts` (REC.1–REC.16)
- `docs/RECRUITMENT_IMPLEMENTATION_REPORT.md` (this report)

Changed:
- **Server:**
  - `src/server/lms/index.ts`: registers the routes;
  - `permissions.ts`: the recruitment area and its route rows;
  - `retention.ts`: three categories and a not-automated entry;
  - `routes/coursework.ts`: exports `readCapped`;
  - `src/server/cron.ts`: calls `recruitmentTick`;
  - `src/server/schema-version.ts`: expected migration 0019.
- **Frontend:**
  - `app/app/admin.tsx`: the recruitment tab;
  - `app/app/instructor.tsx`: an Interviews tab shown only to panel members;
  - `app/app/admin-home.tsx`: the HR note;
  - `app/site-parts.tsx`: footer link;
  - `app/sitemap.ts`.
- **Database tooling:**
  - `scripts/db/rollback.mts`: compatibility entry for 0019 with two read-only checks;
  - `scripts/db/anonymise.mts`: a rule for every new table and column, and the new append-only triggers handled in the isolated copy only;
  - `scripts/db/classification.mts`: backup class for every new table;
  - `db/schema.expected.json`: regenerated;
  - `docs/lms/API.md`: regenerated.
- **Tests, updated for the new migration and not weakened:**
  - migration and trigger lists in `db-preflight`, `db-recovery`, `db-gate`, `stage3b-gates`, `stage3c-staging`, `stageB-catalogue`, `stageD-pricing`, `stageD1-integrity` and `stageE4-payment-race`. The placeholder "future" migration moved from 0019 to 0020.
  - `db-anonymise`: the re-created protective trigger count is now 8.
  - `lms7`: the public careers routes are listed explicitly, and the test now also requires every `/api/careers/me*` route to refuse requests without an applicant session.
  - `stage3c-staging`: the upgrade rehearsal now expects the 23 new, empty recruitment tables.
  - `db-preflight`: expects the two applicant short-lived tables in the disposable class, and the new record tables as institutional.

## 3. Migrations

One migration: `0019_recruitment.sql`. It is **additive**: 23 new tables, their indexes and 4 append-only triggers (no update or delete on `assessment_scores` and `recruitment_stage_history`). No existing table is altered. It holds no data changes and no UPDATE statements; `npm run db:check` passes. It was applied only to local test databases and the local preview database. Rollback: an older Worker would leave careers unreachable, so the rollback tool asks for two read-only checks before going below 0019 (open applications, assessments in progress).

## 4. Endpoints

**Public:**
- `GET /api/careers/vacancies`
- `GET /api/careers/vacancies/:slug`
- `GET /api/careers/programmes`
- `POST /api/careers/link`
- `POST /api/careers/verify`
- `POST /api/careers/logout`

**Applicant session only** (`/api/careers/me…`):
- the profile;
- applications: create, read, update, documents (upload and delete), submit, withdraw, review request;
- the assessment: read, start, answers, submit.

**Staff** (`/api/app/recruitment/…`, 37 routes, area "recruitment", every handler checks the grant and the team):
- me, access (grant and revoke), policy, options;
- vacancies (list, create, read, edit, status, team, new assessment version, rankings);
- assessments (save, activate);
- applications (list, read, document, stage, notes, override, rescore, interviews, hire);
- reviews (resolve);
- interviews (edit, read, evaluation), my-interviews;
- decisions (list, decide);
- reports and export;
- outbox;
- anonymising an applicant.

The full list is in `docs/lms/API.md`.

## 5. AI provider and cost

**Provider.** The existing Workers AI binding (`AI`) and model `@cf/meta/llama-3.1-8b-instruct-fast`, called through the existing `runModel`. No new provider, key or paid service was added, and **AI scoring has not run in production**. Locally it was exercised only against a mock model in the tests. Until the Worker with this code is deployed and the Owner publishes a vacancy, scoring is a **tested prototype, not an operating service**.

**Cost per application.** An application with five written answers makes about six calls: five item calls (about 900 input and 150 output tokens each) and one summary call (about 2,000 input and 400 output tokens). That is roughly 6,500 input and 1,150 output tokens, about 67 neurons, or **about US$0.0007 per application** at Cloudflare's published rate for this model ($0.045 per million input tokens and $0.384 per million output tokens).

**Daily cap and free allowance.** The cap is 150 AI calls a day by default, about 25 applications, which is about 1,700 neurons. Workers AI includes 10,000 free neurons a day per account. That allowance is **shared with the student Revision Assistant**, so the cap keeps recruitment well inside it.
- When the day's cap is used up, the attempt waits, and the 5-minute schedule scores it once the next day's allowance starts.
- The Owner can change the cap. A cap of 0 switches AI scoring off: written answers are then flagged "AI unavailable" and people score them.

**What reaches AI.** Only the assessment answers, the question and the scoring guide. The prompt fences the answer as untrusted data. CVs, documents, contact details and names are never sent.

## 6. Permission changes

- A new area, `recruitment`, that is **not** part of any administrator group's areas, so no group gains access. Each handler checks the Owner, or an active grant, and team membership.
- New table `recruitment_access`. Grants and revocations are Owner-only, need an authenticator-verified session, need a reason, and are audited.
- Instructors can reach only `my-interviews`, `interviews/:id` and their own evaluation, and only for interviews they sit on.
- **No existing administrator received any new access.** HR access is not operational until the Owner grants it to named people.

## 7. Tests

`tests/recruitment.test.ts` covers REC.1–REC.17 (17 of 17 pass). It runs the real Worker on an isolated local D1 and R2, with mocked email and a mocked Workers AI model:
- REC.1: recruitment is closed to Super, unassigned and group administrators without an Owner grant.
- REC.2: catalogue programme options (9 published by default; drafts only with the Owner's switch; 22 distinct).
- REC.3: the vacancy lifecycle and publish rules, all audited.
- REC.4: the public catalogue, its filters, and that drafts, closed and expired vacancies are never offered.
- REC.5: a complete instructor application, including programme evidence snapshots, the CV, an upload with the wrong content (rejected) and consent.
- REC.6: applicants see only their own records, never scores, rankings or notes; applicant and staff sessions are separate.
- REC.7: scoring with the vacancy's own weights, with evidence and versions recorded. The AI never sees the name, email or location, and answer keys and guides never reach the applicant.
- REC.8: incomplete, unreadable and injected answers are flagged for human review.
- REC.9: ranking per vacancy and version, with the tie-break; reviewers see only their own vacancies.
- REC.10: a human override is a new row with a reason; the AI row cannot be edited.
- REC.11: stage rules by role, reasons and history; interviewers see only their own interview.
- REC.12: a manager recommends; only the Owner approves (with the authenticator code); the existing invitation is created, with no account until it is accepted.
- REC.13: reports with filters and scope; the export needs the code and escapes formulas.
- REC.14: anonymisation.
- REC.15: the pure rules.
- REC.16: 0019 applies over 0018 and keeps existing records.
- REC.17: a daily cap of 0 hands written answers to people (no model call); the stored link email holds no link; applicant emails carry no score.

Not covered by an automated test: a concurrent second scorer (the guard is a compare-and-set on `score_status`, checked by code review) and the next-day retry after the cap is used up.

Full-suite results, lint, type checks, build, CSP, secret scan, `db:check` and the bundle size are recorded in §11.

## 8. Security

- No second authentication system. Applicant links and sessions are separate, hashed, single-purpose tokens:
  - the cookie is `HttpOnly`, `Secure`, `SameSite=Strict` and scoped to `/api/careers`;
  - links expire in 30 minutes and work once; sessions last 2 hours.
- Every change request is checked for the same origin (CSRF protection). Link requests use Turnstile and rate limits, and the answer is the same whatever the address, so it does not reveal who has applied.
- **Prompt injection.**
  - Answers are fenced as untrusted data and the rules tell the model to ignore instructions inside them.
  - Any score must be supported by quotes that really appear in the answer.
  - Suspected injection is flagged for a person, never trusted.
  - Scores outside the question's range are clamped and flagged.
- Server-side permission checks on every route, a team scope on every record and Owner-only sensitive actions. Publishing, grants, the policy, export, hiring decisions and anonymisation also need an authenticator-verified session.
- Append-only scores and stage history (database triggers), and audit entries for every staff action, including each document opened.
- Uploads are checked for extension, size and real content type, stored under private keys and served only to the team.
- **Retention policy:**
  - applicant link and session clean-up: on;
  - clean-up of the email record: off (default 365 days, minimum 90) until the Owner approves;
  - applicant records: never deleted automatically. The Owner anonymises them once every application is closed or decided. Anonymising removes personal details, answers, documents, sessions and the email record; the staging copy is anonymised the same way.

## 9. Limitations (honest status)

- **AI scoring:** a tested prototype (mock model), not an operating service (§5). Accuracy and fairness have not been measured on real answers. The Owner should review the first real evaluations before relying on rankings.
- **HR access:** not operational until the Owner grants roles. Today only the Owner can use the workspace.
- **Live vacancies:** none. The careers page shows an empty state until a vacancy is published.
- **Emails:** applicant emails use the existing Resend integration. They were tested against a mock only; none were sent.
- **Document uploads:** need R2 to be activated in production (a separate, gated decision). Until then, applicants give links instead.
- **Interviews:** times are proposed and confirmed by email. There is no calendar integration or video-meeting creation.
- **Not built:** bias auditing across groups (no protected characteristics are collected, by design), offer letters as documents, and reference collection.
- **Duplicate check:** the duplicate-account check at approval is by email only.

## 10. Production changes

**Zero.** No deployment, no production D1 migration, no secret or configuration change, no DNS change, no production authentication change, no vacancy published, no email sent, no account or invitation created, no AI provider connected, no paid usage. The workspace also contains other changes not yet approved for production. **Do not deploy the whole workspace.** Recruitment needs its own reviewed release and migration 0019 applied through the gated procedure.

## 11. Verification

- **Full suite:** 497 tests, run once on this workspace, with 6 failures:
  - two known failures that were there before this work and are unrelated: "3B.1 staging configuration … account_id is not pinned", and a backup-shipping test that hard-codes the November folder (`/2026/11/`) and fails since December;
  - one failure I caused myself: I stopped a local process during the run, which broke an owner-transition test;
  - three test expectations that needed updating for 0019. I updated them and re-ran those files: `db-anonymise`, `owner-transition`, `stage3c-staging` (25 of 25 pass), `recruitment` (17 of 17), `db-gate` (14 of 14).
- **Lint and type checks** (app and Worker): clean.
- **`npm run build`:** passes, with `/careers` and `/careers/apply` built as static pages; CSP check passes (33 pages).
- **Secret scan:** passes. **`db:check`:** passes (19 migration files). **API docs:** regenerated.
- **Worker bundle:** 445.7 KiB minified, within the internal 512 KiB budget (370,175 bytes before recruitment).
- **Local preview** (wrangler dev on a local database with demonstration data; nothing remote): the careers page at desktop and mobile size, the instructor filter, signed-out apply, the applicant hub and status, the Owner workspace (overview, vacancies, vacancy editor with ranking, applications, a scored application with evidence, interviews, access and settings) and the instructor interview evaluation.
  - No horizontal overflow at any size.
  - An administrator without a grant sees no recruitment tab, and the API refuses them (403).
  - The only console messages were the CSP report-only notice, the expected 401 from the signed-out check, the Turnstile script being unreachable in this sandbox, and an existing owner-console 403 for the audit summary.
