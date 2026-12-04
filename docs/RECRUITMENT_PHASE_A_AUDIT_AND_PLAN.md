# Careers, Recruitment and Hiring: Phase A Audit and Implementation Plan

Date: 3 December 2026
Status: **audit and proposal only.**

No application code, schema or configuration was changed in Phase A. This report is the only file added. Production was not touched.

Everything below was checked against the current working tree, not against earlier reports. File paths are given so each finding can be verified.

---

## 1. Audit findings

### 1.1 Authentication and accounts

- **Sign-in is by email link.** `POST /api/auth/request` and `/api/auth/verify` in `src/server/lms/routes/auth.ts`. There are three private entrances:
  - students: `/app/student/login/`;
  - faculty: `/app/instructor/login/`;
  - administrators: `/app/login/`.
- **Sessions:**
  - `auth_sessions` stores only a hash of the token;
  - a time limit per role, for idle and for total lifetime (`session-policy.ts`);
  - an authenticator code is required for administrators where policy says so (`mfa.ts`);
  - Turnstile protects public forms;
  - `Repo.limitOrThrow` applies rate limits.
- **Account roles** are fixed by a CHECK constraint: `users.role IN ('student','instructor','admin')` (`0003_lms.sql`).
  - **There is no applicant role.** Adding one would mean rebuilding the `users` table, which is not an additive change.
  - Creating real accounts for applicants would also put them behind the staff and student sign-in entrances.
- **Existing hand-off to staff:** `staff_invitations` (0015) handles single-use, expiring invitations for the `admin` or `instructor` role, with an optional group, department and position. Accepting one creates the account (`acceptInvitationAtomic`, made atomic in E.1).

### 1.2 Roles and permissions: the critical finding

- **How access works today** (`src/server/lms/permissions.ts`):
  - A route is allowed only if it is listed in `TABLE` and the person's group holds that area. Anything not listed is denied.
  - Administrator groups are a fixed list: `super, admissions, finance, academic, faculty, support, reporting`. The database enforces this list too (`0008_security.sql`).
- **Two existing rules would silently grant recruitment access if recruitment were added the obvious way:**
  1. `super` holds `ALL_AREAS` (read and write).
  2. **Administrators with no group** (`admin_role` NULL) are allowed every area except `owner` (`adminMay`: `if (role === null) return true`).
- **Consequence:** adding a `recruitment` area to `ALL_AREAS`, or adding recruitment routes as normal areas, would immediately give recruitment access to every Super Administrator and every unassigned administrator. The brief forbids this.
- **No HR group exists.** The admin dashboard already says so ("Planned workspaces: Human Resources, not available yet", `app/app/admin-home.tsx`). An `hr` group cannot be added without rebuilding `users`, because of the CHECK constraint.
- **What recruitment exists today:** instructor *verification* for existing instructor accounts.
  - The stage is stored in `users.verification` (application_received … approved) and the checks in `verification_checks` (0004).
  - Routes: `GET/PATCH /api/app/admin/recruitment[/:id]`, in the `faculty` area.
  - Approving programme eligibility: `PUT/DELETE /api/app/admin/instructors/:id/programmes/:slug` (faculty).
  - **There is no public application, no vacancy, no applicant record, no assessment and no ranking.**

### 1.3 Approval framework (Stage E to E.4)

- `approval_requests` (0015) has a category, target, payload, an approver of `owner` or `super`, and an expiry. It allows one pending request per category and target.
- Execution:
  - fenced (0016/0017, E.2);
  - with commit-time SQL checks (E.3);
  - each category is executed by its own handler (`src/server/lms/institution.ts`, `EXECUTABLE`).
- Owner policies (`approval_policy`, `institution_policy`) are **off by default**.
- This is the right mechanism for "hire this candidate". A new category can create a **staff invitation**, never an account.

### 1.4 Programme catalogue, verified against the database

| Source | What it holds |
|---|---|
| `programmes` (0001, lifecycle 0011: `published` / `paused` / `retired`) | **9 published programmes** |
| `programme_drafts` (0011) | **21 draft rows** ("catalogue-2027") |

- **8 of the 21 drafts use the same slug as a published programme.** These are 2027 revisions: `ai-automation`, `webdev`, `cloud`, `devops`, and others.
- The catalogue therefore holds **22 distinct programmes** (9 published plus 13 new), **not 30**. A recruitment list built by adding the two tables together would show 8 duplicates.
- Drafts are unpublished, and the standing rule says do not publish the 21 drafts.
- The authoritative reads already exist: `src/server/catalogue.ts` (`resolveProgramme`, the catalogue listing), with a bundled fallback for databases older than 0011.
- **Production has no 0011.** Its production database is older, so the lifecycle and the drafts exist only locally and on staging.

### 1.5 Departments

- `departments` and `staff_assignments` (0015; one head per department).
- **No departments are seeded by migration.** They are created by the Owner or an authorised person in *Institution*.
- Vacancies can reference `departments.slug`.

### 1.6 File storage

- **The existing upload pipeline is solid:**
  - `src/server/lms/upload-rules.ts`: an extension allow-list, a refusal list for dangerous names (`cv.exe.pdf` is refused), magic-byte content checks, refusal of executable formats, inspection of archive contents, and size limits (25 MB documents, 3 MB photos).
  - Files are streamed into R2. They are served only through authenticated routes (`/api/app/files/...`) and never through public URLs.
- **R2 is not enabled.** The `BUCKET` binding is commented out in `wrangler.jsonc`, and the standing rule is that R2 is not activated. Locally, Miniflare provides R2, so uploads can be built and tested locally.

### 1.7 AI

- **Workers AI** through the `AI` binding (`src/server/lms/ai-client.ts`, model `@cf/meta/llama-3.1-8b-instruct-fast`). It is Cloudflare's own service: data stays within Cloudflare, with no third-party provider and no browser keys.
- It is already used for the student Revision Assistant and the public admissions assistant, with daily and per-minute limits.
- The test harness can mock AI calls (`startWorker({ ai: true })`).
- **Cost:** Workers AI includes a free daily allocation (10,000 "neurons" a day). Beyond that it needs Workers Paid and is billed per use. Recruitment scoring must stay under a daily cap (section 4.5).

### 1.8 Email, notifications and audit

- **Email:** `src/server/email.ts` uses Resend. Without `RESEND_API_KEY` it logs and skips, and failures are recorded. Tests mock Resend.
- **In-app notifications:** `notify()` and the `notifications` table, for staff only.
- **Audit:** `audit_log`, append-only with a minimum-retention trigger (0010). `c.audit(...)` is available in every route.
- **Retention:** `src/server/lms/retention.ts` is an allow-list of fixed delete statements. New categories are **off until the Owner approves them**.

### 1.9 Public site

- A static Next.js export (`out/`), served by the Worker's assets. Pages call public `/api/*` routes.
- The existing public catalogue (`app/programmes/catalogue.tsx`) already has search and filter patterns, and the brand tokens are in place.
- **There is no `/careers` route.**

### 1.10 Constraints that shape the plan

- **Worker bundle:** 370,175 B against the 512 KiB internal budget, so about 150 KB is available. The estimated server code for recruitment is 45 to 70 KB minified, which fits.
- **Production dependency:** recruitment needs 0011 (catalogue lifecycle) and 0015 (departments, invitations, approvals). Production has neither, and the working tree expects schema 0018. **Recruitment cannot be deployed on its own** until the earlier stages are approved and applied (see the deployment report).

---

## 2. Permission map (proposal)

**Principle:** recruitment is a **closed area**. Nobody holds it implicitly except the Owner. It is excluded from `ALL_AREAS`, like `owner`. So Super Administrators and unassigned administrators get **no** recruitment access unless the Owner grants it explicitly.

**Mechanism:** a new table, `recruitment_access`, holds per-person grants made by the Owner, each with a reason and audited. It does not change `users.admin_role`, so no `users` rebuild is needed. A route check, `recruitmentMay(role, action, vacancy)`, runs in every handler. The frontend only reflects what the server allows.

| Capability | Owner | Recruitment Manager (grant) | Recruitment Reviewer, i.e. HR (grant) | Interviewer (grant, per interview) | Super Admin | Other admin groups | Unassigned admin | Instructor / student |
|---|---|---|---|---|---|---|---|---|
| Grant or revoke recruitment access | ✓ | – | – | – | Only if the Owner turns on a policy (default off) | – | – | – |
| Create, edit and draft vacancies | ✓ | ✓ (own or assigned) | – | – | Only with a grant | – | – | – |
| Publish, pause, close or reopen a vacancy | ✓ | ✓ with the authenticator code; publishing optionally needs Owner approval (decision D-R6) | – | – | Only with a grant | – | – | – |
| Configure assessments, rubrics and pass marks | ✓ | ✓ (assigned vacancies) | – | – | Only with a grant | – | – | – |
| View applications, documents, AI scores, rankings | ✓ | ✓ (assigned) | ✓ (assigned) | Only the candidates they interview, without rankings | Only with a grant | – | – | – |
| Move pipeline stages, shortlist | ✓ | ✓ | ✓ up to "Interview completed" | – | Only with a grant | – | – | – |
| Override an AI score (reason required) | ✓ | ✓ | ✓ | – | Only with a grant | – | – | – |
| Schedule interviews; record evaluations | ✓ | ✓ | ✓ | Record own evaluation only | Only with a grant | – | – | – |
| Recommend a hire | ✓ | ✓ | ✓ | Recommendation inside own evaluation | Only with a grant | – | – | – |
| Approve a hire (sends an invitation) | ✓ | Request only, through `approval_requests` (approver: Owner) | – | – | Approver only if the Owner's policy names Super | – | – | – |
| Approve instructor programme eligibility | Existing `faculty` area (unchanged) | – | – | – | Existing rule | Faculty group (existing) | Existing rule | – |
| Reports and export | ✓ | ✓ (assigned) | ✓ (assigned) | – | Only with a grant | – | – | – |
| Owner recruitment overview | ✓ | – | – | – | – | – | – | – |

**Applicants** are not users. They reach **only their own applications** through an emailed, single-use, expiring link, which opens a short-lived, applicant-scoped session (section 3.3). They never see scores, rankings, notes or other applicants.

**HR status:** until the Owner makes grants, nobody but the Owner can use recruitment. The report will say "HR access not operational" until grants exist. A real `hr` administrator group can be added later through a planned `users` rebuild migration, if the Owner prefers groups to grants (**D-R1**).

---

## 3. Data model (proposal: one additive migration, `0019_recruitment.sql`)

All tables are new. No existing table changes. All have foreign keys and indexes, and history tables are append-only, enforced by triggers.

### 3.1 Vacancies and assessments

| Table | Key columns | Notes |
|---|---|---|
| `recruitment_access` | user_id → users, role (`manager` / `reviewer`), granted_by, granted_at, reason, revoked_at, revoked_by | Unique on active (user, role). Owner-only writes. |
| `vacancies` | id, slug (unique), title, department_slug → departments, kind (`instructor` / `staff`), employment_type, work_arrangement, location, experience_level, summary, description, responsibilities_json, education_json, skills_required_json, skills_desirable_json, positions, opens_at, closes_at, compensation_text, compensation_approved, interview_stages_json, status (`draft` / `published` / `paused` / `closed`), version, audit columns | The vacancy's status is separate from each application's status. Pay is shown only when `compensation_approved = 1`. |
| `vacancy_managers` | vacancy_id, user_id, assigned_by, assigned_at, ended_at | Scope for managers and reviewers. |
| `vacancy_programmes` | vacancy_id, programme_slug, name_snapshot | The programmes an instructor vacancy recruits for, chosen from the catalogue. |
| `assessments` | id, vacancy_id, version, status (`draft` / `active` / `retired`), objectives, time_limit_min, pass_mark, opens_at, closes_at, rubric_json (competencies and weights, which must total 100), rubric_version | Unique (vacancy, version). At most one active assessment per vacancy. An active version is frozen; edits create a new version. |
| `assessment_items` | id, assessment_id, position, kind (`mcq` / `short` / `written` / `scenario` / `practical`), competency, prompt, options_json, answer_key, max_points, scoring_guide | `answer_key` and `scoring_guide` are never sent to applicants. |

### 3.2 Applicants and applications

| Table | Key columns | Notes |
|---|---|---|
| `applicants` | id, email (unique, lower case), full_name, phone, country, city, links_json, created_at, anonymised_at | One row per person, so personal data is not copied into each application. **No photo, date of birth, gender or other demographic fields are collected.** |
| `applications` | id, ref (unique, shown to the applicant), applicant_id, vacancy_id (NULL for a general application), kind (`vacancy` / `general`), status (the 19 stages in brief §9), experience, education, skills_json, motivation, accommodation_request (for humans only, never sent to the AI), consent_json (notice version, time, each acknowledgement), assessment_id (version taken), submitted_at, withdrawn_at, closed_at, audit columns | Unique (applicant, vacancy) where vacancy is not NULL, so the same vacancy cannot be applied for twice. A general application is never counted as a vacancy application. |
| `application_programmes` | application_id, programme_slug, **name_snapshot, lifecycle_snapshot**, teaching_experience, professional_experience, years, qualifications, tools_json, availability, portfolio_url, projects, industry_experience | Stores the programme as it was when the person applied. Selecting a programme expresses interest only, never eligibility. |
| `application_documents` | id, application_id, kind (`cv` / `certificate` / `portfolio` / `reference` / `work_sample` / `interview_evaluation`), file_key, file_name, content_type, size, sha256, uploaded_by, uploaded_at, deleted_at | Files are stored in R2, never at a public URL. |
| `applicant_tokens` | token_hash, applicant_id, purpose (`verify` / `access`), expires_at, used_at | Single-use email links, stored as hashes only. |
| `applicant_sessions` | token_hash, applicant_id, created_at, expires_at | Short-lived (2 hours). Separate cookie name; reaches only `/api/careers/me/*`. |

### 3.3 Assessment attempts, scoring and ranking

| Table | Key columns | Notes |
|---|---|---|
| `assessment_attempts` | id, application_id (unique), assessment_id, status (`not_started` / `in_progress` / `submitted` / `expired`), started_at, deadline_at, submitted_at | One attempt. The deadline is enforced by the server, with no client trust. |
| `assessment_responses` | attempt_id, item_id, answer, answered_at | Primary key (attempt, item). Answers can be saved while the attempt is in progress and are locked after submission. |
| `assessment_scores` | id, attempt_id, source (`auto` / `ai` / `human`), rubric_version, model, prompt_version, overall, competencies_json, evidence_json, strengths, gaps, interview_questions_json, summary, confidence, needs_review, supersedes_id, override_reason, created_by, created_at | **Append-only** (a trigger blocks UPDATE and DELETE). A human override is a new row with a reason, so the original AI score is always kept. The current score is the latest row. |
| `review_requests` | id, application_id, reason, status, created_at, resolved_by, resolution | The applicant's right to ask for human review. |

**Ranking is computed, not stored.** It is calculated per vacancy **and** assessment version with `RANK() OVER (PARTITION BY assessment_id ORDER BY overall DESC, <the highest-weighted competency> DESC)`. Exact remaining ties are shown as "Tied". It is never compared across vacancies. Computing it avoids keeping a stored ranking table consistent.

### 3.4 Pipeline, interviews, decisions

| Table | Key columns | Notes |
|---|---|---|
| `recruitment_stage_history` | id, application_id, from_status, to_status, actor_id, reason, at | Append-only. Every move is written in the same batch as the status change. |
| `recruitment_notes` | id, application_id, author_id, body, created_at | Internal only. |
| `interviews` | id, application_id, round, status (`proposed` / `scheduled` / `completed` / `cancelled`), proposed_slots_json, scheduled_at, duration_min, location_or_link, created_by | |
| `interview_panel` | interview_id, user_id | Grants interviewer access to that candidate only. |
| `interview_evaluations` | id, interview_id, evaluator_id, scores_json (standard form), recommendation (`progress` / `hold` / `not_progress`), notes, document_id | Unique (interview, evaluator). |
| `hiring_decisions` | id, application_id (unique), job_title, department_slug, employment_arrangement, start_date, approval_request_id, invitation_id, status | Created only through an approved request (section 6). |
| `recruitment_outbox` | id, application_id, kind, to_email, subject, body_html, status (`preview` / `sent` / `skipped` / `failed`), created_at | Every applicant message is recorded here. Locally they are **previews only**. |

Plus every change is written to `audit_log`.

---

## 4. AI assessment design

### 4.1 Scoring

1. **Automatic items** (multiple choice, exact answers) are scored in code against `answer_key`, with no AI.
2. **Written, scenario and practical items** are scored by Workers AI, **one item per call**.
   - The model receives:
     - the item prompt;
     - the competency;
     - the manager's scoring guide;
     - the 0–max scale;
     - the candidate's answer, inside clear delimiters and limited in length.
   - The model must return JSON: `{score, evidence_quotes[], strengths, gaps, confidence}`.
   - The server checks it against the schema, limits the score to the range, and confirms each evidence quote actually appears in the answer.
   - A malformed reply, low confidence or a missing answer is marked `needs_review`. It is never silently treated as zero.
3. **Competency and overall score:** weighted in code from the manager's rubric (weights total 100). The arithmetic is deterministic and tested.
4. **Summary, strengths, gaps and suggested interview questions:** one final AI call over the per-item results only, and labelled as AI-generated.
5. **Reproducibility:** every score row records the model, the prompt version and the rubric version, with temperature 0.

### 4.2 Fairness and human oversight

- The AI receives **no name, email, phone, country, links, photo or document**. Candidates are identified only by an internal attempt ID.
- No demographic data is collected at all.
- There is no facial, voice, emotion or biometric analysis.
- AI never moves a pipeline stage. Nobody is rejected or advanced automatically.
- A score below the pass mark appears as "below threshold" for **human** review, not as a rejection.

### 4.3 Untrusted content and prompt injection

- Answers and documents are treated as data:
  - they are delimited;
  - the system instructions explicitly say to ignore any instructions inside them;
  - the model has **no tools** and cannot read the database;
  - its output can only fill score fields that the server validates.
- **CV files are not sent to the AI** in this plan. This removes the largest injection surface, and avoids adding PDF or Word parsing libraries to the Worker. Whether to analyse CVs with AI later is decision D-R5.

### 4.4 Configurable per vacancy

- Assessments are created per vacancy and versioned.
- Optional: *AI-suggested question drafts* that a manager must edit and approve. They are never used automatically.
- The role examples in the brief (instructor, developer, cloud/DevOps, cybersecurity, marketing, admissions, finance, management) will be provided as **starter templates**, which a manager copies and adjusts. They are not used as hidden defaults.

### 4.5 Cost

- Roughly 1 call per written item plus 1 for the summary: about 6 to 10 calls per candidate.
- A **daily recruitment AI cap** (setting, default 150 calls) keeps usage inside the free Workers AI allocation.
- When the cap is reached, attempts wait as "awaiting AI assessment" and are scored the next day by the existing 5-minute cron, in small batches. This means no paid charges.
- A larger model (better judgement, more neurons per call) is decision D-R4.

---

## 5. Public careers and the applicant journey

- **`/careers`** contains:
  - the hero and calls to action (wording from the brief);
  - values, with **no invented benefits, pay or conditions**;
  - a vacancy catalogue with search and filters (department, type, arrangement, experience), opening and closing dates, and "Open", "Closing soon" or "Closed" badges;
  - a "General expression of interest" option;
  - "Check my application status".
- **The catalogue shows only published vacancies inside their dates.** The server refuses applications to draft, paused, closed or expired vacancies, whatever the page shows.
- **`/careers/apply?v=slug`** is a step-by-step, mobile-first form with a progress bar:
  1. The applicant gives their email.
  2. They open a verification link, which opens their own applicant session. This prevents applications in someone else's name and allows **save and resume**.
  3. Details, experience and education.
  4. For instructor vacancies, programme selection: one, several, or "all I am qualified for". Each selected programme has its own evidence panel.
  5. Documents.
  6. Consent: accuracy, recruitment processing, the privacy notice, AI-assisted assessment that supports human decisions and guarantees nothing. **Marketing consent is never a condition.**
  7. Submit (the server prevents duplicates).
  8. Assessment, timed if configured.
  9. Confirmation.
- **The programme options are read from the catalogue at request time:**
  - published and paused programmes are included;
  - retired programmes never are;
  - drafts only if the Owner chooses "recruit ahead of launch" (D-R3);
  - slugs shared by a draft and a published programme are shown once.
- **Tracking:** the applicant requests an access link by email and then sees only their own applications, with stage names written for applicants. Scores, rankings and notes are never shown. Applicants can withdraw, or request a human review.
- **Documents:**
  - CV, certificates, portfolio, references and work samples;
  - **PDF, DOCX, DOC, PNG and JPG only;**
  - 10 MB each, 8 per application;
  - the existing name, magic-byte and executable checks apply;
  - files are private in R2 and served only to the owner of the application or to authorised staff.

---

## 6. Hiring and onboarding hand-off

1. A manager or reviewer records the **hire recommendation**: title, department, arrangement and start date.
2. This opens a new approval category, `recruitment_hire`, through `openApproval`. The approver is the Owner, or Super Administrators if the Owner's policy allows it. The category is **off until the Owner enables it**.
3. On approval, the E.2 fenced executor creates a **`staff_invitation`** (pending, expiring) and links it in `hiring_decisions`.
   - **No account is created.** The account appears only when the person accepts the invitation.
   - **No group is pre-granted** beyond what the invitation names, and administrator groups remain the Owner's decision.
4. **Instructors:** after acceptance, the new instructor appears in the existing verification flow as `under_review`, with the application evidence linked.
   - Programme eligibility is granted separately by the Faculty group through the existing endpoint.
   - Teaching assignments are still made only through the existing allocation, so passing an AI assessment never grants teaching.

---

## 7. Proposed endpoints (to be built in Phases B to F)

**Public** (all protected by Turnstile and rate limits):
- `GET /api/careers/vacancies`
- `GET /api/careers/vacancies/:slug`
- `GET /api/careers/programmes`
- `POST /api/careers/start` (email → verification link)
- `POST /api/careers/access` (tracking link)
- `POST /api/careers/verify`

**Applicant session** (own records only):
- applications: `GET/POST /api/careers/me/applications`, `GET/PATCH /api/careers/me/applications/:id`;
- actions on an application: `POST …/:id/submit`, `…/:id/withdraw`, `…/:id/review-request`;
- documents: `PUT/DELETE …/:id/documents[/:docId]`;
- the assessment: `GET …/:id/assessment`, `POST …/:id/assessment/start`, `…/answers`, `…/submit`.

**Staff** (in a closed `recruitment` area; every handler checks `recruitmentMay`):
- vacancies: `/api/app/recruitment/vacancies[/:id]`, plus `/publish|pause|close|reopen`;
- assessments: `/vacancies/:id/assessments[/:aid]` and `/activate`;
- applications: `/applications` (paginated, filtered), `/applications/:id`, `/applications/:id/stage`, `/notes`, `/scores/override`, `/documents/:docId`;
- rankings: `/vacancies/:id/rankings`;
- interviews: `/interviews`, `/interviews/:id/evaluations`;
- `/applications/:id/hire` (opens an approval);
- reports: `/reports` and `/reports/export.csv`;
- Owner only: `/api/app/owner/recruitment-access` and `/api/app/owner/recruitment-overview`.

---

## 8. Delivery plan (each phase reviewed before the next)

| Phase | Content | Main tests |
|---|---|---|
| **B** | Migration 0019 (vacancies and access subset); `recruitment_access`; vacancy CRUD and lifecycle; public `/careers` catalogue (search, filters, badges); Owner grants screen | Only published, in-date vacancies listed; closed or paused ones refused; Super and unassigned administrators have **no** access without a grant; every change audited |
| **C** | Applicants, the verification and access links, save and resume, the application form, dynamic programme selection with snapshots, documents (local R2), consent, tracking, general applications | Valid and invalid submissions; duplicates; only own records; upload type, size, content and executable refusals; programme list follows the catalogue; retired programmes hidden |
| **D** | Assessments (versioned, rubrics), timed attempts, auto plus Workers AI scoring (mocked in tests), evidence checks, needs-review flags, overrides, per-vacancy ranking with ties, review requests, daily AI cap | Weights applied exactly; correct assessment per vacancy; incomplete attempts flagged; injection text ignored and cannot change scores; overrides audited and the original kept; ranking never crosses vacancies |
| **E** | Recruitment workspace in the admin app (pipeline board, application review, rankings), the Owner overview with filters, CSV export, HR view reflecting grants | Server-side refusals for every unauthorised role; pagination; no rankings shown to interviewers |
| **F** | Interviews (proposal, scheduling, panel, evaluation form, documents), outbox previews, the `recruitment_hire` approval → invitation, the instructor verification hand-off | No account until the invitation is accepted; approval required; eligibility separate |
| **G** | Hardening: retention categories (off by default) with anonymisation, accessibility, performance, the full suite, the deployment-dependency report | Migration tests; no regressions; bundle within budget |

**Rough size:** about 9 new tables in Phase B to C and 16 by Phase F, all in one or two additive migrations. Each phase brings 25 to 40 tests.

---

## 9. AI provider and cost

- **Provider:** Workers AI only, which is already approved and in use. No new provider, no new secret, no third-party data transfer.
- **Expected cost:** zero within the free daily allocation, enforced by the recruitment AI cap.
- **No paid charges** unless the Owner raises the cap or chooses a larger model.

---

## 10. Owner decisions needed before Phase B

| ID | Decision | Recommendation |
|---|---|---|
| **D-R1** | How HR access is granted | Per-person **recruitment grants** by the Owner (no `users` rebuild). Revisit an `hr` group later. |
| **D-R2** | Applicant access | Email-verified, applicant-scoped links and short sessions (applicants are not users). |
| **D-R3** | Which programmes instructors can select | Published and paused programmes; drafts only when you tick "recruit ahead of launch". Note: 22 distinct programmes, not 30. |
| **D-R4** | AI model | Start with the current 8B model, used for all scoring, with human review; consider a larger model after a pilot. |
| **D-R5** | AI analysis of CVs | Not in this plan; CVs are for human reviewers only. |
| **D-R6** | Vacancy publishing | A manager publishes with the authenticator code; optionally require Owner approval. |
| **D-R7** | Document storage | Build with R2 locally; production needs R2 enabled (free tier 10 GB) when approved. |
| **D-R8** | Privacy notice and retention periods | The privacy notice text needs your approval. Suggested retention: unsuccessful applications anonymised after 12 months, documents deleted after 6 months. Both off until approved. |
| **D-R9** | Pay and benefits wording | None shown until you approve the text for each vacancy. |

---

## 11. Phase A report (brief §21)

| Item | Status |
|---|---|
| What was implemented | The audit and this plan. No code. |
| Files changed | `docs/RECRUITMENT_PHASE_A_AUDIT_AND_PLAN.md` (new) only |
| Migrations | None (0019 proposed) |
| New endpoints | None (proposed in section 7) |
| AI provider and cost | None used. Workers AI proposed, at zero cost within the free allocation. |
| Permission changes | None. The closed recruitment area is proposed in section 2. |
| Tests | None needed; nothing was changed |
| Security | The findings in sections 1.2, 1.6 and 4.3 |
| Known limitations | Production lacks 0011 and 0015, so recruitment cannot be deployed independently. R2 is not enabled in production. No HR group exists yet. |
| Production changes | **Zero** |

**Waiting for Owner review before Phase B.**
