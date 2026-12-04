# Recruitment v2: Stage A report (4 Dec 2026)

Scope: confirm section 0 of the v2 brief against the code, then give the data model, permission model, AI plan with usage numbers, and the decisions needed. **No code was changed in Stage A.** This file is the only addition to the repository.

Baseline: at the end of Prompt 07 (4 Dec 2026, 19:36), `npm run build`, `npm run lint` and `npm test` all passed (547 of 547). The Worker bundle was 486.4 KiB against the internal 512 KiB budget. They were not re-run for Stage A because no code changed.

---

## 1. The most important finding: a first recruitment system already exists (unreleased)

An earlier brief ("AI-powered recruitment, careers portal and talent assessment system") was built in this repository. It is described in `docs/RECRUITMENT_IMPLEMENTATION_REPORT.md` and `docs/RECRUITMENT_PHASE_A_AUDIT_AND_PLAN.md`. Its parts:

- migration `0019_recruitment.sql`, with 24 tables and append-only triggers;
- `src/server/lms/routes/careers.ts` (applicant side) and `src/server/lms/routes/recruitment.ts` (staff side);
- `src/server/lms/recruitment.ts`, `recruitment-ai.ts` and `data/recruitment.ts`;
- `app/career/` (page and apply flow) and `app/app/recruitment-admin.tsx`;
- `tests/recruitment.test.ts` (26 tests).

It has **never been deployed**. Production is still on migration 0009, and 0010 to 0021 are waiting for the gated procedure.

So v2 is **an upgrade of this system, not a new build**. Most of v2 sections 2, 4, 6, 7 and 11 already exist in some form. Section 2 below lists, item by item, what is kept, what changes and what is new.

---

## 2. Section 0 confirmed against the code

| # | Brief says | Found in the code | Verdict |
|---|---|---|---|
| 1 | One Worker, static Next.js export plus `/api/*`; D1 with additive migrations; KV | `src/worker.ts`. Migrations 0001 to 0021, with schema version checks (`schema-version.ts`, `db:check`). KV holds exchange rates and caches. Cron runs every 5 minutes (`wrangler.jsonc`). | Confirmed |
| 2 | Passwordless sign-in: single-use hashed email links, confirm button, HttpOnly cookie, Origin check on writes | `routes/auth.ts`. Links are hashed and single use. `/app/confirm/` has a confirm button. Session cookie is HttpOnly, Secure and SameSite. Every write gets a same-origin check (`api.ts`). | Confirmed |
| 3 | Server role checks on every `/api/app/*` route; ownership checks in `access.ts` | `permissions.ts`: a default-deny table with one row per route, plus a test that fails if a route is missing. `access.ts`: enrolment, session and student ownership checks. | Confirmed |
| 4 | Roles student, instructor, admin (`ADMIN_EMAILS`); permission levels and second factor planned in Prompt 03 | **Built.** Roles are student, instructor and admin, one role per account (`users.role`). The verified **Owner** is set by `OWNER_EMAIL` plus a tamper-proof owner record (0009/0010). Admin groups: super, admissions, finance, academic, faculty, support, reporting. TOTP authenticator with 10 recovery codes; `requireStrongAuth` for sensitive actions; 12-hour admin sessions; MFA enforcement switch (Prompt 03). | Confirmed, more than planned |
| 5 | Instructor management with an "8-stage recruitment record" and faculty verification | **Two instructor paths exist today.** (a) The faculty verification record on the user: `users.verification` has 7 states (application received, under review, assessment pending, interview pending, approved, rejected, suspended) and 7 checks, of which identity, credentials and technical are required. Instructors appear publicly only once approved. Routes are `/api/app/admin/recruitment*` in `routes/admissions.ts`. (b) The 0019 recruitment funnel, whose hire ends in a staff invitation. When that invitation is accepted, the instructor starts in path (a) at "application received". The "8-stage" figure in the audit is the 7 states plus the account invitation. | Confirmed; v2 connects to (a) through (b) and adds no third path |
| 6 | Instructor invitation links (24-hour expiry), onboarding-only access for unverified instructors | Staff invitations: `routes/institution.ts`, 24 hours. **The recruitment hire currently uses 72 hours** (`recruitment.ts`, `INVITE_HOURS = 72`); see decision D13. Onboarding-only access until verified: `routes/onboarding.ts` and the verification gate. | Confirmed, one difference |
| 7 | `audit_log` and viewer; `error_log` | Both exist. Audit log is append-only by trigger (0010), kept at least 1 year and 3 years by default (Prompt 05). Admin viewer is in Security and audit. The error log has alerting (Prompt 04). | Confirmed |
| 8 | Resend email with 9 branded designs; email delivery log planned in Prompt 17 | `src/server/email.ts`, 9 designs (`EmailKind`: admission, login, instructor, admin, enquiry, notification, reminder, payment, graduation). **There is no general delivery log and no Resend webhook.** Recruitment has its own record (`recruitment_outbox`: held, sent or skipped). It has no idempotency key and no delivery status from Resend. | Partly; delivery log to be built here (Stage G/J) |
| 9 | Workers AI binding `@cf/meta/llama-3.1-8b-instruct-fast` used by two assistants | The binding `AI` and `AI_MODEL = "@cf/meta/llama-3.1-8b-instruct-fast"` are used by the Revision Assistant, the admissions assistant **and the 0019 recruitment scoring** (per answer, capped at 150 calls a day). **Warning:** Cloudflare's current model catalogue and pricing page no longer list a model with exactly this name. The closest entry is `@cf/meta/llama-3.1-8b-instruct-fp8-fast`. Check in your Cloudflare account that the configured name still answers; see D21. | Confirmed, with a risk |
| 10 | R2 `BUCKET`, private serving; extension-only checks (Prompt 05 planned signature checks) | Binding `BUCKET` → `sma-files` in `wrangler.jsonc` (Prompt 02). The bucket must still be created by you (OWNER-CHECKLIST P). Private serving is in `sendFile`: attachment, nosniff, `sandbox` CSP and permission checks. **Real file-signature checks are built** (Prompt 05, `upload-rules.ts` `checkContent`). Uploads fail with a clear message when R2 is missing. | Confirmed, signatures already done |
| 11 | Google Meet link-based only, `MEET_RE` validation | `routes/teaching.ts`, `MEET_RE = https://meet.google.com/abc-defg-hij`. No Google API. **Recruitment interviews do not use it yet:** they have a free-text `location`. | Confirmed; reuse in Stage G |
| 12 | Turnstile, D1 rate limits per hashed IP, CSRF Origin check | Present on every public form. `/api/careers/link` uses Turnstile, per-IP and per-address limits, and gives the same answer for any address. **Submit does not ask for Turnstile yet** (v2 asks for start and submit). | Confirmed, one gap |
| 13 | Profile page with photo upload (blocked while R2 unbound) | `PUT /api/me/photo` for **all roles**: PNG, JPG and WebP, up to 3 MB, real signature check, old photo deleted. Shown via `/api/app/files/photo/:id`. **Missing:** square crop and resize in the browser, metadata stripping, a 2 MB limit, an explicit "remove" action, and a check that every place a person appears uses the same picture (the shared `Avatar` component does, with initials as the default). | Partly (Stage I) |
| 14 | Programme catalogue: 9 programmes (or D1 if Prompt 06 made it editable) | **D1 is the source of truth** (Expansion Stage B and Prompt 06), with 6 schools and 9 published programmes. The 6 schools match v2's 6 schools exactly: `ai-systems`, `software-engineering`, `cloud-infrastructure`, `data-science`, `creative-technology`, `business-operations`. | Confirmed |
| 15 | Brand tokens in `globals.css` | Unchanged and guarded by the colour-snapshot test. | Confirmed |

**Account settings (v2 section 9).** No email-change flow exists: there is no route, no table and no screen. The profile photo exists as described in row 13.

**Privacy.** No `/career/privacy/` page exists. The main Privacy Policy (`lib/legal.ts`) has no recruitment section. There is no data-request queue.

**Unlisting.** `/career/` carries `noindex, nofollow` meta, is linked nowhere and is not in the sitemap. robots.txt allows everything, which is correct. **There is no `X-Robots-Tag` header yet** (v2 asks for one).

---

## 3. What v2 keeps, changes and adds (by brief section)

Labels: **Keep** (already right) · **Change** (exists, must be adjusted) · **New** (to build).

**§2 Careers page.**
- Keep: the page, unlisting, live vacancy list, school filter (today it filters by category and department).
- Change: wording to the v2 sections A to F; filter by **catalogue school**; hide Apply when closed or past the deadline (today this is enforced on the server only).
- New: `X-Robots-Tag` header for `/career*`; `/career/privacy/`.

**§3 Vacancies.**
- Keep: lifecycle (draft, published, paused, closed, archived), duplicate, history, compare-and-set, audit, programme links, publish blocked until an active assessment exists.
- Change:
  - add school, planned programme name, location and timezone, "portfolio required" and `filled` status;
  - publish also requires an **approved** assessment and weights totalling 100;
  - lock rubric weights after the first submitted application (today a new version is made by hand).
- New: idempotent seed of the 21 instructor vacancies (`seed_key` unique, insert if missing), unpublished.

**§4 Applicant identity.**
- Keep: hashed single-use links (30 min), separate session (`sma_applicant` cookie, path `/api/careers`, 2 h, cannot reach `/api/app/*`), no passwords, identities kept separate.

**§4 Stages.**
- Change: today it is profile, background, skills, teaching, uploads, consent, **submit**, then the assessment. v2 puts the assessments **before** submission (1 personal and documents, 2 written, 3 objective, 4 essay, 5 review and submit), each stage locked until the one before is complete.
- New: timezone, professional status, qualification fields; integrity signals (paste, large insertions, tab switches, typing time; never blocking, never automatic); stage-by-stage server lock.

**§4 Files.**
- Change: v2 asks for PDF or DOCX for CV and cover letter, PDF, JPG or PNG for certificates, 5 MB each and 5 files. Today it is PDF, DOC, DOCX, PNG or JPG, 10 MB and 8 files (D3). Signature checks already exist. Retry an upload after a dropped connection without losing answers.

**§4 Submit and withdraw.**
- Keep: withdraw (with confirmation email, held while emails are off).
- Change: reference format `SMA-CAR-2026-XXXX` (4 characters) becomes `SMA-R-2026-XXXXXX` (6 characters, 32-letter alphabet, about 1 billion combinations, collision-checked). Turnstile on submit. Recruiters are notified on withdrawal.

**§5 Assessments for 21 roles.**
- Keep: per-vacancy versioned assessments, rubric weights totalling 100, MCQ, short, written, scenario and practical items, accommodations (extra time), AI-drafted questions that a person must save.
- New:
  - multiple-select items and essay items with word limits;
  - shared question bank with tags, difficulty and active/retired status;
  - a "Draft: needs human review" state and **approval** with version history;
  - 21 drafted assessments (4 written, 15 objective with answers and marks, 2 role essays, rubric descriptions), plus the 7 common essay prompts;
  - per-attempt random order of questions and options; one attempt;
  - server-side timer (today the deadline is also enforced on the server; it gets extended to per-stage timers).

**§6 AI.**
- Keep: Workers AI only; strict JSON with validation; evidence quotes must exist; injection fenced and flagged; personal data never sent; append-only scores; human override with reason; retry and then hand off to a person after 3 failures; no automatic decisions; rankings per vacancy and version; tie handling; ranking history.
- Change:
  - score **per rubric category** (9 categories) instead of per answer;
  - send **CV and cover-letter text** (identifiers stripped); today the AI never sees documents (D11);
  - move scoring fully to the cron queue (today it starts in `waitUntil` after the submit response, with cron retries);
  - one evaluation per application and rubric version; re-run only on request (audited);
  - record the input hash.
- New: side-by-side comparison of 2 to 4 candidates; "needs manual assessment" listed unranked.

**§7 Dashboard.**
- Keep: overview metrics, filters, CSV export (MFA plus audit), candidate detail, timeline, notes, audited document downloads, shortlist (reason required), not-selected, per-vacancy team scope.
- Change:
  - permissions (section 5 below);
  - shortlist reason required when outside the top N;
  - unsuccessful emails in a **daily batch confirmed by a recruiter** (today they are individual and held behind the Owner's switch).
- New: integrity signal panel.

**§7 Interviews.**
- Keep: rounds, panel, evaluations, questions, documents, instructor "my interviews" view.
- Change: free-text location becomes a **Meet URL validated by `MEET_RE`**; timezone (store UTC, show Lagos and candidate time); double-booking warning; outcome with a required reason for every change.
- New: candidate confirm, reschedule or decline in the portal; reminders 24 h and 1 h before; `.ics` attachment.

**§8 Offers.**
- Change: today the Owner approves a hiring decision and **the staff invitation goes out immediately**. v2 orders it as follows:
  1. approved for offer;
  2. offer approved by someone with "approve hiring";
  3. offer sent (template, version, expiry);
  4. candidate **accepts in the portal**;
  5. account linked or invited.

  Existing users are currently refused (409). v2 links them (D12).
- New: offer template with placeholder and sending blocked until you supply terms; offer versions; acceptance records the exact version; pre-fill the faculty record from the application.

**§9 Settings.**
- New: verified email change.
- Change: profile photo finish (row 13 above).

**§10 Privacy.**
- Keep: Owner anonymisation (all applications must be closed); applicant link and session clean-up.
- New: `/career/privacy/` (NDPA 2023); recruitment section in the Privacy Policy; applicant data requests with a 30-day queue; scheduled retention job (D8).

**§11 Email.**
- Keep: Resend; individual emails; Owner's master switch (off) and per-kind switches; sign-in links always sent.
- New: the v2 templates not yet present (interview confirmed, reschedule request, reminder, interview outcome, hired); recruiter notifications; an **idempotency key** per event; a delivery log with Resend webhook status and a retry button; "queued" never shown as "delivered".

**Features in the existing system that v2 does not mention.** These are kept, not removed: staff (non-instructor) vacancies, the general expression of interest, appeals and review requests, "additional information requested", reference-check and practical-evaluation stages, and Owner anonymisation.

---

## 4. Data model (planned, Stage B onwards)

All changes go in **new additive migrations**. 0019 is not edited again. Planned: `0022_recruitment_v2.sql` in Stage B, plus small additive files in later stages if needed. No existing column is renamed or dropped.

| Table | Change | Why |
|---|---|---|
| `vacancies` | add `seed_key TEXT UNIQUE`, `school_slug` (references catalogue `schools`), `planned_programme`, `location`, `timezone`, `portfolio_required`, `positions_filled`; status gains `filled` | idempotent seed, schools, v2 fields |
| `vacancy_programmes` | unchanged; seed links to existing slugs only (graphics, uiux, webdev, marketing, cybersecurity, cloud, devops if D1 = yes, cloud-devops, ai-automation) | no new programmes |
| `assessments` | add `review_status` (draft_needs_review, approved), `approved_by`, `approved_at`, `locked_at`; one version is approved at a time | approval before publishing; lock after first application |
| `assessment_items` | add `stage` (written, objective, essay), `kind` gains `multi` and `essay`, `word_limit`, `options_json` with several correct answers, `marks`, `bank_item_id` | stages 2 to 4, multi-select |
| `question_bank` (new) | id, scope (`shared` or `vacancy`), vacancy_id, stage, kind, prompt, options, answer, marks, guide, tags_json, difficulty, status (active, retired), review_status, version, created_by | shared and per-vacancy bank |
| `assessment_attempts` | add `stage`, `order_json` (random order of questions and options per attempt), `deadline_at` | per-stage attempts, server timer, randomisation |
| `integrity_events` (new, append-only) | application_id, stage, item_id, kind (paste, large_insert, tab_switch, typing_ms), size, at | human review only |
| `applicants` | add `timezone` | v2 stage 1 |
| `applications` | add `professional_status`, `qualification`, `stage_reached` (1 to 5), `cover_letter_text`, `hired_user_id`, `reopened_from`; reference length becomes 6 characters (new values only) | v2 stages, hire link |
| `application_documents` | add `text_status` (extracted, none, manual, pending), `text_key` (extracted text stored in R2), `text_hash`, `kind` gains `cover_letter` | CV text for AI |
| `ai_evaluations` (new, append-only) | application_id, rubric_version, model, prompt_version, input_hash, status (pending, scored, needs_manual), tries, output_json, created_at | one per application and rubric version |
| `ai_category_scores` (new, append-only) | evaluation_id, category, score, evidence_json, flags; overrides as new rows with a reason | per-category scores, original kept |
| `interviews` | add `meet_url`, `timezone`, `instructions`, `candidate_response` (pending, confirmed, reschedule_requested, declined), `preferred_times_json`, `reminded_24_at`, `reminded_1_at` | v2 interviews |
| `interview_outcomes` (new, append-only) | interview_id, outcome (passed, further_interview, on_hold, not_selected, approved_for_offer), reason, by, at | reason on every change |
| `offers` (new) | application_id, version, contents_json, status (draft, approved, sent, accepted, declined, expired, withdrawn), approved_by, sent_at, expires_at, accepted_at, accepted_version | v2 offers; linked to `hiring_decisions` |
| `recruitment_grants` (new) | user_id, permission, granted_by, granted_at, revoked_at, reason; plus `vacancy_team` stays for scope | 11 permissions (section 5) |
| `email_deliveries` (new, platform-wide) | idempotency_key UNIQUE, template, recipient hash, provider_id, status (queued, sent, delivered, bounced, complained, failed, held), attempts, last_event_at | idempotency, delivery log, webhook, retry |
| `data_requests` (new) | applicant_id, kind (access, correction, deletion), status, due_at (+30 days), handled_by, handled_at, note | NDPA requests |
| `email_change_requests` (new) | user_id, new_email, step_token_hash, verify_token_hash, step_verified_at, expires_at, status | verified email change |

**Re-applying.** The existing unique index allows one application per applicant per vacancy. Dropping it is not additive. So "a recruiter allows a new one" is built by **reopening** the old application, with the earlier answers kept as an append-only snapshot and the action audited (D14).

**For every new table:** the schema file, rollback compatibility, anonymisation rules, backup classification and the migration lists in the tests are updated, as in Prompts 04 to 06.

---

## 5. Permission model

**Today.**
- Platform roles: student, instructor, admin. Admin groups: super, admissions, finance, academic, faculty, support, reporting. Owner on top.
- Recruitment is a **closed area**: no admin group has it.
- Access comes only from an Owner grant in `recruitment_access` (role `manager` or `reviewer`), limited to vacancies whose team the person is on.
- Hiring decisions and grants are **Owner only**, with the authenticator code.
- Interview panel members (admins or verified instructors) see only their own interviews.
- **No one holds a grant today.**

**Planned (v2).** Eleven permissions, checked on the server for every route, with team scope kept for vacancy data:

| Permission | Recruiter set (D6) | Reviewer set | Interviewer |
|---|---|---|---|
| view_vacancies | ✓ | ✓ | |
| manage_vacancies | ✓ | | |
| manage_assessments | ✓ | | |
| view_applications (and documents) | ✓ | ✓ | only their interviews |
| view_results | ✓ | ✓ | summary only |
| add_notes | ✓ | ✓ | |
| shortlist (and not selected) | ✓ | ✓ | |
| schedule_interviews | ✓ | | |
| record_outcomes | ✓ | | own evaluation |
| issue_offers | ✓ | | |
| approve_hiring | | | |

- The **Owner holds all eleven** and assigns them to named people (one by one or as a set). Granting needs the authenticator code, a reason and an audit entry.
- Existing `manager` and `reviewer` grants map onto the Recruiter and Reviewer sets. There are none in production.
- **No admin gets anything automatically**, Super Admin included (D10).
- "Approve hiring" can be given to a named person, which replaces today's Owner-only rule.
- Everyone else, including students, instructors not on a panel, other admins and signed-out callers, gets 403 on every recruitment route and document download.

---

## 6. AI plan and usage numbers

**How it will run.**
1. Submit only records the application and queues `ai_evaluations` as pending. No AI call happens in the applicant's request.
2. The existing 5-minute cron takes **one pending evaluation per run**. That is up to 288 a day, far above the AI allowance, so the allowance is the limit, not the cron.
3. Each of the 9 rubric categories is one call with a fixed JSON schema. The output is validated, and failed parts are retried.
4. After 3 failed tries the evaluation becomes "Needs manual assessment". **No score is invented.**
5. A summary call adds strengths, gaps and interview questions.
6. Each evaluation records the rubric version, model, prompt version, input hash, output and time.

**What the model receives.** Only answers, CV and cover-letter text, and links as text, with names, email, phone, address, date of birth, gender and nationality stripped. Applicant content is fenced as quoted data. Outputs that mention the rubric, the system prompt or other candidates are flagged. The objective stage is marked in code, never by AI.

**Token estimate per evaluation** (one application, all 9 categories):
- 9 calls × about 2,500 input and 200 output tokens (rules about 650, category guide about 150, relevant evidence about 1,700);
- plus a summary of about 2,000 input and 400 output tokens;
- plus a 10% retry margin;
- total: about **27,000 input and 2,400 output tokens**.

**Neurons per evaluation and evaluations per day.** Cloudflare's free allowance is 10,000 neurons a day, shared with the Revision Assistant and the admissions assistant. The last column assumes 4,000 neurons a day (40%) are given to recruitment.

| Model (Workers AI) | Neurons per M input / output | Neurons per evaluation | Max per day if recruitment used all 10,000 | Per day at 4,000 |
|---|---|---|---|---|
| `llama-3.1-8b-instruct-fp8-fast` (today's model family) | 4,119 / 34,868 | ≈ 196 | ≈ 51 | ≈ 20 |
| `qwen3-30b-a3b-fp8` | 4,625 / 30,475 | ≈ 199 (reasoning tokens can raise output) | ≈ 50 | ≈ 20 |
| `gemma-4-26b-a4b-it` | 9,091 / 27,273 | ≈ 311 | ≈ 32 | ≈ 12 |
| `llama-4-scout-17b-16e-instruct` | 24,545 / 77,273 | ≈ 850 | ≈ 11 | ≈ 4 |
| `llama-3.1-8b-instruct` (JSON mode listed) | 25,608 / 75,147 | ≈ 873 | ≈ 11 | ≈ 4 |
| `mistral-small-3.1-24b-instruct` | 31,876 / 50,488 | ≈ 983 | ≈ 10 | ≈ 4 |
| `llama-3.3-70b-instruct-fp8-fast` (JSON mode listed) | 26,668 / 204,805 | ≈ 1,216 | ≈ 8 | ≈ 3 |

Figures are from Cloudflare's Workers AI pricing page, 4 Dec 2026. Paid usage would be $0.011 per 1,000 neurons (about $0.013 per evaluation on the 70B model). **It is not enabled and will not be without your approval.** When the daily budget is used up, evaluations wait in the queue for the next day.

**Recommendation for D5.**
- A larger model (70B) fits only about **3 evaluations a day** next to the two assistants. A launch with 21 vacancies would build a queue of days or weeks.
- So keep an **8B-class model** (≈ 20 a day) with **human review mandatory for every candidate**. This is already the rule: AI never decides.
- Add a setting to switch the model, and a per-vacancy option to use the 70B model for small shortlists.
- The daily neuron budget for recruitment becomes a setting (default 4,000), and actual use is shown in the dashboard. Today the code counts calls, not neurons.

**CPU on the Workers Free plan** (10 ms per HTTP request and per cron run):
- AI calls and D1 queries are waits, not CPU. One evaluation per cron run fits.
- **DOCX text**: unzipping only `word/document.xml` with the built-in decompressor and stripping tags is a few milliseconds for a normal CV. This fits, run in the cron queue, never in the upload request.
- **PDF text does not fit reliably.** A real PDF text extractor (font encodings, compressed streams) is too heavy for 10 ms on multi-page files, and too large for the bundle budget. See D11. The options are:
  - (a) extract the PDF's text in the applicant's browser at upload (free), stored and shown as "extracted in the applicant's browser, not verified", with people always reading the actual file;
  - (b) Workers Paid ($5 a month, 30 s or more CPU) for server-side extraction;
  - (c) do not send PDF CV text to the AI. The AI scores experience from the structured fields and answers, and people read the CV.

  Scanned or image-only CVs are marked "CV needs manual review" in every option.
- **Bundle size**: the v2 code will push the Worker past the internal 512 KiB budget (486 KiB now). Cloudflare's own limit on the Free plan is much higher (3 MB compressed). See D19.

**D1 Free plan** (100,000 writes a day). With autosave every few seconds, a long application can make about 1,000 writes. Autosave will save **only when something changed**, at most every 10 seconds and on leaving a field. That keeps about 30 applicants a day well under 20% of the write allowance.

---

## 7. Decisions needed

Answer with the letter and your choice. The default in brackets is used if you say "defaults". **From the brief:**

- **D1.** Should the Cloud & DevOps vacancy also cover the DevOps programme? [yes]
- **D2.** Employment type and arrangement for the 21 roles. [part-time contract, remote] The existing field has separate `part_time` and `contract` values. Proposed: type `contract` with a "part-time" commitment field.
- **D3.** Files. [CV and cover letter PDF or DOCX; certificates PDF, JPG or PNG; 5 MB each; 5 files] This is **stricter** than today: DOC is dropped and the limits fall from 10 MB and 8 files. Applications made before the change keep their files.
- **D4.** Block paste in essays? [no, record paste events only]
- **D5.** AI model. [8B-class with mandatory human review, 4,000 neurons a day for recruitment, 70B optional per vacancy; see section 6]
- **D6.** Recruiter permission set. [yes, everything except approve hiring]
- **D7.** Offer letter and terms. [placeholder, sending blocked until you supply them]
- **D8.** Retention. [unsuccessful and withdrawn: delete documents and anonymise 12 months after the vacancy closes; hired: move to the staff record]

**Found in the code:**

- **D9.** Migration: new `0022_recruitment_v2.sql` (additive), keeping 0019 as it is. [yes]
- **D10.** Super Admin: v2 says "Owner (or super admin) holds all". The approved design so far gives a Super Admin recruitment access **only by your grant**. [keep: Owner holds all; Super Admin only if you grant it]
- **D11.** CV text for the AI: (a) DOCX on the server and PDF extracted in the applicant's browser, marked unverified; (b) Workers Paid for server extraction; (c) no PDF text to AI. [a]
- **D12.** Hiring someone who already has an account: an instructor account is **linked** (no duplicate). A **student or admin** account cannot also be an instructor (one role per account), so the hire stops and asks you to decide (new email, or role change through Users). [as described]
- **D13.** Invitation expiry for hires. [24 hours, the existing staff invitation; today recruitment uses 72 hours]
- **D14.** Re-application. ["allow a new application" reopens the old one, with the earlier answers kept and the action audited]
- **D15.** Order of the funnel. [v2: all assessments before submission. The old order is replaced; no live data is affected because nothing is deployed]
- **D16.** Keep the existing extras v2 does not mention: staff vacancies, general expression of interest, appeals, "more information requested", reference and practical stages. [keep]
- **D17.** Unsuccessful emails. [daily batch, sent only after a recruiter confirms it, and only while your recruitment email switch is on]
- **D18.** Resend delivery status needs a webhook. You would create it in Resend and set one new secret: `npx wrangler secret put RESEND_WEBHOOK_SECRET`. [yes, in Stage G; until then the log shows "sent", never "delivered"]
- **D19.** Raise the internal Worker bundle budget from 512 KiB to 768 KiB. It is still far below Cloudflare's Free plan limit. [yes]
- **D20.** Vacancy "school" uses the catalogue's 6 schools; the institution department becomes optional. [yes]
- **D21.** The configured model name `@cf/meta/llama-3.1-8b-instruct-fast` is not in Cloudflare's current catalogue. [before deploying, test it in your account; if it no longer answers, switch `AI_MODEL` to `@cf/meta/llama-3.1-8b-instruct-fp8-fast`. This also affects both assistants]
- **D22.** Turnstile on submit as well as on start. [yes]
- **D23.** Reference format `SMA-R-2026-XXXXXX` for new applications. [yes]

---

## 8. Stage plan (unchanged from the brief, adjusted to what exists)

| Stage | Main work | Size |
|---|---|---|
| B | 0022 migration; vacancy v2 fields; idempotent 21-vacancy seed (unpublished); school filter; `/career` v2 sections; `X-Robots-Tag`; `/career/privacy/` and Privacy Policy section | medium |
| C | Stage 1 and 5 rework, stage locks, new files rules, upload retry, Turnstile on submit, new reference, withdraw notification | medium |
| D | Question bank, approval and versions, multi-select and essay, randomisation, per-stage timers, integrity signals, **21 drafted assessments** (about 440 items written as content) | large |
| E | Per-category evaluation queue, DOCX (and per D11 PDF) text, identifier stripping, neuron budget, comparison view, unranked manual list | large |
| F | 11 permissions and sets, grants UI, top-N shortlist reason, daily not-selected batch | medium |
| G | Interviews v2 (Meet, timezones, double booking, portal confirmation, reschedule, reminders, `.ics`, outcomes), email deliveries and webhook | large |
| H | Offers (template placeholder, versions, approval, portal acceptance), provisioning and linking, faculty record pre-fill | medium |
| I | Email change; profile photo completion | medium |
| J | Retention job, data requests, accessibility check, full applicant-to-hire end-to-end test, release report | medium |

---

## 9. Production status

Nothing was deployed. No migration was applied anywhere, no secret or setting was changed, and no email was sent. No AI was called, no Meet event was created, and no account was created. Stage A changed no code.

## Sources

- Cloudflare Workers AI pricing (free allocation and per-model neurons): https://developers.cloudflare.com/workers-ai/platform/pricing/
- Workers AI model catalogue: https://developers.cloudflare.com/workers-ai/models/
- Workers AI JSON mode (supported models): https://developers.cloudflare.com/workers-ai/features/json-mode/
- Workers limits (10 ms CPU per request and per cron trigger on Free): https://developers.cloudflare.com/workers/about/limits/
