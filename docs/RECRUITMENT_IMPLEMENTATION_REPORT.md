# Recruitment, Careers Portal and Talent Assessment: Final Delivery Report

Built and tested locally only. Production has not been modified (§20). This report follows the 20 delivery items of the master implementation prompt ("AI-powered recruitment, careers portal and talent assessment system"). That prompt replaces the earlier careers brief wherever the two differ. The changes made because of it are flagged **(new brief)**.

---

## 1. Architecture audit findings

The full audit is in `docs/RECRUITMENT_PHASE_A_AUDIT_AND_PLAN.md`. The points that shaped the build:

- **Platform.** A Cloudflare Worker with a D1 database and a statically exported Next.js site. Migrations ran up to `0018_payment_reconciliation.sql`; recruitment adds `0019_recruitment.sql`.
- **Authentication.** Email-link sessions with an optional authenticator (MFA). "Strong" actions call `requireStrongAuth`. The Owner is identified by `OWNER_EMAIL` together with the owner record.
- **Permissions.** Default-deny, with administrator groups by area (`permissions.ts`). **There was no HR group.** Recruitment is therefore a new **closed** area. It is held only by the Owner and by people the Owner grants a role to (§11).
- **Existing pieces reused:**
  - departments;
  - staff invitations (the only way accounts are created for staff);
  - Resend email through `sendEmail`;
  - Workers AI through `runModel`;
  - R2 private storage with upload content checks;
  - `audit_log`;
  - Turnstile and rate limits;
  - the cron schedule.
- **Programme catalogue.** The catalogue holds **22 distinct programmes** today: 9 published and 13 drafts that are not yet published. That is not 30, and several names in the brief's list (for example AI Video Production and AI Data Annotation) are not in the live catalogue. The live catalogue stays the source of truth. Nothing is hard-coded or duplicated.

## 2. All implemented features

- **Public portal at `/career`, unlisted** (new brief):
  - The page contains:
    - the brief's heading and supporting text;
    - the educational philosophy and what we expect of employees;
    - "How we assess applications", which explains auto-scoring, AI-assisted review, human review and that candidates' own statements are unverified;
    - values;
    - the vacancy directory, with search, filters (category, department, employment type, arrangement, experience level) and teaching/staff chips;
    - a general expression of interest and secure tracking.
  - It is not linked from the navigation, footer or sitemap, and it is marked `noindex, nofollow`.
  - It invents no awards, accreditation, partners, benefits or salaries.
- **Vacancy management.** Owners and managers can create, edit, publish, pause, close, reopen, **archive** and **duplicate** vacancies (new brief). Each vacancy has a **job category**, a department, positions, employment type, work arrangement, experience level, minimum qualifications, required and preferred skills, responsibilities, an assessment rubric, interview stages, a deadline, and pay wording that is shown only when the Owner approves it. It also has an ID, slug, version, created and modified by, publication date, and a **vacancy history** read from the audit log.
- **Instructor recruitment by programme.** A vacancy can cover one or many programmes from the live catalogue.
- **Applications.** The applicant works through the brief's stages with save-and-resume:
  1. Personal information, including a GitHub profile.
  2. Professional background: profile, employment history, education, years of experience, certifications.
  3. Skills and experience: technical skills, professional competencies, motivation or cover letter, adjustments, how they heard about the role.
  4. Teaching, for instructor roles: programmes, teaching and professional experience, **teaching methodology**, **evidenced outcomes**, availability, **preferred arrangement**, portfolio.
  5. CV and portfolio uploads, with an **upload progress bar**.
  6. Review and consent.
  7. The role-specific assessment.
  8. A confirmation showing the application reference.

  Duplicates are prevented: one application per vacancy, and one open general expression of interest. Candidates can still apply to different vacancies.
- **Role-specific AI-assisted assessment** (§7), including **AI-drafted questions** that a person edits and approves (new brief).
- **Scoring, ranking, human review, correction, reassessment, appeals** (§9). Rankings now have filters and an append-only **ranking history** (new brief).
- **Pipeline.** All 18 stages in the brief are covered (§10 lists the mapping). New stages: **offer prepared**, **offer declined** and **additional information requested**. Every move records the previous stage, the new stage, who made it, when, and a reason where one is required.
- **Additional information requested** (new brief). The applicant sees the request, edits their application, and sends it back. The application then returns to the stage it was at.
- **Interviews.** Rounds, confirmed or proposed times, duration, location and an assigned panel. Also **interview questions** and **evaluation document uploads** (new brief), a 5-criterion evaluation form, recommendations and follow-up interviews.
- **Offer workflow.** A recommendation moves the application to "offer prepared". The Owner approves or rejects it. Approval issues the existing staff invitation and moves the application to "offer sent". After that come "offer accepted" or "offer declined", then "hired".
- **Accommodations** (new brief). A reviewer can grant extra assessment time before the attempt starts. The server deadline includes it.
- **Communication.** Every applicant email is individual and recorded. There are templates for each status the brief lists. Status emails are **held until the Owner switches recruitment emails on**, and each kind can be switched off (§14).
- **Analytics** (§10).
- **Retention.** Anonymisation is an Owner action. Clean-up schedules are configurable and are off where approval is still pending (§13).
- **Position transfer.** Design only, in `docs/RECRUITMENT_POSITION_TRANSFER_DESIGN.md`. Nothing for it is built.

## 3. Public careers URL and local preview instructions

**URL.** `https://skillmountainacademy.com/career/` once deployed. Applicants continue at `/career/apply/`. **It is not live; nothing has been deployed.**

**Local preview.** Use your own local machine and a local database only. Nothing below touches production.

```sh
npm ci && npm run build
npx wrangler d1 migrations apply skillmountainacademy-db --local --persist-to .wrangler/preview
npx wrangler dev --persist-to .wrangler/preview --var OWNER_EMAIL:you@example.com
# open http://127.0.0.1:8787/career/  (vacancies appear once one is published locally)
```

For staff screens, sign in locally as the Owner (email link, printed to the console when Resend is not configured), then go to Administration → **Careers and recruitment**. The screenshots delivered with this report came from such a local preview, using **demonstration records inserted into the local database only**. Those records are not in the code, the migration or the tests.

## 4. Vacancy management functionality

- **States.** Draft → published → paused → closed → archived. Reopening a closed or archived vacancy returns it to draft. Every change is compare-and-set and audited; pausing, closing, reopening and archiving need a reason.
- **Publishing.** Needs an authenticator-verified session, a department, an active assessment, programmes (for teaching roles) and a future closing date.
- **Duplicating.** Creates a new draft. The details, programmes and latest assessment are copied as a draft version 1. Dates and pay approval are not copied.
- **Archived vacancies.** Hidden from the working list, available under "Archived", and read-only.
- **History.** Each vacancy has a history panel listing created, edited, published, paused, closed, reopened, archived and duplicated events, plus team changes, with who and when.

## 5. Programme catalogue integration

- **Source of options.** Teaching options come from the live `programmes` table, plus `programme_drafts` when the Owner allows drafts. Published and paused programmes are offered by default; retired programmes never are.
- **New programmes.** A new programme appears automatically, with no code change.
- **Snapshots.** Each application stores the programme name and lifecycle state as they were when chosen, so later catalogue changes don't rewrite history.
- **Reporting and ranking.** Ranking can be filtered by programme expertise, and the reports show instructor applications per programme.

## 6. Candidate application functionality

See §2. In addition:
- Applicants never see scores, rankings, answer keys, scoring guides or reviewer notes.
- The assessment shows its countdown **only when a time limit is configured**. Answers autosave every 15 seconds, and the attempt is submitted automatically at the deadline. The server also expires overdue attempts.
- Withdrawal, review requests and appeals are available, with a confirmation email for withdrawal (held while emails are off).
- No passwords, bank or payment details, identity documents, photos, or protected characteristics are requested.

## 7. AI assessment capabilities

- **Per-vacancy, versioned assessments.** Each has a rubric of competencies whose weights must total 100 and are fully configurable. Question types:
  - multiple choice;
  - short answer;
  - written explanation;
  - scenario, case study or problem-solving;
  - practical task, portfolio or teaching demonstration.
- **Practical work.** Can also be uploaded as a work sample or linked in the answer.
- **Templates.** Eight starter templates are included: instructor, software developer, cloud/DevOps, cybersecurity, marketing, admissions, finance and management. A manager copies one and adapts it.
- **AI-drafted questions** (new brief). Workers AI drafts 3–6 questions from the vacancy's own description, skills, programmes and rubric.
  - The output is validated: competencies are mapped to the rubric, points are clamped to 5–20, and too-short drafts are dropped.
  - Drafts are shown marked "AI draft" and **nothing is saved** until a person saves and activates the version.
  - Managers only, and draft versions only.
  - Counts against the daily cap.
- **Scoring:**
  - Multiple-choice and keyed short answers are marked in code.
  - Each written, scenario or practical answer gets one AI call against its scoring guide and must return strict JSON. The score is clamped, and every evidence quote must appear in the answer.
  - Uncertain results are flagged for a person. The flags are: unanswered, unreadable reply, out of range, evidence not found, no evidence, low confidence, possible injection, AI unavailable and incomplete.
  - A summary call adds strengths, gaps and interview questions. These are advisory.
- **AI failure and retry** (new brief). A failed call is retried once at once. If it fails again, the attempt goes back in the queue (`score_tries`). After 3 failures, the affected answers are flagged "AI unavailable" for people to score. No score is invented.
- **Transparency.** Candidates are told before applying, in the consent step and in the assessment invitation. Staff screens show "AI-assisted" or "reviewed by a person" on every score. They also list the candidate's own statements under "not verified", and record the model and prompt version.

## 8. AI provider and model used

- **Provider and model.** The existing **Cloudflare Workers AI** binding (`AI`), model `@cf/meta/llama-3.1-8b-instruct-fast`, called through the existing `runModel`. No new provider, key, account or paid service was added.
- **Connected?** **No, not in any live environment.** In this workspace, every AI path was tested only against a **mock model** in the automated tests. Treat the AI scoring and drafting as a **tested prototype, not an operating service**, until the Worker is deployed and the Owner reviews real results.
- **Cost.** About US$0.0007 per application, from roughly six calls (≈6,500 input and 1,150 output tokens, at Cloudflare's published $0.045 per million input and $0.384 per million output tokens for this model).
- **Daily cap.** 150 AI calls a day by default, about 25 applications, which is about 1,700 neurons. That sits well inside Workers AI's free 10,000 neurons a day, which are **shared with the student Revision Assistant**. A cap of 0 switches AI off, and people then score every written answer.

## 9. Scoring and ranking methodology

- **Scoring.**
  - Item points become competency percentages.
  - The weighted sum gives an overall score out of 100, using the rubric version the candidate took.
  - A competency with nothing scorable makes the result incomplete, and it is flagged.
- **Ranking.**
  - Rankings cover **one vacancy and one assessment version** at a time, never across roles.
  - Only completed, unflagged evaluations are ranked. Incomplete or flagged ones are listed as "Not ranked: incomplete or awaiting human review".
  - Order: overall score, then each competency from the highest weight down. Candidates equal on every figure share a rank and are marked tied.
- **Ranking display:**
  - rank and name;
  - reference;
  - overall score and each competency score (the competencies are the vacancy's own, for example technical, communication or practical);
  - stated experience;
  - AI summary;
  - completion date;
  - stage and interview status.
- **Filters** (new brief):
  - order: highest, lowest, most experience, application date;
  - stage;
  - programme expertise;
  - interview status;
  - minimum years of experience;
  - application date range.

  Filters narrow what is shown and never renumber ranks. The applications list adds filters for assessment completion and score order.
- **Corrections and history.**
  - A person's correction is a **new score row** with a reason. The AI row cannot be changed or deleted (database triggers).
  - The ranking is recalculated whenever it is read.
  - **Each recalculation after a score is added is kept as an append-only snapshot** (`recruitment_rankings`, new brief), visible as "Ranking history".
- **Never automatic.** No one is rejected or advanced automatically. After scoring, an application moves only to "awaiting human review".

## 10. Dashboard integrations by role

All recruitment screens sit in the existing administration dashboard (a "Careers and recruitment" tab). There is no separate dashboard.

| Role | What they get |
|---|---|
| **Owner** | Everything. The overview shows: open vacancies, applications, completed assessments with the completion rate, awaiting review, average score, shortlisted, interviews, offers and **offers accepted** (with the acceptance rate), hires, **interview conversion**, **time to shortlist and time to hire**, **score distribution**, **applications by programme**, **source and department activity**, results by vacancy and country, and stalled stages. Also: filters, CSV export, pending hiring decisions, access grants, recruitment settings, the email record and anonymisation. |
| **Super Admin** | **Only with an Owner grant**, like any administrator. With a manager grant they manage vacancies, review and compare candidates, shortlist, schedule interviews, record feedback, recommend hires and manage stages. They can never grant access, approve hires or change Owner authority. |
| **HR / recruitment staff** | The same workspace, scoped by grant. **Managers** create and manage vacancies and assessments, set every stage short of an approved offer, recommend hires and export. **Reviewers** review candidates, correct scores with a reason, shortlist, request information, schedule interviews, and handle reference checks, accommodations and appeals. Both see only vacancies whose team they are on, and they get no financial, academic or student data. |
| **Other administrators** | Nothing. There is no tab, and every API call is refused (403), including direct calls. |
| **Instructors and evaluators** | Only interviews they are assigned to, in a "Recruitment Interviews" tab. They see the candidate's application, the assessment summary and the interview questions, and can record an evaluation and upload evaluation documents. They never see rankings, other evaluations or notes. |
| **Students** | Nothing. |

**Stage mapping** (the brief's 18 stages to stored stages):

| Brief stage | Stored stage |
|---|---|
| Application received | submitted |
| Application validation | server checks at submission, plus "additional information requested" |
| AI assessment pending | awaiting_assessment |
| AI assessment completed | assessment_completed |
| Awaiting human review | awaiting_review |
| Shortlisted | shortlisted |
| Interview scheduled | interview_invited / interview_scheduled |
| First interview completed | interview_completed |
| Technical or teaching demonstration | practical_evaluation |
| Final interview | final_review |
| Reference verification | reference_check |
| Offer prepared | offer_prepared |
| Offer sent | offer_issued |
| Offer accepted | offer_accepted |
| Offer declined | offer_declined |
| Hired | hired |
| Unsuccessful | not_selected |
| Withdrawn | withdrawn |

## 11. Permission changes

- **New area.** `recruitment`, which is in **no** administrator group, so no one gains access automatically.
- **Who has access.** Each handler checks for the Owner, or for an active grant in `recruitment_access` (manager or reviewer) together with vacancy-team membership.
- **Grants.** Granting and revoking are Owner-only, need an authenticator-verified session, need a reason, and are audited.
- **Instructors.** Can reach only their own interviews, the evaluation and the interview documents.
- **New routes.** Seven staff routes were added (duplicate, history, draft questions, ranking history, accommodation, and interview document upload and download). They are in the permission table under the same closed area.
- **No existing administrator received any access.** HR access is **not operational until the Owner grants it** to named people.

## 12. Database migrations

**`0019_recruitment.sql`** is additive. It creates **24 new tables**, their indexes and **6 append-only triggers**, on scores, stage history and ranking snapshots. **No existing table is altered**, and it contains no data changes.

**Revised before release.** For the new brief, 0019 was extended in place, not followed by a 0020. It now includes: archived status, category, duplicated_from, the new stages, the new candidate fields, extra minutes, score tries, appeal kind, interview questions, interview documents, held emails and ranking snapshots.
- **Why this is safe.** 0019 has **never been applied anywhere except disposable local test databases**: not production and not staging. The rule against editing applied migrations is therefore not broken. If you prefer, I can split the additions into a separate 0020 before release.
- **Updated alongside:** the schema file, the rollback compatibility checks, the anonymisation rules for every new table and column, and the backup classes.

## 13. Security controls

- **Applicant access.** A separate, single-purpose system that creates no accounts:
  - hashed one-time links that expire after 30 minutes;
  - a 2-hour applicant session, `HttpOnly; Secure; SameSite=Strict`, limited to `/api/careers`;
  - Turnstile, and rate limits per IP and per address;
  - the same answer whatever the address, so it reveals nothing about who has applied.
- **Requests.** Same-origin checks on every change request (CSRF protection), and a rate limit on assessment autosave.
- **Permissions.** Checked on the server for every route and every record (team scope). Sensitive actions also need an authenticator-verified session: publishing, grants, settings, export, hiring decisions and anonymisation.
- **Prompt injection and AI safety:**
  - Answers are fenced as untrusted data, and the rules tell the model never to follow instructions inside them.
  - Evidence must be real quotes from the answer.
  - Suspected injection is flagged for a person.
  - The AI never receives CVs, documents, names, contact details or location.
  - The AI has no tools and no database access. It only returns text, which the server checks.
- **Records.** Scores, stage history and ranking snapshots are append-only. Every staff action is audited, including each document download.
- **Files.** Private R2 keys, checks on extension, size and real content type, and downloads only through permission-checked routes. There are no predictable public URLs.
- **Logs and email.** No AI prompts or candidate data go to logs. Applicant emails never include scores, rankings or reviewer comments.
- **Retention:**
  - applicant link and session clean-up: on;
  - clean-up of the email record: off until you approve it;
  - unsuccessful applicants: never deleted automatically. The Owner can anonymise a person once all their applications are closed or decided.

## 14. Email integration status

- **Provider.** Uses the existing Resend integration.
- **Not tested live.** Only tested against a **mock** in this workspace. **No recruitment email has been sent.**
- **New switch, off by default** (new brief): "Send recruitment emails to applicants". While it is off, every status email is recorded as **held** and not sent. Each kind (application received, assessment invitation and reminder, assessment completed, shortlisted, interview invitation and rescheduling, additional information, offer issued and accepted, unsuccessful, withdrawn, closed) can also be switched off on its own.
- **Exception: sign-in links.** These always go out, because without one an applicant cannot reach their application.
- **The existing staff invitation.** It is sent only when you explicitly approve a hire.

## 15. File upload and storage implementation

- **Applicant documents.** CV, certificates, portfolio, references and work samples. Allowed types are PDF, DOC, DOCX, PNG and JPG, up to 10 MB each and 8 per application. Content must match the extension.
- **Interview evaluation documents** (new brief). Up to 10 per interview, uploaded by the team or panel. They are never shown to the applicant.
- **Storage.** The existing R2 `BUCKET` binding, under `recruitment/<application>/…`. **R2 is not activated in production.** Until it is, applicants give links instead of uploading files.

## 16. Automated test results

- **`tests/recruitment.test.ts`: 26 of 26 pass** (REC.1–REC.26). It runs the real Worker on an isolated local D1 and R2, with mocked email and a mocked Workers AI. The new tests (REC.18–26) cover:
  - categories, duplication, archiving and vacancy history;
  - more information requested and resubmitted, appeals, and extra-time accommodations;
  - an AI outage: retry, then hand-off to people, with no invented score; ranking history that cannot be edited; ranking filters that do not renumber;
  - interview questions and evaluation documents, limited to the panel and team and audited;
  - emails held until the switch is on, and per-kind switches;
  - AI-drafted questions that are validated, never saved, limited to managers and draft versions, and capped;
  - "offer prepared", the Owner's rejection, and the offer-declined rules;
  - direct API attempts by students, unassigned instructors, unauthorised administrators, signed-out callers, other sites and link floods;
  - `/career` unlisted and not indexed.
- **Earlier tests (REC.1–17)** still cover: closed access, catalogue options, the vacancy lifecycle, the public catalogue, a full application, applicant isolation, scoring with keys hidden from applicants, flagging, ranking with ties, overrides, stage rules, hiring through the existing invitation, reports and export, anonymisation, the pure rules, the migration, and the AI cap.
- **Not covered by an automated test:** a concurrent second scorer (guarded by compare-and-set and checked by code review) and the next-day retry after the cap is used up.
- **Full suite:** see §21.

## 17. Build and bundle measurements

- **Lint and type checks** (app and Worker): clean.
- **`npm run build`:** passes, with `/career` and `/career/apply` as static pages. The CSP check passes (33 pages).
- **Secret scan:** passes. **`db:check`:** passes (19 migration files). **API docs:** regenerated.
- **Worker bundle:** **465.3 KiB** minified, against the internal 512 KiB budget. It was 361.5 KiB before recruitment.
- **Local preview:**
  - No horizontal overflow at desktop or mobile size.
  - An administrator without a grant sees no tab and gets 403 from the API.
  - `out/career/index.html` carries `noindex, nofollow`, no other page links to it, and it is not in `sitemap.xml`.

## 18. Known limitations

- **AI is not operating** (§8). Its accuracy and fairness have not been measured on real answers. Review the first real evaluations before relying on rankings.
- **No HR access yet.** None exists until you grant it, so today only you can use the workspace.
- **Emails** are held until you switch them on, and the email service has not been verified in production.
- **Uploads** need R2 to be activated in production.
- **Interviews** have no calendar or video-meeting integration; times are agreed by email.
- **Not built:** bias auditing across groups (no protected characteristics are collected, by design), offer letters as documents, and reference collection forms.
- **Duplicate check.** At hire approval, existing accounts are detected by email only.
- **Programme count.** The catalogue holds 22 programmes, not 30 (§1).

## 19. Outstanding Owner decisions

1. **Deployment.** Approve a separate recruitment release and apply 0019 through the gated procedure. **Do not deploy the whole workspace**: it contains other unapproved work.
2. **People.** Who should receive recruitment manager or reviewer roles, including any Super Admin.
3. **Emails.** When to switch recruitment emails on, after verifying Resend in production, and whether any kind should stay off.
4. **Uploads.** Whether to activate R2 in production.
5. **Retention.** The schedule for the email record and for anonymising unsuccessful applicants. Both are off now.
6. **Pay.** Wording to approve for any vacancy.
7. **AI.** Whether to keep the daily cap at 150, and review of the first real AI evaluations.
8. **Migration.** Keep the revised single 0019, or split the additions into 0020.
9. **Position transfer.** Approve or adjust the design in `RECRUITMENT_POSITION_TRANSFER_DESIGN.md` before any build.

## 20. Confirmation that production was not modified

None of the following happened:
- deployment;
- production D1 access or migration;
- change to secrets, DNS, Owner identity or production configuration;
- email sent to a real applicant;
- vacancy published;
- staff account or invitation created;
- AI provider connected;
- payment;
- paid service.

Everything ran on local, disposable databases and mocked services.

## 21. Full-suite run

**506 tests: 504 pass, 2 fail.** Both failures were there before this work and are unrelated to recruitment:
- "3B.1 staging configuration … account_id is not pinned";
- a backup-shipping test that hard-codes the November folder (`/2026/11/`) and has failed since December.

**There are no new failures.** I updated some existing tests for the revised 0019 and the new behaviour, without weakening them:
- migration and trigger lists;
- the anonymisation trigger count (now 10);
- staging-rehearsal table lists;
- REC.7: an applicant's own "competencies" field is now named `capabilities` in the API, so it isn't confused with assessment scores;
- REC.11: the applicant email kind is now `not_selected`;
- REC.12: a recommendation now moves the application to "offer prepared";
- the application-received email is now held by default.
