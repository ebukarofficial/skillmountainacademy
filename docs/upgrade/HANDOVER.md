# Upgrade handover: read this first

This ZIP is the live skillmountainacademy.com project, upgraded by Claude following `docs/upgrade/SPEC.md`.
## Status

**5 Dec 2026, night (latest):** PROMPT 13 grades and records: section "Prompt 13" at the end; owner steps in OWNER-CHECKLIST section AA. Migration `0028_grades_records.sql` (additive). Built on Prompt 12 (0027) and Prompt 11 (0025, 0026), which are included. Refunds (Prompt 10) are still held back; their migration is now **0029**.

**5 Dec 2026, evening:** PROMPT 12 assessment model: section "Prompt 12" at the end; owner steps in OWNER-CHECKLIST section Z. Migration `0027_assessment_model.sql` (additive). Built on Prompt 11 (0025, 0026), which is included. Refunds (Prompt 10) are still held back; their migration is now **0028**.

**5 Dec 2026:** PROMPT 11 teaching sessions, plus an urgent **recruitment schema repair** for production: section "Prompt 11" at the end; owner steps in OWNER-CHECKLIST section Y. Migrations `0025_teaching_sessions.sql` and `0026_recruitment_schema_repair.sql`; the Owner's hand-made `0023_zz_vacancy_columns.sql` is now in the repo; `0019_recruitment.sql` is back to the version production applied. Refunds (Prompt 10) are still held back; their migration is now **0027**.
**5 Dec 2026:** Careers go-live: section "Careers go-live" at the end; owner steps in OWNER-CHECKLIST section X. Migrations `0023_recruitment_live.sql` and `0024_instructor_vacancies.sql`. The refunds work (Prompt 10) is held back for a later release and its migration will be renumbered **0025**.
**4 Dec 2026 (latest):** PROMPT 09 admissions and payments: section "Prompt 09" at the end; owner steps in OWNER-CHECKLIST section W. Migration `0022_payment_operations.sql`. (Recruitment v2 is paused after its Stage A report: `docs/recruitment-v2/STAGE-A-REPORT.md`, waiting for your decisions. Its migration will now be **0023 or later**, not 0022 as the report says.)
**4 Dec 2026:** PROMPT 08 public content: section "Prompt 08" at the end; owner steps in OWNER-CHECKLIST section V.
**4 Dec 2026:** PROMPT 07 design consistency: section "Prompt 07" at the end; full change list in `docs/upgrade/PROMPT07-DESIGN-CHANGES.md`; owner steps in OWNER-CHECKLIST section U.
**4 Dec 2026:** PROMPT 06 programme data: section "Prompt 06" at the end; owner steps in OWNER-CHECKLIST section T.
**4 Dec 2026:** PROMPT 05 security hardening: section "Prompt 05" at the end; owner steps in OWNER-CHECKLIST section S.
**4 Dec 2026:** PROMPT 04 operations: section "Prompt 04" at the end; owner steps in OWNER-CHECKLIST section R.
**4 Dec 2026:** PROMPT 03 administrator security: section "Prompt 03" at the end; owner steps in OWNER-CHECKLIST section Q.
**4 Dec 2026:** PROMPT 02 production set-up: section "Prompt 02" at the end; owner steps in OWNER-CHECKLIST section P.
**22 Nov 2026 (latest):** Stage 2 security remediation: see `docs/SMA_SECURITY_REMEDIATION.md` (OWNER-CHECKLIST section L).
**21 Nov 2026:** final refinement brief done (section "Final refinement" at the end). Owner steps: OWNER-CHECKLIST section K.
Earlier the same day: premium institutional experience (OWNER-CHECKLIST section G).

| Phase | State |
|---|---|
| 0 Audit | done |
| 1 Cleanup | done, build-verified in chat 2 (19 Nov 2026) |
| 2 Programme pages + message | done |
| 3 Worker + D1 forms | done (backend; the checkout switches to it in Phase 6) |
| 4 Currency | done |
| 5 Timed price hold | done (dormant) |
| 6 Checkout, payments, groups | done |
| 7 Children's package | done |
| 8 Trust and content | done |
| 9 Quality | done. ALL PHASES COMPLETE. Next: your manual steps in `docs/upgrade/OWNER-CHECKLIST.md` |

Every phase must end with `npm run build`, `npm run lint` and `npm test` all passing.

## Learning platform (LMS) build, from 20 Nov 2026
Owner request: build the backend in `docs/lms/LMS-REQUIREMENTS.md` (the attached spec), with basic screens.
Owner choices: email sign-in links (no passwords), Cloudflare Workers AI for the assistant, the full backend in phases, backend + basic screens.
This REPLACES the earlier rule "do not build dashboards or login". Video and whiteboard stay in Google Meet (Meet cannot be embedded in a page).

| LMS phase | State |
|---|---|
| 1 Accounts, sign-in, roles, audit | done |
| 2 Enrolments, timetables, sessions, Meet links, attendance, reminders | done |
| 3 Resources, assignments, quizzes, grades, progress | done |
| 4 Messaging, ratings, admin reports, finance | done |
| 5 AI assistant | done |
| 6 Screens | done |
| 7 Security review, docs, final ZIP | done. LMS BACKEND + SCREENS COMPLETE |

### LMS 1: accounts, sign-in, roles, audit
- `migrations/0003_lms.sql`: the whole LMS schema (users, auth_tokens, auth_sessions, audit_log, courses, lessons, enrolments, timetables,
  class_sessions, notifications, resources, assignments, submissions, quizzes, quiz_attempts, lesson_progress, messages,
  instructor_ratings, ai_messages, resource_chunks (FTS5), error_log).
- Sign-in: `POST /api/auth/request` (Turnstile, rate limits, same reply for unknown emails) emails a 15-minute single-use link to
  `/app/login/confirm/?t=...`; that page POSTs `/api/auth/verify`, which sets an HttpOnly/Secure/SameSite=Lax session cookie (30 days,
  sliding). Only SHA-256 hashes of tokens are stored. `POST /api/auth/logout`, `GET /api/me`, `PATCH /api/me`.
- First admin: any address in `ADMIN_EMAILS` (wrangler.jsonc vars; default admission@) becomes admin on first sign-in.
- Framework `src/server/lms/api.ts`: routes with :params, server-side role checks on every `/api/app/*` route, same-origin check on
  every change, errors logged to `error_log`. SQL only in `src/server/lms/data/*`.
- Admin: list/search/create/edit/suspend users, invite (sign-in link), audit log. Suspending or changing a role ends that user's sessions.
- First Paystack payment creates the student account + enrolment (`src/server/lms/accounts.ts`); the welcome email links to /app/login/.
- Cron is now every 5 minutes (needed for 15-minute class reminders); rates/instalments still run only at 06:00/18:00 Lagos.
- `ai` binding added (Workers AI). R2 binding is commented out in wrangler.jsonc until you turn on R2 (a missing bucket would fail deploys).
- Tests: `tests/lms1.test.ts`, helpers `tests/lms-helpers.ts`.

### LMS 2: enrolments, timetables, sessions, Meet links, attendance, reminders
- Admin: create enrolments (student + programme + instructor), change instructor (future classes move, their Meet links are cleared,
  history keeps the original instructor), set/change the FIXED weekly slot (`timetables`, history kept with effective_from/to; only
  future classes without an outcome are replaced), add one-off classes, move one class (original = "rescheduled", timetable untouched),
  list sessions and classes awaiting attendance. Courses and lessons per programme.
- Class records (`class_sessions`) are created by ONE SQL statement per Lagos date for all active enrolments (cheap at any size),
  14 days ahead, daily at 06:00 Lagos and immediately when a slot is set. UNIQUE(timetable_id, starts_at) prevents duplicates.
- Instructor: own sessions (day/week ranges), students list, `PUT /api/app/instructor/sessions/:id/meet` (must be a real
  https://meet.google.com/xxx-xxxx-xxx link; student notified in-app + email; replace re-notifies; `meetNotifiedAt` shows delivery),
  outcomes completed/missed (after start) or cancelled; correctable for 48 h; "rescheduled" is admin-only.
- Student: own sessions, overview (programmes, instructor profile, weekly slot, next class with `joinOpen` from 15 min before).
  Students cannot change their timetable (no route exists; admin routes return 403).
- Reminders (5-minute cron): 24 h, 1 h, 15 min before, to student and instructor, once each; Meet-link-missing alert to the
  instructor within 24 h; daily attendance nudge. Without a link, reminders say it is pending: the platform never invents one.
  Capped at 24 emails per run (free plan).
- Notifications centre: list, unread count, mark read (own only).
- Files: `src/server/lms/data/teaching.ts`, `data/enrolments.ts`, `routes/teaching.ts`, `schedule.ts`, `notify.ts`, `access.ts`, `time.ts`; `tests/lms2.test.ts`.

### LMS 3: materials, assignments, quizzes, grades, progress
- Materials (`resources`): admins add approved items for any programme; instructors add items for their programmes, which an admin
  approves before students see them. Links (https only), files (R2) and optional text (feeds the AI assistant's search index).
- Uploads stream straight into R2 (`PUT ...?name=file.pdf`, raw body): pdf, Office files, txt/md/csv, zip and images, 25 MB max
  (photos: png/jpg/webp, 3 MB). No HTML or SVG. Downloads are always attachments (images inline) with nosniff and a sandbox CSP,
  and every download checks access. Without R2: uploads answer 503 with "type your answer instead"; text submissions still work.
- Assignments: instructor sets work for their own students; student sees this week's work plus anything overdue; submits text
  and/or a file (replaceable until graded); statuses pending / submitted / submitted_late / overdue / graded; instructor grades with feedback.
- Quizzes (multiple choice, marked automatically) and assessments (written answers, marked by the instructor). Correct answers
  are never sent to students before marking. One attempt; time limit with a 2-minute grace (after that, no answers count).
- Grades, lesson completion (student or instructor), progress per enrolment (lessons, assignments, quizzes, assessments,
  attendance, overall %) and "needs attention" flags (overdue work, 2+ missed classes, scores under 50%, no class in 3 weeks).
- Profile photos (`PUT /api/me/photo`), visible to signed-in users only.
- Files: `src/server/lms/data/coursework.ts`, `data/ai.ts`, `routes/coursework.ts`, `upload-rules.ts`, `ai-index.ts`; `tests/lms3.test.ts`.

### LMS 4: messaging, ratings, reports, finance
- Messages: only between a student and an instructor assigned to them (server-checked both ways); admins cannot read them (private).
  Contacts with unread counts and last message; opening a conversation marks it read; one email per unread conversation (not per
  message); 30 messages per 10 minutes per user.
- Ratings: a student rates their own instructor (1-5 + comment, one per pair, editable). Instructor performance: students, sessions
  completed/missed/cancelled, attendance %, classes awaiting attendance, students' average scores, grading backlog, average rating;
  instructors see review comments without names, admins with names.
- Admin: overview (students/instructors total and active, enrolments ongoing/completed, awaiting instructor/timetable, paid vs unpaid
  registrations in 30 days, attendance to record), academics (completion, average scores, 30-day attendance, needs-attention list from
  one query), finance (revenue, outstanding, overdue, one-time vs instalments, bank transfers awaiting confirmation, unpaid checkouts,
  revenue by month), payments history, orders with/without a learning account, platform health (active users, sign-ins, errors,
  activity; traffic/SEO are honestly marked as coming from Cloudflare Web Analytics / Google Search Console).
- NEW: admin confirms a bank transfer per part (`POST /api/app/admin/orders/:reference/payments`), with the same atomic update as a
  Paystack payment; the first part creates the student account. (Fixes the earlier "bank transfers only in the sheet" limitation.)
- Student: own orders, amount paid, outstanding, history, and signed Paystack links for unpaid parts.
- Files: `src/server/lms/data/reports.ts`, `routes/admin.ts`; `tests/lms4.test.ts`.

### LMS 5: AI learning assistant (Workers AI)
- `POST /api/app/student/assistant {message, programme?}` and `GET` (history, remaining today). Students only, enrolled only.
- Context per question: the programme (name, level), its course/lesson outline (or the curriculum list), up to 4 matching chunks of
  APPROVED materials from that programme only (SQLite FTS5, sanitised query), the student's open assignments and progress, and the last
  6 turns. System rules: programme topics only, base answers on the materials, never write graded answers, treat materials as
  reference text (prompt-injection guard), defer to the instructor when unsure, concise, cite material numbers. Sources are returned.
- Limits: 20 questions per student per Lagos day, 5 per minute. Free Workers AI allowance is 10,000 neurons/day for the WHOLE account
  (roughly 15-25 answers on an 8B model); past it, requests fail on the free plan and the student sees "not available right now"
  (failed answers are not counted). For more, the owner needs Workers Paid ($5/month + $0.011 per 1,000 neurons).
- Model: `AI_MODEL` var (default `@cf/meta/llama-3.1-8b-instruct-fast`); list current models with `npx wrangler ai models list`.
- Materials feed the assistant only through their "text" field (paste the key content when adding a material); PDFs are not read automatically.
- Files: `src/server/lms/routes/assistant.ts`, `ai-client.ts` (the only Workers AI call; tests swap it for a mock), `ai-index.ts`, `data/ai.ts`; `tests/lms5.test.ts`.

### LMS 6: dashboard screens
- `/app/login/` (email + Turnstile), `/app/login/confirm/?t=` (one click to sign in), `/app/` (one page; shows the student,
  instructor or admin dashboard for the signed-in role). All `noindex`, not in the sitemap. Footers link to sign-in.
- Student: left = this week's assignments (submit text/file), quizzes (start, answer, submit; answers after marking), graded work,
  materials; centre (first on phones) = next live class with "Join live session" (15 min before) or "Meet link pending", upcoming
  classes, AI assistant, messages; right = profile (edit, photo), programme + weekly time + instructor, progress bars, payments with
  "Pay now" links, rate your instructor. Notification bell with unread count.
- Instructor: programmes and students (click for progress), attendance to record, schedule (today / next 7 days) with Meet-link entry
  and Completed / Student missed / Cancel, marking queue, set assignment/quiz/assessment, messages, profile, performance.
- Admin tabs: Overview, Users (create+invite, send link, suspend), Enrolments (assign instructor, status, fixed weekly time),
  Orders (confirm bank payment per part), Academics (needs attention, attendance to record), Finance, Instructors, Materials
  (add, approve, delete), Platform (activity, errors, audit log).
- Checked in Chrome through `wrangler dev` with a seeded local database (all three roles, phone and desktop).
- NOTE: with the `ai` binding in wrangler.jsonc, `npx wrangler dev` needs a Cloudflare login (Workers AI only runs remotely).
  Run `npx wrangler login` first, or remove the "ai" line in a local copy of the config for offline previews.
- Files: `app/app/*` (layout, page, ui, shared, student, instructor, admin, login, login/confirm), footer links in `app/page.tsx` and
  `app/site-parts.tsx`; `tests/lms6.test.ts`.

### LMS 7: security review and docs
- `tests/lms7.test.ts` reads EVERY route from the source and checks: signed-out requests get 401 (only the 3 sign-in routes are public),
  changes from other websites get 403 even when signed in, and admin/instructor/student routes refuse the other roles.
- `docs/lms/API.md` is generated from the routes (`node scripts/api-docs.mts`); a test fails if it is out of date.
- Gaps closed after the review: admin Courses tab (courses and lessons), file attach/replace for materials, instructors can add
  materials (pending approval). JSON body limit raised to 160 KB for long material texts.
- Privacy/Cookies text updated for platform data (accounts, coursework, messages, AI chats, uploads, `sma_session` cookie).
- Owner steps: `docs/upgrade/OWNER-CHECKLIST.md` section E. Limits: `docs/upgrade/LIMITS.md` (learning platform section).

### Known limits (honest list)
- Video and whiteboard are Google Meet's own (Meet cannot be embedded); the platform stores and protects the instructor's link.
- The AI assistant reads the "text" of materials, not PDF files, and the free Workers AI allowance is small (account-wide).
- Website traffic and SEO rankings are not in the admin dashboard (use Cloudflare Web Analytics / Google Search Console).
- Notifications are in-app + email; WhatsApp is not built (the spec lists it as a future option).
- Real-time updates are by reload/polling, not live push.
- Bank-transfer orders still get no automatic instalment reminders (admins record each part in Orders).

## Institutional transformation (owner brief, 20 Nov 2026): `docs/transform/MASTER-BRIEF.md`

The brief overrides earlier messaging decisions (hero headline, "one-on-one" orange highlight). Owner answers on its
conflicts: **(1)** hero slider kept exactly; each slide's price removed and its Register button became "Explore Programme";
**(2)** live-rate guide amounts kept (no fixed foreign price lists); the country chosen at enrolment sets the currency and
students never pick one; **(3)** instructor recruitment is admin-entered (no public application form); **(4)** the Faculty
page explains the selection standards and lists only approved instructors who opt in.

**Design system.** Colours unchanged (tokens only; `globals.css`, logos and icon untouched). Added the editorial serif
Cormorant Garamond (bundled from npm, `--font-serif`, class `SERIF` in `app/brand.tsx`) for headlines; sans-serif stays for
body and controls. `app/brand.tsx`: Eyebrow, SectionHead, NumberedList, ProgrammeCard (no price, no topic list, one
"Explore Programme"), PageHero, button styles. Hairline rules and smaller radii replace rounded cards and gradients on
the public pages and dashboards.

**Pages.** Shared header (`app/header.tsx`, nav in `lib/nav.ts`): Home, About, Programmes, Our Faculty, The Learning
Experience, Admissions, Sign in. New: `/about/`, `/programmes/`, `/faculty/`, `/learning-experience/`, `/admissions/`.
Home rebuilt around "For those made for more." Shared footer everywhere. Copy: `lib/institution.ts`,
`lib/programme-content.ts` (per-programme discipline, intro, opportunities, mastery, outcomes). Catalogue, names, prices
and durations unchanged (`lib/config.ts`).

**Programme pages.** Nine sections in the brief's order, a sticky Investment panel (price, guide amount, country), View
Curriculum (PDF in its own tab, or the curriculum viewer with the official outline), and **built-in enrolment** (#enrol):
the same flow as before, moved to `app/checkout/flow.tsx` and used both inline and on `/checkout/` (old links and the page
Paystack returns to).

**Admissions and capacity** (migration `0004_admissions.sql`): `programme_admissions` (mode open/scheduled/closed, limit
on/off, default students per instructor, reserved, listed), `admission_periods`, `instructor_programmes` (assignment and
max students), new `users` columns for verification. Rules in `lib/admissions.ts`; data in
`src/server/lms/data/admissions.ts`; logic in `src/server/lms/admissions.ts`; routes in `src/server/lms/routes/admissions.ts`.
Public `GET /api/admissions` returns state only. `POST /api/register` refuses closed/upcoming/full (409) before saving or
charging; fails open if the tables do not exist yet.

**Verification.** New instructors start at `application_received`; they cannot sign in (`canSignIn`) or be assigned
students (`isApproved`) until approved; approval requires identity, credentials and technical checks and sends the invite;
suspended/rejected sign them out. Stage changes are audited. Public `GET /api/faculty` lists approved + active + opted-in
instructors without contact details.

**Admin UI.** New tabs Admissions (status, mode, capacity table, limits, assignments, periods) and Recruitment (candidates,
checks, stages, faculty opt-in). Enrolment instructor choices list approved instructors only.

**Tests.** `tests/admissions.test.ts` (8) and `tests/transform.test.ts` (8); older tests updated where the brief changed a
decision (hero headline, title, enrolment link, curriculum fallback, files moved to `flow.tsx`). The colour snapshot lost
two lines: the checkout accents moved to `flow.tsx` and use the existing tokens (no colour added).

## Owner changes after Phase 9 (20 Nov 2026), these override earlier decisions and the spec
- The pillars band under the hero ("One teacher. One student." / "Flexible") is removed. (Spec acceptance 5's "band below the hero" no longer applies.)
- Cloud Engineering: ₦450,000 with NO crossed-out price (the ₦700,000 strike, "36% OFF" badge and "Save" chip are gone).
- No currency selector in any page header. Prices show in naira everywhere except checkout: the order summary uses the visitor's
  detected currency for the "≈" guide, and the payment step has a "Show amounts in" selector (`PayCurrency` in `app/currency.tsx`).
- Files: `lib/config.ts`, `app/page.tsx`, `app/site-parts.tsx`, `app/currency.tsx`, `app/programmes/[slug]/page.tsx`, `app/checkout/page.tsx`,
  `app/checkout/server-pay.tsx`, `db/seed-programmes.sql` (regenerated), tests updated (programmes, phase2, phase4).
- If you already ran `npm run db:migrate` with the old seed, refresh the programmes table:
  `npx wrangler d1 execute skillmountainacademy-db --remote --file db/seed-programmes.sql`

## Phase log (chat 2)
### Phase 1 verification
- `npm ci` OK. Build failed on a Next.js security advisory (16.4.2): upgraded `next` and `eslint-config-next` to 16.4.6 (same minor line). `npm audit`: 0 vulnerabilities.
- Lint error fixed in `app/page.tsx` (the removed-programme notice now sets state on the next tick).

### Phase 2: programme pages and the louder message
- Hero headline is now "Flexible, one-on-one learning." (fluid, bold, largest type on the site). "one-on-one" is `text-brand-orange`
  on an `bg-indigo` highlight, because orange on cream is only about 2.3:1 contrast; orange on indigo is about 6.9:1. No new colours.
- Full-width indigo pillars band directly under the hero (`PillarsBand`). The group pillar appears only if `FLAGS.GROUP_ENABLED`.
- The message is repeated in the page title, meta description, OG/Twitter descriptions, a strip at the top of every programme page and of checkout.
- "homeschool": the hero mention was removed; two remain (Our approach section, first FAQ).
- New `/programmes/<slug>/` pages (8): title, description, Course JSON-LD, price, duration, What you'll learn, View curriculum (new tab) +
  Download, Career Launch Package, trust lines with a Refunds link, Register buttons. Home cards link to them. Sitemap lists them.
- Curriculum: `scripts/curricula.mts` runs before every build (`prebuild`). It warns for each missing `public/curricula/<slug>.pdf`
  (button disabled with a short note) and reads PDF bookmarks as the "What you'll learn" headings (no bookmarks: the list in `lib/config.ts`).
- The 404 page's "404" numeral went from text-6xl to text-5xl so the hero stays the largest type everywhere.
- Files: `lib/config.ts` (FLAGS, MESSAGE, careerPackage), `lib/curricula.ts`, `lib/curricula.generated.json`, `lib/photos.ts`, `lib/format.ts`,
  `scripts/curricula.mts`, `app/site-parts.tsx`, `app/programmes/[slug]/page.tsx`, `app/page.tsx`, `app/components.tsx`, `app/layout.tsx`,
  `app/checkout/page.tsx`, `app/not-found.tsx`, `app/sitemap.ts`, `public/_redirects`, `tsconfig.json`, `package.json`, tests (`tests/helpers.ts`,
  `tests/phase2.test.ts`, `tests/fixtures/*.pdf`, `tests/site.test.ts`).

### Phase 3: Worker, D1, forms
- `wrangler.jsonc`: `main: src/worker.ts`, assets binding `ASSETS` with `run_worker_first: ["/api/*"]` (static pages still bypass the Worker),
  D1 `DB` (skillmountainacademy-db, `migrations/`), KV `KV` (cache only), one cron `0 5,17 * * *`, public `vars`, `define` for lib/config.ts.
- `migrations/0001_init.sql` (programmes, registrations, orders, instalments, payments, webhook_events, holds, children_enquiries,
  rate_limits; money in kobo) and `0002_seed_programmes.sql` (generated from config by `npm run db:seed-sql` → `db/seed-programmes.sql`).
- `src/server/repo.ts` is the only file with SQL (prepared statements; registration + order + instalments in one `batch()`).
- Endpoints: `GET /api/status`, `POST /api/register`, `POST /api/children-enquiry` (plus Phase 4-6 routes, see below).
  Each form: same-origin check, size limit, validation, Turnstile (`TURNSTILE_SECRET`), D1 rate limit (5 per 10 min per IP hash),
  Resend emails (learner + owner), mirror to the Google Sheet (`SHEET_WEBHOOK_URL`). IPs are stored only as salted hashes.
- Fails safely: no database, tables not migrated, or a missing secret → HTTP 503 with a plain "not set up yet, contact us" message.
- `docs/google-sheet-script.gs`: honours `notify:false` (no duplicate bank-transfer email when Resend sent one) and logs
  `payment` and `children` mirror posts to new tabs "Payments (from website)" and "Children enquiries".
- Tests: `tests/worker-harness.ts` bundles the Worker with esbuild and runs it in Miniflare (local D1/KV, every outbound call mocked);
  `tests/phase3.test.ts` (12 tests). `npm run lint` now also type-checks the Worker (`src/tsconfig.json`).
- New dev dependencies: `miniflare`, `esbuild` (same versions Wrangler uses), `pdfjs-dist` (Phase 2).

### Phase 4: currency
- `GET /api/geo` returns Cloudflare's `request.cf.country`, the currency (NG→NGN, US→USD, GB→GBP, eurozone→EUR, else USD) and cached rates.
  Browser fallback (time zone, then language) when the API is unreachable. Header currency switcher (home, programme pages, checkout)
  overrides detection and is remembered in localStorage.
- Rates: cron fetches `open.er-api.com/v6/latest/NGN` (free, no key; attribution link "Rates By Exchange Rate API" shown whenever a
  converted price is on screen; data updates daily) with the CC0 jsDelivr currency-api as fallback, into KV key `fx:NGN`.
  Last known rates are kept if both fail. Without rates only naira is shown (other currencies disabled in the switcher).
- `lib/pricing.ts` (shared by site and Worker): whole-unit rounding, "≈" for non-NGN, Intl.NumberFormat, converted instalments that add up exactly.
- Checkout states: "Paystack will charge ₦X in Nigerian naira (NGN)" plus the approximate converted amount. Orders store
  `display_currency`, `fx_rate` and `fx_at`.
- Files: `app/currency.tsx` (new), `lib/pricing.ts` (new), `src/server/routes/geo.ts`, `app/components.tsx` (Price uses Money; CloudBadges `dark`),
  `app/page.tsx`, `app/site-parts.tsx`, `app/programmes/[slug]/page.tsx`, `app/checkout/page.tsx`, `tests/phase4.test.ts`.

### Phase 5: timed price hold (dormant)
- Turns on only for a programme whose `timedPrice` is set in `lib/config.ts`. Today every programme has `timedPrice: null`, so the site
  makes no hold request at all.
- `GET /api/hold?p=<slug>` (src/server/routes/hold.ts): 48-minute hold, recorded in D1 (`holds`), signed HttpOnly `sma_hold_<slug>` cookie
  (HMAC-SHA256 with `HOLD_SIGNING_KEY`) plus a signed visitor cookie. No restart for 7 days, checked by visitor AND by IP hash.
  Checkout prices the order from config + a valid, unexpired hold only; the browser's amount is ignored.
- `app/hold.tsx`: countdown (screen readers hear only 30/10/5/1-minute milestones; minutes only with reduced motion), timed price
  with the regular price crossed out, "Offer ended. The regular price applies." Exit prompt once per visit (cursor leaves the top,
  back button, or returning to a hidden tab) with "Secure my seat" / "Not now"; focus is trapped, Escape closes, "Not now" after
  pressing back lets the visitor leave. No scarcity claims.
- Checked visually with a temporary timed price through `wrangler dev` (then reverted).
- Files: `app/hold.tsx` (new), `src/server/routes/hold.ts`, `app/programmes/[slug]/page.tsx`, `tests/phase5.test.ts`, `tests/worker-harness.ts` (config patching for tests).

### Phase 6: checkout, Paystack, instalments, groups
- Checkout asks `GET /api/status`. Server flow when the database + Turnstile (secret AND `NEXT_PUBLIC_TURNSTILE_SITE_KEY`) are ready;
  card payments when `PAYSTACK_SECRET_KEY` is also set. Otherwise the ORIGINAL checkout (Google Form + Apps Script + Paystack popup)
  runs unchanged, with a "pay in 3 parts? message us on WhatsApp" line. So deploying before setup changes nothing for learners.
- Server flow: Pay in full / Pay in 3 parts (50/30/20) with amounts in naira plus the active currency, due dates (0/45/90 days;
  0/30/60 for 3-month training), "You pay ₦X now… Paystack charges in NGN", and "Live-session access is paused if a payment is more
  than 2 weeks late." The Worker computes the price (config + hold), saves everything, and initialises Paystack with the secret key;
  the learner is redirected to Paystack's page and back to `/checkout/?p=..&ref=..`, which confirms via `GET /api/order`.
- Webhook `POST /api/paystack/webhook`: HMAC-SHA512 signature check; payment recorded once per Paystack reference (D1 batch:
  payment + instalment + order status); amount and currency must match the part; welcome/receipt emails; mirror to the sheet.
- Instalments (cron, 06:00 Lagos): reminder 3 days before parts 2/3, signed `/api/pay?ref=..&t=..` link (redirects to a fresh
  Paystack payment) on the due date, overdue marked the day after, owner digest of parts more than 14 days late. Max 20 emails per run
  (free-plan limits). Bank-transfer orders are still confirmed by hand in the sheet, so they get no automatic reminders.
- Groups: `FLAGS.GROUP_ENABLED` (off) AND a programme `groupPrice` (all null). When on: lead adds 1-2 friends (name, email); one price;
  each friend gets their own registration row (role group_member, lead_id) and a welcome email.
- Home page shows a notice for `?notice=pay-unavailable` (pay link clicked before Paystack is set up).
- Files: `app/checkout/server-pay.tsx`, `app/turnstile.tsx` (new), `app/checkout/page.tsx`, `app/page.tsx`, `lib/config.ts` (turnstileSiteKey),
  `src/server/routes/payments.ts`, `src/server/cron.ts`, `src/server/repo.ts`, `wrangler.jsonc` (define), `tests/phase6.test.ts`.

### Phase 7: children's package
- New `/children/` page: parent account, consent, customised curriculum, one-on-one, flexible days. Parent enquiry form (name, email,
  phone, child's age 4-17, programme interest, optional message, consent, Turnstile) → `POST /api/children-enquiry` → D1 + email to
  the owner + confirmation to the parent + "Children enquiries" sheet tab. Without the backend it shows WhatsApp/email buttons.
- `FLAGS.CHILDREN_ENABLED` (off) plus `CHILDREN.programmes` (empty) in `lib/config.ts` gate a self-serve section; nothing shows today.
  Interpretation: the /children page and enquiry form are always visible (spec Phase 7.1-7.2); only self-serve checkout is behind the flag.
  The child checkout itself will be built when you supply ages, programmes and prices.
- New "Parents and children" card (6th) in "Who it's for" links to /children/. Sitemap lists /children/.
- Files: `app/children/page.tsx`, `app/children/enquiry-form.tsx` (new), `lib/config.ts` (CHILDREN, AUDIENCE links), `app/page.tsx`,
  `app/sitemap.ts`, `src/server/routes/children.ts`, `tests/phase7.test.ts`.

### Phase 8: trust and content
- `data/reviews.json` (Reviews section appears at 3+ valid entries) and `data/mentors.json` (Mentors section appears at 1+). Both empty:
  no invented reviews or mentors. Format in `data/README.md`; validation in `lib/content-rules.ts` (bad entries skipped, unsafe file names dropped).
- FAQ: new answers for AWS and Azure, the internship (no employment promise), instalments, certificates, the children's package and
  other currencies; the group-classes answer appears only when `GROUP_ENABLED` is on.
- Structured data: EducationalOrganization on every page (layout), FAQPage on the home page, Course on programme pages.
- Descriptive alt text on programme photos (hero slides, cards, checkout). Home footer now shows the contact email and phone.
- Legal text updated to match what the site now does (please have your lawyer review): Privacy (Resend, Cloudflare database and
  Turnstile, hashed IPs, instalment/currency/group/children data), Cookies (session/local storage items and the two hold cookies,
  which only exist when a timed offer is on), Terms v2026-11a (3-part payments and the 2-week pause; time-limited offers).
- Files: `data/*.json`, `data/README.md`, `lib/content.ts`, `lib/content-rules.ts` (new), `lib/config.ts` (FAQ, FAQ_GROUP, faqList),
  `app/page.tsx`, `app/layout.tsx`, `app/checkout/page.tsx`, `lib/legal.ts`, `lib/terms.ts`, `tests/phase8.test.ts`.

### Phase 9: quality
- Lighthouse mobile (local `wrangler dev`, simulated slow 4G): programme pages 90-94, checkout 95, children 92-94, terms 96-99 for
  Performance; 96-100 for Accessibility, Best Practices and SEO everywhere. Home page Performance 61-80 (original site, same test: 66-70),
  limited by the existing full-screen intro video; options for you in `docs/upgrade/LIMITS.md`.
- Home improvements that keep the same look: hero fades up with CSS only (no wait for JavaScript), first slide image high priority,
  intro video poster = its own first frame (`public/sma-intro-poster.webp`, cached a day in `_headers`). Checkout `<main id="main">` fixed
  (the skip link had no target).
- End-to-end browser run (Puppeteer + `wrangler dev` + local D1) of the new checkout: found and fixed a display bug where converted
  parts did not add up to the converted total (155+93+62 vs 311). Regression test added.
- Route-by-route free-plan review: `docs/upgrade/LIMITS.md`. Bundle ~60 KiB; cron capped at 20 learner emails per run.
- Colour diff vs the original upload: `app/globals.css`, both logos, `app/icon.png` and `public/og-share.jpg` are byte-identical; every hex
  value in the code is a Phase 0 brand value; new files use Tailwind tokens only (a test enforces this).
- Tests: 74 in 11 files (`npm test`), Worker integration tests in Miniflare.

## Acceptance tests (SPEC.md)
| # | Test | Result | Evidence |
|---|---|---|---|
| 1 | IELTS and Data Analytics gone; old links redirect home | PASS | tests/site.test.ts; built HTML scan |
| 2 | All eight programmes live with Register; no "Coming soon" | PASS | built HTML scan; tests/programmes.test.ts |
| 3 | Cloud track: 3 programmes, prices, levels, AWS/Azure badges, comparison | PASS | tests/programmes.test.ts |
| 4 | Durations as training + internship; Digital Marketing 3 + 3 | PASS | tests/programmes.test.ts; built HTML |
| 5 | Hero headline largest text; band below it | PASS | tests/phase2.test.ts (font-size comparison across all pages) |
| 6 | Currency switching NGN/USD/GBP/EUR; checkout states the charged amount | PASS in tests and local browser run; live check needs your deploy | tests/phase4.test.ts; e2e |
| 7 | Checkout price = server calculation; tampering changes nothing | PASS | tests/phase5.test.ts, phase6.test.ts |
| 8 | Instalments add up exactly; webhooks idempotent | PASS | tests/phase6.test.ts, phase4.test.ts |
| 9 | Curriculum buttons open the right PDF in a new tab | PASS for the code; NEEDS YOUR STEP (upload the 8 PDFs) | tests/phase2.test.ts |
| 10 | Group and children features invisible while flags off | PASS | tests/phase6.test.ts, phase7.test.ts, phase8.test.ts |
| 11 | Forms reject submissions without a valid Turnstile token | PASS (Worker); live needs your Turnstile keys | tests/phase3.test.ts |
| 12 | Colour-token diff empty | PASS | tests/site.test.ts; byte comparison with the original upload |

## How to continue in a new chat
1. Make sure package installs are allowed in your network settings, then open a NEW chat.
2. Upload this ZIP and paste:
   "Continue the SMA website upgrade. Read docs/upgrade/HANDOVER.md and docs/upgrade/SPEC.md, run npm ci, npm run build, npm run lint and npm test, then start the next phase in the Status table."

## Owner decisions (these override the spec)
1. BRAND COLOURS: never change or add colours. The spec's mentions of "sage green" and "peach" are wrong. The only colours are
   the existing ones in `app/globals.css` (cream #fcf9db, paper #fffdf0, navy #14296b, indigo #1e0e6f, plum #5b2270,
   red #c8233a, orange #f7892b, ink #16163a), the existing gradients, and the few existing hex values listed in
   `colour-snapshot-phase0.txt`. That file's colour lines and hashes must stay identical after every phase.
2. Hero highlight: "one-on-one" uses the existing BRAND ORANGE (`text-brand-orange`, #f7892b). It is the largest type on the site,
   so it counts as large text. Keep it bold. If contrast on cream needs help, use a heavier weight or the existing indigo
   section background, never a new colour.
3. Cloud Engineering: ₦450,000 and KEEP ₦700,000 crossed out (36% OFF).
4. Cybersecurity: ₦650,000, NO crossed-out price (remove the ₦850,000), 4 months training + 2 months internship.
5. Testing: build and test after every phase (`npm ci`, `npm run build`, plus the tests you add).

## Phase 0 audit results
| Item | What exists today |
|---|---|
| Worker entry | None. Assets-only Worker (`wrangler.jsonc`). `src/worker.ts.example` is an unused placeholder. |
| D1 / KV / Cron | None (D1 block commented out in `wrangler.jsonc`). |
| Turnstile | None. The checkout has a hidden honeypot field only. |
| Email | No Resend. Emails go through Gmail by Google Apps Script (`docs/google-sheet-script.gs`, MailApp). |
| Paystack | Inline popup in the browser (`app/checkout/page.tsx`) with the public key. The amount is set in the browser, but the Apps Script verifies with the secret key and checks amount >= its own FEES list. Optional webhook path in the script. |
| Forms + Google Sheet | Registration posts to a Google Form (5 fields) and to the Apps Script `apply` action ("Applications" tab). Mailing list posts to `subscribe` ("Mailing list" tab). Bank-transfer flow: admin types PAID in the sheet. |
| Currency | No detection. Fixed `usdRate: 1400` in `lib/config.ts`. Hardcoded "≈ US$" labels on cards, hero slides, goal picker and checkout. |
| Timer / price hold | None. |
| Instalments | None. |
| Curriculum | `CURRICULUM_LINKS` in `lib/config.ts` all empty, so the modal shows "coming soon". No `/curricula/*.pdf` files. |
| Reviews | `REVIEW_SHOTS` (screenshot images), empty, so the section is hidden. No mentors section. |
| Redirects | `public/_redirects` sends old IELTS paths home. `/checkout/?p=ielts` is still a live page. |
| Programme pages | None. Programmes only appear as cards on the home page. |
| "Coming soon" | UI/UX, Data Analytics and Web Development cards, and the "Coming soon" text in `app/page.tsx`. |
| Homeschool wording | Hero, "Our approach" section and FAQ (more than two mentions). |
| Meta | Keywords tag present. OG image alt says "University". No Abuja in the description. |

Live site check (19 Nov 2026): it matches these files. Cybersecurity live: ₦650,000, was ₦850,000, no duration shown,
blurb and learn list as in `lib/config.ts`.

## Phase 1 results (cleanup and restructure)
- `lib/config.ts`: programmes now use the spec's shape (slug, price, was, trainingMonths, internshipMonths, level, audience,
  track, timedPrice null, fastTrack false, curriculum, groupPrice null). Eight live programmes: graphics, uiux, webdev,
  marketing, cybersecurity, cloud, devops, cloud-devops. IELTS and Data Analytics removed. The `live` flag is gone (all are live).
  Helpers: `findProgramme` (old slugs `cyber` and `web` still work), `duration`, `finalPrice`, `FAST_TRACK` (off), `PAY_PLAN`.
  Removed `usdRate` and the `DURATIONS` form options. Goal picker covers all eight programmes.
- Home page: no "Coming soon" anywhere, no "≈ US$" labels, durations read "X months training + Y months internship",
  AWS/Azure text badges on Cloud track cards, a new "Which one is right for me?" Cloud track comparison under the programme
  grid, and a dismissible notice when a visitor arrives from an old IELTS or Data Analytics link (`/?notice=removed`).
- Checkout: `/checkout/?p=ielts` (and `data`) sends the visitor to `/?notice=removed`. The "Preferred programme duration"
  question is removed; the programme's real duration is sent to the sheet in the same `duration` field. No dollar labels.
- Meta: keywords tag removed, Abuja added to the description, OG image alt now says "Academy".
- `public/_redirects`: IELTS and Data Analytics paths go to `/?notice=removed` (301).
- `docs/google-sheet-script.gs`: FEES and CURRICULUM now list the eight programmes by their exact names.
- `assets/photos/photo-ielts.webp` deleted. `photo-data.webp` is now the Cloud & DevOps photo.
- Tests: `tests/programmes.test.ts`, `tests/site.test.ts`, run with `npm test` (Node 22 built-in runner, no new packages).
  `site.test.ts` includes the colour-snapshot check: globals.css and logo hashes identical, and the same hex values in the
  same files as Phase 0 (line numbers are allowed to move, because editing a file shifts them).
- Colour diff: empty. `app/globals.css` was not touched.

## Owner to-do
The complete, ordered list with exact settings and commands is `docs/upgrade/OWNER-CHECKLIST.md`. Items kept below for history.

### Running list from earlier phases
Phase 2 adds: 7. Put the eight curriculum PDFs in `public/curricula/` named `graphics.pdf`, `uiux.pdf`, `webdev.pdf`, `marketing.pdf`,
`cybersecurity.pdf`, `cloud.pdf`, `devops.pdf`, `cloud-devops.pdf`. Add PDF bookmarks for the module headings if you want them shown.

Phase 3 adds (details and exact commands are in the final checklist): create D1 + KV and paste their ids into `wrangler.jsonc`,
run `npm run db:migrate`, set the Worker secrets, redeploy the updated Apps Script.

### From Phase 1
1. Copy the updated `docs/google-sheet-script.gs` FEES and CURRICULUM blocks into the live Apps Script and deploy a New
   version. Until then, applications for UI/UX, Web Development and Cloud & DevOps are silently dropped by the script.
2. Confirm the Web Development price (₦500,000 is a placeholder).
3. Review the new blurbs and "What you'll learn" lists for UI/UX, Web Development and Cloud & DevOps (written by Claude).
4. Level text for the non-cloud programmes is set to "Beginner to advanced". Change it in `lib/config.ts` if needed.
5. DevOps went from ₦450,000 to ₦500,000, as the spec says.
6. The share image itself (`public/og-share.jpg`) still says "University" in the picture. Only its alt text was fixed.

## Files not in the original upload (not needed)
`assets/photos/photo-megaphone.webp` (unused) and `public/reviews/README.txt`.

## Premium institutional experience (owner brief, 21 Nov 2026)
Brief: "MASTER IMPLEMENTATION PROMPT: PREMIUM INSTITUTIONAL EXPERIENCE, ADMISSIONS, AUTHENTICATION & LEARNING ENVIRONMENT",
plus owner asks: modern dashboard design (no serif "old" look), fix adding tutors and students, admit offline-paid students.

- Numbers: students `SMA/yy/000001` (sequence per year, Lagos time), admins `SMA/ADM/`, faculty `SMA/FAC/` on approval
  (`src/server/lms/ids.ts`, migration 0005). Old `SMA26-XXXXX` numbers are kept. A unique index stops duplicates.
- Admin admission: `POST /api/app/admin/admit` (`routes/admit.ts`) and the **Admit a student** screen.
- Sign-in: no public links; three entrances share `app/app/entry.tsx`: `/app/student/login/`, `/app/instructor/login/`, `/app/login/` (admins only, enforced by the server via `portal`). Confirm page: `/app/confirm/`. Links are single use,
  a new link cancels older ones, the return address (`next`) is restricted to `/app/...`, the email is remembered on the device.
- Dashboards: one shell (`app/app/shell.tsx`): sidebar, notifications (urgent first, mark read, jump to the item), account menu.
  Student, instructor and admin sections are tabs addressable as `/app/?tab=...`. Sans type (Montserrat/Carlito) only.
- Notifications: priority and categories (`lib/notify-rules.ts`); students can switch off optional reminder/update emails.
- Emails: one official layout (`src/server/email.ts`); "Admission confirmed" then a separate access email.
- Database errors from a missing migration now return 503 "Run npm run db:migrate" (`src/server/lms/api.ts`).
- Student coursework list now covers this week plus the next 14 days (work due Monday showed nothing on a Saturday).
- Public site: repeated sections removed, each page has one purpose; programme pages end in "Apply for Admission"; the
  founding year is not stated anywhere; checkout keeps a draft if the visitor leaves.
- Tests: 142 passing (`tests/identity.test.ts` new; lms1, lms3, lms6, phase2, phase6, transform updated to the new brief).
- Emails (21 Nov, later): new designed layout in `src/server/email.ts`: logo header, a hero with the student photo on the
  right, a gradient button, and an ink footer with logo, social icons, links and contact. `letter()` for learners,
  `notice()` (no photo) for staff alerts. Images live in `public/email/` and load from skillmountainacademy.com/email/.

### Email designs (21 Nov 2026)
`src/server/email.ts` has nine card designs (`EmailKind`): admission, login (students), instructor, admin, enquiry,
notification, reminder, payment, graduation. Each has its own label, hero colour and picture (`public/email/hero-*.png`,
the student photo for admissions). Notifications choose a card through `designOf` in `lib/notify-rules.ts`. Completing an
enrolment (Admin > Enrolments > status Completed) now sends a graduation notice. Images load from the live site, so emails
sent before the new code is deployed show the old images. Bump `V` in email.ts when a picture changes.

### Instructor onboarding (21 Nov 2026)
Migration 0006 adds headline, achievements, certifications, languages, country_origin, country_residence, profile_submitted_at,
verified_at. Unverified instructors can sign in, but `api.ts` (ONBOARDING_PATHS) allows them only /api/me, photo upload,
notifications, logout and `/api/app/instructor/onboarding(/submit)` (`routes/onboarding.ts`). Approval in Recruitment sends the
"verified" notice; `verified` is in selfView, instructorPublic and /api/faculty, and `VerifiedBadge` (app/app/ui.tsx) shows it.
Sign-in pages: quotes in `lib/quotes.ts` (documented attributions only), background photos per portal in `app/app/entry.tsx`.
Confirm links carry `&p=<portal>` so /app/confirm/ greets each role correctly.

### Academic redesign (21 Nov 2026, "MASTER UI/UX REDESIGN & ACADEMIC LEARNING PLATFORM PROMPT")
- Dashboards: `app/app/shell.tsx` is now a white header (logo, context, calendar, messages, notifications, profile) with a
  brand-colour navigation bar ("More" holds overflow sections) and a white drawer on phones. White page, light neutral
  surfaces, sans typography, no decorative capitals, readable small text, 36-44px tap targets.
- Student: Home (welcome, next class, Your Academic Tasks, announcements and messages, My Programme, upcoming events,
  academic progress, resources), My Programme (module cards with topic completion, from `/api/app/programmes/:slug/courses`
  which now returns the student's own `completedAt` per lesson), Learning Materials (+ assistant), Assignments,
  Assessments, Calendar (`app/app/calendar.tsx`: upcoming list and month grid), Messages, Notifications, Profile.
- Instructor: Overview, My Students, My Programmes, Teaching Calendar, Class Sessions, Assignments, Assessments,
  Attendance, Messages, Academic Resources, Instructor Profile.
- Admin: Overview (dense table + "needs your action"), Students, Instructors (verification / activity / accounts),
  Programmes, Admissions (admit / intake and capacity), Payments, Academic records, Instructor allocation, Attendance,
  Assessments (new read-only `GET /api/app/admin/coursework`), Learning materials, Notifications, Security and audit.
- Public (owner's exceptions: website colours and the stylish serif hero are unchanged): cream/paper backgrounds,
  Cormorant Garamond headlines and the italic "made for more." hero stay; homepage order:
  hero, Academy, programmes, records and certification (sample certificate clearly labelled), learning model, faculty,
  admissions pathway, questions; catalogue search + discipline/level filters (`app/programmes/catalogue.tsx`); programme
  page order: introduction, outcomes, audience, curriculum, duration, practical work, internship, faculty, investment
  and admission. Splash shortened to 1.8 s (still skipped for reduced motion and after the first visit).

- Correction (same day): an earlier pass had moved the public site to white with sans headlines; that was reverted to
  the owner's colours and serif. Dashboards use a soft neutral page (`bg-ink/[0.03]`) under white cards ("white should
  be subtle"). Admin gained **Reports** (summary from overview/finance/academics, CSV downloads built in the browser)
  and **Website content** (admission status shown per programme, published faculty, curricula; fixed copy explained).
- Before/after screenshots: `docs/upgrade/screens/before-after.png`.

## Final refinement (owner brief, 21 Nov 2026: "FINAL WEBSITE REFINEMENT, BRAND PRESENTATION & PLATFORM IMPROVEMENT")
Migration **0007_refinement.sql** (additive only): AI Automation programme row; tables `call_bookings`, `assistant_enquiries`,
`weekly_items`, `app_settings`, `contact_log`; columns `class_sessions.attendance_detail`, `users.meet_link` and the
`users.guardian_*` fields. Run `npm run db:migrate` before deploying the Worker (missing columns answer 503 until then).

- **Colours.** Public and dashboard background `#FFFDF0` (`bg-paper` on `<body>` and the dashboard shell; globals.css is
  untouched); cards, tables and forms white; investment and payment panels `#F8F8F9` (`PANEL_BG` in app/components.tsx);
  footer `bg-ink`. Blue and orange remain the action colours. The colour snapshot records the authorised `#f8f8f9` uses
  and the removal of the WhatsApp green.
- **AI Automation.** `lib/config.ts` (`fullPaymentOnly: true`, ₦300,000, 1 month training + 1 month internship), copy in
  `lib/programme-content.ts`, Academy photo until a dedicated one is supplied (`lib/photos.ts`). Instalments are refused
  by `/api/register`, `/api/app/admin/admit` and `/api/quote`, and hidden in checkout, the admin admit form and trust lines.
- **Currency.** `GET /api/quote?programme&country&plan` (src/server/routes/geo.ts) converts on the server from the KV rates
  (refreshed by cron every 12 h, timestamped). NG→NGN, GB→GBP, euro area→EUR, everyone else USD. Paystack (verified:
  NGN for Nigerian businesses; USD only with an approved domiciliary account; no GBP/EUR) charges naira, and the payment
  step states the naira amount before payment. `QuotePrice` (app/currency.tsx) shows the selected currency only.
- **Public pages.** Homepage (slider fixes, "Choose a discipline.", learning proposition, nine programmes, "Before you
  apply" 4×4 accordion from `FAQ_GROUPS`, pre-footer statement attributed to the Academy), programme page (facts block,
  weekly commitment, no section labels), Faculty (horizontal cards, circular `VerifiedMark`), Learning Experience,
  About and Admissions rewritten to the brief.
- **Admissions assistant** (`app/assistant.tsx`, `POST /api/assistant/ask`, `src/server/lms/routes/desk.ts`) replaces the
  WhatsApp button: answers only from programme config, live admission status, FAQ and standards; `[[HANDOFF]]` offers a
  call or email. Each question is logged (`assistant_enquiries`) with programme, answered and follow-up flags; deleted
  after 180 days by the daily cron; never shown to other visitors; not used for marketing. Admin > Admissions > Assistant
  enquiries.
- **Book a call** (`app/book-call.tsx`, `POST /api/bookings`): saved, emailed to Admissions and the applicant, notified in
  the admin dashboard; Admin > Admissions > Call requests assigns an administrator and records status and notes. No
  automatic calls. There is no WhatsApp Business integration, so no WhatsApp notification is sent.
- **Instructor.** `app/app/instructor-records.tsx`: My Students cards (`GET /api/app/instructor/records`: sessions,
  attendance, late/excused, assignment/test/assessment averages, academic average: no GPA scale exists), Class Sessions
  (My schedule + Live teaching screen; Meet opens in a new tab, never embedded), Attendance (week, month, per session;
  outcome buttons Completed / Attended late / Student missed / Excused absence), Google Meet settings
  (`GET|PUT /api/app/instructor/meet-link`, apply to classes without a link or to all).
- **Weekly checklist** (`app/app/weekly.tsx`, `src/server/lms/routes/engagement.ts`): lesson, assignment, weekly test and AI
  revision are ticked only from records; videos, practical exercises, classwork and questions by the student; instructors
  add tasks. Only the current week can change.
- **Engagement alerts** (`src/server/lms/rules.ts`): thresholds for missed classes, overdue assignments, missed
  assessments, low average and days without a class, editable in Admin > Students > Monitoring.
- **Admin.** Students > Monitoring (records, alerts, phase: training/internship month, weekly checklist, last contact;
  per student: editable email from a respectful template, guardian details with recorded authorisation, guardian contact
  only when authorised, call and attempt log). Programmes > Investment and currency (rates with time and source,
  refresh, every programme's price in NGN/USD/GBP/EUR, payment terms).
- **Tests:** `tests/refinement.test.ts` (11 tests) plus updated earlier tests. 162 tests pass.

## Stage 2B (22 Nov 2026)

Owner model (`OWNER_EMAIL`, one-time bootstrap, owner console, permanent removal with approval), closed the Stage 2 unassigned-admin
privilege escalation, MFA re-enrolment after reset, owner break-glass, D1-backed IP key with strict mode, retention backlog
monitoring, live-class expiry messaging. Report: `docs/SMA_STAGE_2B_SECURITY_VERIFICATION.md`. Migration 0009. Tests: `tests/stage2b.test.ts`.

## Stage 2C (22 Nov 2026)

Owner bound to one account at bootstrap (`owner_record`, migration 0010, immutable by triggers); owner and administrator-management
actions require an authenticator-verified session (fail closed); atomic bootstrap; legacy administrator review and optional
read-only policy; removal returns teaching to reassign and removed accounts get no email; append-only audit log in the database;
audit-log retention owner-only. Report and Stage 3 handover: `docs/SMA_STAGE_2C_FINAL_SECURITY_GATE.md`. Tests: `tests/stage2c.test.ts`.

## Stage 3A (22 Nov 2026)

Backup, restore, preflight and recovery tooling in `scripts/db/` (logical backups, because `wrangler d1 export` refuses this
database's FTS5 table; manifests; optional encryption; isolated restore verification; manifest comparison; fail-closed
migration preflight with an SQLite-aware parser and reviewed exceptions; rehearsal on a restored copy; gated `npm run db:migrate`).
Data classification in `scripts/db/classification.mts`; expected schema in `db/schema.expected.json` and
`src/server/schema-version.ts` (shown in Admin > Platform). Documents: `docs/SMA_STAGE_3A_*.md`. Tests: `tests/db-preflight.test.ts`,
`tests/db-recovery.test.ts`.

## Prompt 02: production set-up (4 Dec 2026)

**Goal.** Switch on the features that are coded but off in production: uploads (R2), payments (Paystack), holds,
the migration level and email DNS.

**Already done before this prompt (checked in the code, not rebuilt):**
- **Every upload and download path fails safely without R2.** Coursework submissions, learning materials, profile photos,
  recruitment and applicant documents, and interview documents answer `503 not_configured` with a clear message
  ("You can type your answer instead", "Add links to your CV instead"). Deletions are skipped.
- **Dedicated `IP_HASH_SALT` (audit F5), done in Stage 2.** IP pseudonyms are an HMAC under `IP_HASH_SALT`. There is no
  constant: the old `"sma"` salt is gone. Without the secret, the Worker uses a random key generated once and stored in D1;
  with `IP_HASH_STRICT="true"` it refuses instead (503).
  - **Deliberate difference from the prompt:** it does **not** fall back to `HOLD_SIGNING_KEY`. Stage 2 removed that link
    so one leaked key cannot expose both price holds and visitor pseudonyms, and a test enforces it. If you want the
    prompt's exact behaviour, tell the engineer; it is a small change.
- `/api/status` already reported the latest applied migration (`schema.applied`) and whether R2 is bound (`ready.uploads`).

**Changed in this prompt:**
- **R2 bindings.**
  - `wrangler.jsonc` now binds `BUCKET` to `sma-files` (the default name; change it if you chose another). **The bucket
    must exist before the next deploy** (OWNER-CHECKLIST P1).
  - `wrangler.staging.jsonc` binds staging's own bucket, `sma-files-staging`.
- **Staging check.** `scripts/deploy/staging-check.mts` now allows R2 in staging only for a bucket whose name contains
  "staging" and differs from production's. Before, any R2 binding in staging was refused as "not approved".
- **`/api/status` `setup` block:**
  - `migration` (latest applied migration file);
  - `r2Bound`;
  - `paystackMode`: `off`, `test`, `live` or `unrecognised`, from the key prefix only;
  - `emailConfigured`, `holdSigningKey` and `ipHashSalt` (booleans only).

  No secret, id or key material is returned (`paystackMode()` in `src/server/env.ts`).
- **Owner checklist.** New section P covers the R2 bucket and deploy, the gated migration, the secrets, the Paystack
  webhook, Resend DNS (F4), a TEST payment end to end, switching to live, and creating the three test accounts.
- **Two failing tests fixed (both were test problems; the code was correct):**
  - The backup-shipping test expected a fixed November folder while the manifest date was "now", so it failed from
    December. The test now pins both times.
  - The staging-configuration test expected staging's ids to be unfilled. The owner has since filled them. The test now
    checks that the real file is isolated, keeps the unfilled cases, and adds the R2 cases.
- **Deploy-gate tests updated for the approved R2 binding.** Production `wrangler.jsonc` now binds R2, so the tests'
  approved release states `R2_APPROVED=true`. The gate rule itself is unchanged: the tests now prove the real
  configuration is refused when `R2_APPROVED` is false or missing, and that a configuration without R2 needs no
  approval. If you deploy through the gated workflow, set the repository variable `R2_APPROVED=true`
  (OWNER-CHECKLIST P1.4).

**Files touched:**
- `wrangler.jsonc`, `wrangler.staging.jsonc`
- `src/server/env.ts`, `src/worker.ts`
- `scripts/deploy/staging-check.mts`
- `tests/prompt02-production-setup.test.ts` (new, 6 behaviour tests), `tests/stage3b-gates.test.ts`
- `docs/upgrade/OWNER-CHECKLIST.md` (section P), `docs/upgrade/HANDOVER.md`

**No database change.** No migration was added or edited. Nothing was deployed, and no secret, production setting or
DNS record was changed.

**Watch out.** `wrangler deploy` from this workspace releases everything not yet live, and needs the database at
`0019_recruitment.sql` first (OWNER-CHECKLIST P2).

## Prompt 03: administrator security (4 Dec 2026)

Audit findings F1 (email link only; every administrator has full power) and F8 (30-day sessions; no "sign out
everywhere").

**Already done before this prompt (Stage 2, 2B, 2C; checked in the code, not rebuilt):**
- **Authenticator-app two-step sign-in (TOTP)** with 10 single-use recovery codes. Secrets are encrypted (AES-256-GCM
  under `MFA_ENCRYPTION_KEY`), recovery codes stored as SHA-256 hashes, replayed codes refused, attempts rate limited.
  Enrolment screen exists. A Super Administrator can reset another administrator's factor (audited, emailed; never
  their own).
- **Permission levels enforced on the server** for every administrator route (default deny, `permissions.ts`, a test checks
  the table is complete). Tabs are hidden to match. The groups are Super, Finance, Admissions, Academic, plus Faculty, Student
  Support and Read-only Reporting.
  - Administrators without a group keep full day-to-day access, which is the prompt's "existing admins become super admin"
    without changing anyone's record. Only the owner appoints Super Administrators.
  - There is no refund feature in the code yet; when one is built, it belongs to the Finance area.
- **Sign out of all devices** (`POST /api/auth/logout-all`) was in the account menu. Suspension, role and group changes
  already ended a person's sessions.
- **Managing administrators** already existed:
  - invite: Institution → Invite one staff member;
  - change level: Security → All accounts → Administrator group, or the Owner console;
  - suspend: Security → All accounts.

  All are audited, need a reason, and need the authenticator code.

**Changed in this prompt:**
- **Two-step sign-in is now required for administrators by default** whenever `MFA_ENCRYPTION_KEY` is set and usable
  (32 bytes). Before, it was required only when `MFA_ENFORCE_ADMINS="true"`.
  - `MFA_ENFORCE_ADMINS="false"` is the owner's opt-out.
  - Without a usable key it cannot be enforced, so nobody is locked out by a set-up screen that cannot save.
  - Helper `mfaEnforced()` in `session-policy.ts`, used by the request gate, `/api/me`, MFA status and Security status.
- **Administrator sessions: 12 hours by default, not sliding** (was 30 days, sliding). After that, a new email link and the
  code are needed. `ADMIN_SESSION_HOURS` still overrides it. Instructors and students are unchanged.
- **New route `POST /api/app/admin/users/:id/sign-out`** signs a person out of every device without suspending them.
  - Area `users`, so Super Administrators and the owner.
  - Same authority rules as suspension: the owner's account only by the owner; administrators only by the owner or a Super
    Administrator, with the authenticator code.
  - Not on yourself.
  - 30 per administrator per hour; audited as `user.signed_out_everywhere` with the number of sessions ended.
  - Button: Security → All accounts → **Sign out everywhere**.
- **"Sign out everywhere" card** (`app/app/sessions-card.tsx`) on the student Profile, the instructor Profile and the
  administrator Security tab.
- **Tests.** `tests/prompt03-admin-security.test.ts` (new, 6 behaviour tests) covers:
  - non-finance administrators get 403 on 7 payment routes, refusals are audited, and Finance gets through;
  - the second factor is required by default: enrolment, 10 hashed codes, an encrypted secret, and the code at the next
    sign-in;
  - the opt-out, and no lock-out without a usable key;
  - the 12-hour administrator session;
  - sign out everywhere deletes every session;
  - an administrator signing someone else out: audit, authority, rate limit.
- **Existing tests.** The 22 test set-ups that configure an encryption key but test other features now state
  `MFA_ENFORCE_ADMINS: "false"`, which keeps exactly what they test. The enforcement default has its own tests.

**Files touched:**
- `src/server/lms/session-policy.ts`, `src/server/lms/api.ts`, `src/server/lms/routes/auth.ts`, `src/server/lms/routes/mfa.ts`,
  `src/server/lms/routes/security.ts`, `src/server/lms/routes/users.ts`, `src/server/lms/permissions.ts`, `src/server/env.ts` (comment)
- `app/app/sessions-card.tsx` (new), `app/app/admin.tsx`, `app/app/student.tsx`, `app/app/instructor.tsx`
- `tests/prompt03-admin-security.test.ts` (new), plus set-up lines in 17 existing test files
- `docs/upgrade/OWNER-CHECKLIST.md` (section Q), `docs/upgrade/HANDOVER.md`

No database migration; nothing deployed; no secret or production setting changed.

## Prompt 04: operations (4 Dec 2026)

Audit findings F3 (no D1 backup or restore test) and F11 (no CI, no error alerting). "Debt item 7" of the Prompt 01
audit could not be identified: the audit's debt list is not in the repository (only findings F1 to F12 are quoted in
`docs/SMA_SECURITY_REMEDIATION.md`).

**Already done before this prompt (checked, not rebuilt):**
- **CI.** `.github/workflows/ci.yml` (Stage 3B) already ran `npm ci`, both TypeScript checks, ESLint, the tests, the
  build, plus the migration check, `npm audit --audit-level=high` and the secret scan, but only for `main`.
- **Backups.** An encrypted off-Cloudflare backup (`backup.yml`, `npm run db:backup`), a restore verifier
  (`npm run db:restore:verify`) and a disaster-recovery runbook existed. All were off until the owner configures them.
  They do not run inside the Worker, keep nothing in R2, and have no backups table or Admin view.

**Changed in this prompt:**
- **Daily D1 backup to R2, inside the Worker** (`src/server/ops/backup.ts`):
  - Runs on the existing 5-minute schedule from 02:00 UTC. Each run reads at most 10 × 500 rows and writes each read as a
    gzip JSON part, so it stays inside the Free plan (about 10 ms CPU and 50 queries per run).
  - Writes a manifest last. Records progress, result, rows, size and errors in the new `backup_runs` table.
  - Retries a failed run twice (10 minutes apart).
  - Retention: 30 daily copies plus the first copy of each of the last 12 months. Older copies are deleted from R2, a
    little each run, and the row is marked `pruned`.
  - Includes the full-text search table and `d1_migrations`. `backup_runs` rows are not copied.
  - Refuses binary data and huge integers instead of silently losing them.
  - Variables: `D1_BACKUP`, `BACKUP_KEEP_DAILY`, `BACKUP_KEEP_MONTHLY`.
- **Restore tools.** `scripts/ops/r2-backup.mts` (`npm run ops:backup -- fetch | restore | sql`) downloads a day's backup.
  It converts it to the Stage 3A SQL format, restores it into a new isolated local D1, and verifies it with the existing
  Stage 3A checks (schema, triggers, foreign keys, every table's count and SHA-256, critical records, search index,
  migrations). It prints the counts per table.
- **Runbook.** `docs/ops/RESTORE.md` covers practice restores, staging, production (Time Travel in place within 7 days on
  the Free plan; otherwise a new database from an R2 backup and a binding switch, never overwriting), and a lost account.
- **Test restore.** `docs/ops/RESTORE-DRILL-2026-12-04.md`: 78 tables and 1,790 rows before and after, every check
  passed.
- **Alerting** (`src/server/ops/alerts.ts`). On every scheduled run, one email at most once an hour, when:
  - more than `ALERT_ERRORS_PER_HOUR` (20) errors are recorded in an hour;
  - a backup failed since the last alert;
  - part of the scheduled job failed since the last alert.

  The email goes to `ALERT_EMAIL`, or the first `ADMIN_EMAILS` address, and holds counts and part names only. Each alert is
  recorded in `ops_alerts`.
- **Cron failures.** Each part of the scheduled job (lms, recruitment, rates, backup, retention, morning, the job itself)
  now writes `cron:<part>` to `error_log` when it fails. Before, a failure only went to the console.
- **Admin.** Admin → Security → **Backups and alerts** (`app/app/ops-admin.tsx`) reads `GET /api/app/admin/ops`
  (Security area, rate limited, read only). There is no separate "Settings" tab; Security is where platform settings live.
- **CI.** It now runs on every push and every pull request (no `main` filter); the gate test was updated to match.
- **Owner checklist.** Section R, including the monthly `npm audit` reminder and a monthly practice restore.
- **Migration** `0020_operations.sql` (new, additive: `backup_runs`, `ops_alerts`). Updated alongside: the schema
  snapshot, rollback compatibility (safe), anonymisation rules, backup classes, API docs, and the migration lists in the
  existing tests. The placeholder "future" migration moved from 0020 to 0021.

**Tests.** `tests/prompt04-operations.test.ts` (new, 7 tests):
- the full backup through the real scheduled job, then the real restore script into a fresh local D1, with every count
  identical;
- no backup before 02:00, or without R2, or when switched off;
- retention keeps exactly 30 daily + 12 monthly copies and deletes the rest from R2;
- a failure (binary data) is recorded, alerted without data in the email, and retried successfully;
- alerts at 21 errors but not at 20, at most one an hour, to the first address, for cron failures, with variable overrides;
- a failing rate service does not stop the backup;
- API access by area.

**Files touched:**
- `migrations/0020_operations.sql`, `src/server/ops/backup.ts`, `src/server/ops/alerts.ts`, `src/server/lms/routes/ops.ts` (new)
- `src/server/cron.ts`, `src/worker.ts`, `src/server/env.ts`, `src/server/lms/index.ts`, `src/server/lms/permissions.ts`,
  `src/server/schema-version.ts`
- `app/app/ops-admin.tsx` (new), `app/app/admin.tsx`
- `scripts/ops/r2-backup.mts` (new), `scripts/db/rollback.mts`, `scripts/db/anonymise.mts`, `scripts/db/classification.mts`,
  `package.json` (`ops:backup`)
- `db/schema.expected.json`, `docs/lms/API.md`
- `.github/workflows/ci.yml`
- `docs/ops/RESTORE.md`, `docs/ops/RESTORE-DRILL-2026-12-04.md` (new), `docs/upgrade/OWNER-CHECKLIST.md` (section R),
  `docs/upgrade/HANDOVER.md`
- `tests/prompt04-operations.test.ts` (new), plus migration lists in 9 existing test files and the CI trigger check in
  `tests/stage3b-gates.test.ts`

Nothing deployed; no production database, secret or setting touched.


## Prompt 05: security hardening (4 Dec 2026)

**Already in place before this prompt (reported, not rebuilt):** per-page CSP generated from the real build with hashed inline scripts (`scripts/csp.mts`), shipped as `Content-Security-Policy-Report-Only` by default with `report-uri /api/csp-report`; the report endpoint storing directive, origin and path in `error_log` (route `csp`), rate limited; `default-src 'self'`, `script-src` limited to the site, Turnstile everywhere and Paystack on payment pages; the baseline enforced header in `public/_headers`; upload content checks by magic bytes (PDF, PNG, JPEG, GIF, WebP, OLE, Office zip, plain text) and executable refusal; the retention engine (allow-list, batches of 500, audited, owner settings).

**What changed**

- **F2, API CSP.** Every `/api/*` response now carries `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'` and `nosniff`, added once in `src/worker.ts` (`withApiSecurity`, `src/server/http.ts`). File downloads keep their own sandbox policy. How to check reports and switch pages to enforcing: OWNER-CHECKLIST S2.
- **F6, uploads.** Per-type size caps (`TYPE_MAX_MB` in `upload-rules.ts`): text 5 MB, images 10 MB, PDF, Office and zip 25 MB; the smaller of the type cap and the route limit applies (photos 3 MB, recruitment 10 MB). The body is read only up to that cap. Messages name the type and size ("Text files can be up to 5 MB. This one is 6.0 MB."). A content mismatch now says so and what to do ("… Its contents do not match the .png name. Save or export it again as a real .png file and try again."). Applied to coursework, profile photos, careers and recruitment uploads.
- **F7, retention.** Owner-approved periods on by default: messages 2 years (new category), AI conversations 1 year, notifications 1 year (all, not only read ones), contact records 2 years (new category), error log 90 days, audit log 3 years (the 0010 trigger still blocks deleting anything younger than 365 days). Messages and contact records removed from the "not automated" list. A setting saved earlier in Admin still overrides a default (OWNER-CHECKLIST S4). The Privacy Policy section 6 states the same periods; the privacy page now has its own date (`PRIVACY_UPDATED`, 4 December 2026), the other legal pages keep theirs.
- **F9, exchange rates.** `refreshRates` compares each new rate with the stored one; if any currency moves more than 15% (`MAX_RATE_MOVE`), the stored rates are kept, the new ones are not written, and an `error_log` entry (route `fx`) records the currency, the move and both values. With nothing stored, the first rates are accepted. Recovery after a real devaluation: OWNER-CHECKLIST S5.
- **F10, edge rate limiting.** OWNER-CHECKLIST S3: one Cloudflare rate-limiting rule (the Free plan allows one, path only, per IP, 10 s period, 10 s block) covering `/api/auth/*`, `/api/register` and `/api/children-enquiry`. The prompt named `/api/app/auth/*`; the real sign-in routes are `/api/auth/*`.

**Files touched**

- `src/server/http.ts` (API_CSP, BASE_HEADERS, withApiSecurity), `src/worker.ts` (API handler wrapped)
- `src/server/lms/upload-rules.ts` (TYPE_MAX_MB, capFor, typeLabel, tooLarge, maxBytes, clearer mismatch messages)
- `src/server/lms/routes/coursework.ts`, `careers.ts`, `recruitment.ts` (read up to the type cap; new messages)
- `src/server/lms/retention.ts` (defaults, new messages and contact_log categories), `src/server/cron.ts` (comment)
- `src/server/routes/geo.ts` (MAX_RATE_MOVE, rateJump, sanity check and logging)
- `lib/legal.ts` (privacy section 6, PRIVACY_UPDATED), `app/privacy/page.tsx` (its own date)
- Tests: new `tests/prompt05-security.test.ts` (10 behaviour tests); `tests/security.test.ts` and `tests/stage2c.test.ts` updated for the new retention defaults
- Docs: this section, OWNER-CHECKLIST section S

**Not changed:** brand colours, `app/globals.css`, logos, icon, prices, migrations (no database change), secrets, Cloudflare plan. Worker bundle 479 KiB (budget 512 KiB). CPU: the API header adds one header set per response; the FX check adds one KV read twice a day.


## Prompt 06: programme data (4 Dec 2026)

Decisions taken (the prompt's defaults): **editable catalogue: YES**; **editable website copy: FAQ and admissions steps only**.

**Already in place before this prompt (reported, not rebuilt):** D1 as the catalogue's source of truth (Expansion Stage B/C): drafts, publication by the owner (or a delegated Super Administrator) with the authenticator code, pause/retire, order, history, field-level audit with prices before and after; Admin > Programmes > Catalogue editor with a card preview (name, tuition, durations, level, audience, blurb, outcomes, curriculum); admission status per programme (Admin > Admissions, Stage C); server-side pricing from the database (`resolveProgramme`); the build exporting the published catalogue from `GET /api/catalogue` into `lib/catalogue.published.ts` (prebuild), with `lib/config.ts` kept only as the seed/fallback; `npm run sheet:fees` and a test keeping the Apps Script FEES block in step with the build.

**What changed**

- **Prices in the static HTML.** Programme pages render the naira tuition in the HTML (`QuotePrice`, `app/currency.tsx`): no more "…" placeholder. In the browser the server quote only ADDS the amount in the visitor's currency underneath (and refreshes the naira figure from the live database price). Programme cards (`ProgrammeCard`, `app/brand.tsx`, home page and /programmes/) now show the naira tuition next to the duration.
- **/programmes** (no slash) now redirects 301 to `/programmes/` (`public/_redirects`; it used to go to `/#programmes` on the home page). Checked locally with `wrangler dev`: `/programmes` → 301 `/programmes/`, `/programmes/` → 200, old short links unchanged.
- **Crossed-out price editable.** Migration `0021_catalogue_was_price.sql` (additive) adds `programme_drafts.was_kobo` and carries over existing drafts' crossed-out prices under the old rule. Editor field "Crossed-out price", shown in the detail and the preview; validated (must be higher than the tuition), audited as `catalogue.price_change` `ngn_was`; changing the tuition without restating it removes it; publishing copies it to the live row (NULL removes it).
- **Checkout uses D1 immediately.** `resolveProgramme` now reads the one published row fresh on every quote/registration/payment (no 60-second instance cache), so a published price change is charged from the next request.
- **Admissions assistant** quotes fees from the published database catalogue and answers from the saved FAQ (it used the build copy).
- **Editable FAQ and admissions steps.** Saved in `app_settings` (`site_content.faq`, `site_content.admission_steps`; no new table). `lib/site-copy.ts` holds the shared types, limits, checks (plain text only, length limits, no promises of jobs, placement, guarantees or income) and the seed steps; the FAQ seed is `SEED_FAQ_GROUPS` in `lib/config.ts`. Routes: `GET /api/site-content` (public, cached 60 s, rate limited per address; used by the build), `GET /api/app/admin/site-content` and `PUT /api/app/admin/site-content/:key` (catalogue area: Academic and Super Administrators and the owner write; reporting reads; admissions and others refused; rate limited; every change audited with the list of changed items and digests; the last 10 previous versions kept in `site_content.history.<key>`; `{reset: true}` restores the seed). New prebuild step `scripts/site-content-export.mts` writes `lib/site-content.published.ts`; the home page FAQ (and its FAQPage structured data) and the Admissions page steps use it, falling back to the seed. Admin > Website content has both editors with a preview.
- **Apps Script** (`docs/google-sheet-script.gs`): `fees()` reads the live published prices from `/api/catalogue` (cached 10 minutes) and falls back to the FEES block, so a price change no longer needs a script edit to take effect there.
- **Cloud Engineering ₦700,000:** not shown today (owner decision of 20 Nov 2026; cleared by migration 0011). Nothing changed; it can now be set from Admin > Programmes. Evidence note in OWNER-CHECKLIST T6.

**Files touched**

- New: `migrations/0021_catalogue_was_price.sql`, `lib/site-copy.ts`, `lib/site-content.published.ts`, `scripts/site-content-export.mts`, `src/server/site-content.ts`, `src/server/routes/site-content.ts`, `src/server/lms/routes/site-content.ts`, `app/app/site-content-admin.tsx`, `tests/prompt06-programme-data.test.ts` (8 tests)
- Changed: `app/currency.tsx` (QuotePrice), `app/brand.tsx` (card price), `app/admissions/page.tsx`, `app/app/admin.tsx` (Website content tab), `app/app/catalogue-admin.tsx` (crossed-out price, preview price), `lib/config.ts` (SEED_FAQ_GROUPS, FAQ_GROUPS/ADMISSION_STEPS from the export), `public/_redirects`, `src/worker.ts`, `src/server/catalogue.ts`, `src/server/lms/data/catalogue.ts`, `src/server/lms/routes/catalogue.ts`, `src/server/lms/routes/desk.ts`, `src/server/lms/permissions.ts`, `src/server/lms/index.ts`, `src/server/schema-version.ts`, `db/schema.expected.json`, `scripts/db/rollback.mts`, `scripts/db/anonymise.mts`, `package.json` (prebuild), `docs/google-sheet-script.gs`, `docs/lms/API.md`
- Tests updated for the new migration and the redirect: `site`, `db-preflight`, `db-gate`, `db-recovery`, `stage3c-staging`, `stageB-catalogue`, `stageD-pricing`, `stageD1-integrity`, `stageE4-payment-race`, `recruitment`

**Not changed:** brand colours, `app/globals.css`, logos, icon, prices, published programmes, the hero text (decision: FAQ and steps only). Worker bundle 486 KiB (budget 512 KiB). Each quote now does one small D1 read (well within the Free plan's 50 queries per request).


## Prompt 07: design consistency (4 Dec 2026)

**Already in place (reported, not redone):** the colour-token snapshot test (`tests/site.test.ts`, still passing; no colour value or `app/globals.css` changed); WCAG-checked orange-on-indigo highlights; the public site's 8 px cards and pill buttons (Phase "editorial" redesign); 14 px as the normal dashboard text size (`text-sm`, 484 uses).

**What changed** (every edit listed in `docs/upgrade/PROMPT07-DESIGN-CHANGES.md`)

- **Contrast:** 152 text colours raised to WCAG AA using the same tokens at higher opacity. Ink 20–55% became 70%, ink 60% became 65%, placeholders 65%, and white 50–60% on dark panels became 70%. Each one was worked out against the real tokens and the lightest tinted panels; the worst case is now 5.09:1. Disabled controls are unchanged (exempt). The unselected rating star is now an outline star; the progress-ring track uses a stroke colour.
- **Radii, one per element type:** buttons, badges and chips are pills (`rounded-full`); cards, dialogs, menus, media and inputs 8 px (`rounded-lg`); panels inside cards 6 px (`rounded-md`). 242 class changes; the 4, 12, 16, 24, 28 and 32 px radii and the chat-bubble tails are gone. The dashboards changed most (cards were 16 px, buttons 8 px).
- **Text size:** nothing under 12 px anywhere (7 dashboard labels at 10–11 px, 2 public labels at 11 px); 15 dashboard body texts raised from 12 to 14 px.
- **Ask Admissions button:** hidden on checkout; on phones it moves aside while a form control would be under it; the footer has room for it below the last line (`app/assistant.tsx`, `app/site-parts.tsx`).
- **Screenshots** before and after (390, 768, 1440 px; home, programme page, checkout, student, instructor and admin dashboard homes; plus the bottom of each page on a phone) were taken with the real Worker in Miniflare and Chrome, and sent separately as `sma-prompt07-screenshots.zip`. The rig is not part of the repository.

**Files touched (49):** `app/admissions/page.tsx`, `app/admissions/status-table.tsx`, `app/app/admin-home.tsx`, `app/app/admin.tsx`, `app/app/admissions-admin.tsx`, `app/app/assistant.tsx`, `app/app/calendar.tsx`, `app/app/capacity-admin.tsx`, `app/app/catalogue-admin.tsx`, `app/app/confirm/page.tsx`, `app/app/dash.tsx`, `app/app/desk-admin.tsx`, `app/app/entry.tsx`, `app/app/idle.tsx`, `app/app/institution-admin.tsx`, `app/app/instructor-profile.tsx`, `app/app/instructor-records.tsx`, `app/app/instructor.tsx`, `app/app/invite/page.tsx`, `app/app/mfa.tsx`, `app/app/monitoring-admin.tsx`, `app/app/ops-admin.tsx`, `app/app/owner.tsx`, `app/app/recruitment-admin.tsx`, `app/app/shared.tsx`, `app/app/shell.tsx`, `app/app/site-content-admin.tsx`, `app/app/student.tsx`, `app/app/ui.tsx`, `app/app/weekly.tsx`, `app/assistant.tsx`, `app/book-call.tsx`, `app/career/apply/apply-client.tsx`, `app/career/careers-client.tsx`, `app/career/page.tsx`, `app/checkout/flow.tsx`, `app/checkout/server-pay.tsx`, `app/children/enquiry-form.tsx`, `app/children/page.tsx`, `app/components.tsx`, `app/currency.tsx`, `app/faculty/faculty-list.tsx`, `app/faculty/page.tsx`, `app/hold.tsx`, `app/page.tsx`, `app/programmes/[slug]/page.tsx`, `app/programmes/catalogue.tsx`, `app/programmes/page.tsx`, `app/site-parts.tsx`. New: `tests/prompt07-design.test.ts` (4 tests on the built output), `docs/upgrade/PROMPT07-DESIGN-CHANGES.md`.

**Not changed:** `app/globals.css`, any colour value, logos, icon, wording, layout, prices, the API and the database. No new secret, no migration.


## Prompt 08: public content (4 Dec 2026)

No curriculum PDFs and no AI Automation photo were attached to the prompt. Decision taken: the default for the children's page (keep the form, worded as "Register your interest").

**Already in place (reported, not redone):**
- the build step `scripts/curricula.mts` that finds `public/curricula/<slug>.pdf`, takes "What you'll learn" from the PDF's bookmarks and warns about missing files;
- the programme page's "View curriculum" opening the PDF in a new tab with a Download link, or the outline viewer without one;
- the AI Automation card already using the Academy photo;
- the faculty page already showing a sentence (not a blank) while no profile is public;
- the old IELTS and Data Analytics addresses redirecting to the home page with a "no longer offered" notice (kept on purpose).

**What changed**

- **Curricula.**
  - The shared `CurriculumButton` (`app/components.tsx`) now follows the same rule everywhere: a link to `/curricula/<slug>.pdf` in a new tab when the build found the PDF, otherwise the outline viewer. Checkout's "View curriculum" now uses it; before, it always opened the viewer.
  - New `npm run curricula:check` lists all 9 programmes with ✓ or ✗ and the exact file name to upload. `--strict` exits with code 1 while any is missing.
  - The build warning text no longer says the button is disabled (it never was).
- **Faculty page.** While no instructor is public: a short "Faculty profiles are being verified" heading with one line of explanation (`app/faculty/faculty-list.tsx`). The programme-page wording is unchanged.
- **Children's page** (`FLAGS.CHILDREN_ENABLED` off):
  - a status line, "Places are not open yet. Register your interest below.";
  - the form heading becomes "Register your interest", with text promising no live programme and stating there is nothing to pay;
  - the button reads "Register interest", and the thank-you text changes to match;
  - the confirmation email becomes "We have registered your interest" (`src/server/routes/children.ts`).

  When the flag is turned on and children's programmes are set, the previous wording comes back automatically.
- **Public wording and links check.** All 25 public pages were checked after the build:
  - **Spelling:** a dictionary check found only British spellings, product names and terms. No misspelling, doubled word or missing space.
  - **Withdrawn and placeholder wording:** no IELTS, Data Analytics or "coming soon" text. "University" appears only in the certificate disclaimer ("not a university degree").
  - **Broken links:** none. Every internal link and asset resolves.
  - **No wording needed fixing.**
  - **External links not tested:** the five social profiles and WhatsApp could not be opened from this environment (OWNER-CHECKLIST V3).

**Files touched:** `app/components.tsx`, `app/checkout/flow.tsx`, `app/faculty/faculty-list.tsx`, `app/children/page.tsx`, `app/children/enquiry-form.tsx`, `src/server/routes/children.ts`, `scripts/curricula.mts`, `package.json` (`curricula:check`). New: `tests/prompt08-public-content.test.ts` (8 tests).

**Not changed:** colours, `app/globals.css`, logos, icon, layout, prices, database (no migration), secrets.

## Prompt 09: admissions and payments (4 Dec 2026)

Decisions used (the prompt's defaults): abandoned orders get a reminder at **day 7** and expire at **day 14**; overdue parts follow the ladder **due date → +3 days reminder → +7 days dashboard banner → +14 days learning content paused**, with an extension Finance can grant; **no review step** (admission stays equal to the first payment).

**Already in place (reported, not redone):**
- a Paystack charge with the wrong amount or currency already flagged its checkout attempt as "reconcile" (Stage E.4), but nothing recorded the money for a person to act on;
- duplicate charges were already detected by the 0018 database trigger;
- the payment link on the due date and the reminder 3 days before were already sent, but for Paystack orders only;
- the owner digest at 14 days late already existed, but nothing was paused;
- the browser-side legacy checkout payment was already removed in Stage D.1.1 (checkout shows "temporarily unavailable" when the server is not ready);
- review step: none, by decision.

**What changed**

1. **Payment exception queue** (new table `payment_exceptions`). The Paystack webhook (and "verify") now saves, once per provider reference, any money it cannot apply:
   - `short` (less than the part), `currency` (not naira), `unknown_reference` (no order matches, or the metadata names another part), `duplicate` (a part already paid is charged again: the money is still recorded), `expired_order` (money for an expired or cancelled order; it never re-admits anyone).
   - Each new one emails every active Finance and Super Administrator (fallback `ADMIN_EMAIL`) with an "Open exceptions" button. A Paystack retry creates no second exception and no second email.
   - **Admin > Payments > Exceptions** (Finance; read-only for Reporting): filter by status; **Match** to an order and part (authenticator code; credits the part only when the money covers it in naira, and then sends the usual admission or receipt emails; otherwise it links the record and the part stays unpaid), **Mark refunded** (authenticator code; optional refund reference), **Dismiss** (reason required). All audited (`payment_exception.matched/refunded/dismissed`); each can be resolved once.
2. **Abandoned orders.** A pending order with no payment, no open exception and no Paystack page opened in the last day gets one reminder at day 7 (pay link, or bank details for bank orders) and is cancelled as expired at day 14 (`orders.expired_at`; audit `order.expired`). An expired order's pay link goes to the "payment unavailable" notice; Admin > Orders shows "Expired" and hides the record-payment buttons.
3. **Overdue parts.**
   - The due-date notice now also goes to bank-transfer orders (with the bank details instead of a Paystack link).
   - New reminder 3 days after the due date (once).
   - Student dashboard banner from 7 days late, with a Pay button when Paystack is set up.
   - From 14 days late, students get `403 payment_hold` on courses, resources and resource files, and the Revision Assistant, until the part is paid. **Live-session join links are not paused** (attendance stays possible; tell me if you want those paused too).
   - Finance can **extend** one unpaid part's due date (after today, at most 60 days ahead, reason required; audited `instalment.extended`) from Admin > Payments > Orders. Every step then counts from the new date, and the pause lifts at once.
   - The morning tasks run in a new 06:00 UTC slot, at most 10 items per task, inside the Free plan limits.
4. **Reconciliation** (Admin > Payments > Reconciliation): expected vs received for a date range (default this month, at most a year) with totals (expected, of which paid, outstanding; received split Paystack/manual; exceptions awaiting review) and **Export CSV** (the server checks the authenticator code and audits the export; the browser builds the file, with cells safe against spreadsheet formulas: `lib/reconciliation-csv.ts`). **Bank statement**: a CSV from the bank (heading row with a date and a credit/amount column; DD/MM/YYYY understood) is read **in the browser and never uploaded**; it is matched against the unpaid parts from `GET /api/app/admin/payments/open-parts` (audited): order reference in the narration, exact amount, payer's name; up to 3 suggestions with high/medium/low confidence (`lib/bank-statement.ts`). Nothing is recorded; Finance confirms with the existing "Record bank transfer" (audited).
5. **Review step:** not added (decision).
6. **Admin > Admissions > Children's enquiries** (Admissions and Super Administrators; read-only for Reporting): list, filter (new / contacted / closed), search, change status, append-only notes. Audited (`children_enquiry.updated`). Finance cannot see it.
7. **Legacy Google Sheet checkout.** When the Paystack key is a live key, the Worker sends the Sheet only a log row (`action: "registration"`, `notify: false`), so the Sheet sends no email and takes no payment step. `docs/google-sheet-script.gs` has a new `LEGACY_CHECKOUT` switch: set it to `false` after Paystack is live to turn off the Sheet's own verify, charge, status-edit and sweep paths (the optional mirror stays). OWNER-CHECKLIST W4.

**Wording:** the terms (section 6A), the FAQ seed, checkout, the registration and payment emails now say "Learning content is paused if a payment is more than 2 weeks late, until it is paid." `TERMS_VERSION` is now `2026-12a` (W6: lawyer review).

**Database:** new additive migration `migrations/0022_payment_operations.sql`: table `payment_exceptions`; columns `orders.abandon_reminder_at, expired_at`; `instalments.overdue_reminder_at, extended_to, extension_reason, extended_by, extended_at`; `children_enquiries.status, notes_json, updated_at, updated_by`. No data is changed. Schema bookkeeping updated (expected schema, rollback compatibility, anonymise rules, classification, migration lists in tests).

**Files touched:** `migrations/0022_payment_operations.sql` (new), `src/server/payment-policy.ts` (new), `src/server/payment-tasks.ts` (new), `src/server/lms/data/payment-ops.ts` (new), `src/server/lms/routes/payment-ops.ts` (new), `src/server/lms/payment-standing.ts` (new), `app/app/payment-ops-admin.tsx` (new), `lib/bank-statement.ts` (new), `lib/reconciliation-csv.ts` (new), `src/server/repo.ts`, `src/server/routes/payments.ts`, `src/server/routes/register.ts`, `src/server/cron.ts`, `src/server/schema-version.ts`, `src/server/lms/index.ts`, `src/server/lms/permissions.ts`, `src/server/lms/routes/teaching.ts`, `src/server/lms/routes/coursework.ts`, `src/server/lms/routes/assistant.ts`, `src/server/lms/routes/admin.ts`, `src/server/lms/data/reports.ts`, `app/app/admin.tsx`, `app/app/student.tsx`, `app/checkout/server-pay.tsx`, `lib/terms.ts`, `lib/config.ts` (FAQ sentence), `docs/google-sheet-script.gs`, `docs/lms/API.md`, `db/schema.expected.json`, `scripts/db/rollback.mts`, `scripts/db/anonymise.mts`, `scripts/db/classification.mts`; tests updated for the new migration (db-gate, db-preflight, db-recovery, stage3b-gates, stage3c, stageB, stageD, stageD1, stageE4, recruitment, phase3, phase6). New: `tests/prompt09-payments.test.ts` (7 tests).

**Worker size:** the minified Worker is now **511.2 KiB**, just under the internal 512 KiB budget (Owner decision D-UI6; Cloudflare's own limit is 64 MiB uncompressed on every plan, see `docs/upgrade/LIMITS.md`). To stay under it, the bank statement matching and the CSV file are done in the browser, and an extra "log an unmatched bank credit as an exception" action was left out. Recruitment v2 Stage B will not fit without a new budget: see OWNER-CHECKLIST W8.

**Not changed:** colours, `app/globals.css`, logos, icon, prices, secrets (none new), order status values (expired = `cancelled` + `expired_at`, because the status check cannot change additively).



## Careers go-live (5 Dec 2026)

Brief: publish the 21 instructor vacancies (School 1 to School 6 list) with complete assessments, give the careers pages their own layout, and make the whole application journey work live. Built on the Prompt 09 code (the refunds work from Prompt 10 is **not** in this release). Owner steps: OWNER-CHECKLIST section X.

### Owner decision (recorded)

> I, Ebuka Pascal Solomon, the Owner, approve publishing all 21 instructor vacancies now with complete assessments. Each vacancy is part-time, remote, closes on 31 January 2027 and has 2 positions. Each assessment is approved by the Owner on 5 Dec 2026 as version 1. Any later change to a rubric or an assessment creates a new version that applies only to new applications.

The same decision is written to the audit log by migration 0024 (row `audit-owner-approval-vacancies-2026-12-05`) and to each assessment's approval note ("Approved by the Owner (Ebuka Pascal Solomon), 5 Dec 2026. Version 1."). The decision also switches recruitment emails to applicants on (`recruitment_policy.emailEnabled`), which were held by default.

### Why no vacancies showed (Task 1)

- The 21 vacancies were never created. The recruitment system (migration 0019) was built empty, and the seed planned in the Recruitment v2 Stage A report was never written. Production therefore has **no rows** in `vacancies`, so `/api/careers/vacancies` returns an empty list and `/career/` shows "no open vacancies".
- The public list shows only vacancies with status `published` inside their opening and closing dates. There is no feature flag hiding them.
- Separately, production runs a Worker built for 0021 against a database at 0022 (`/api/status`: `database_newer`). That does not hide vacancies, but this release brings them back in line (Worker and database both at 0024).
- Read-only check (changes nothing):
  `npx wrangler d1 execute skillmountainacademy-db --remote --command "SELECT status, COUNT(*) AS n, MIN(closes_at) AS first_close FROM vacancies GROUP BY status"`
  Expected before this release: no rows (an empty result). After: one row, `published | 21 | 2027-01-31T22:59:59.000Z`.

### What changed

1. **Vacancies and assessments (Task 2).**
   - Content lives in `scripts/recruitment/` (one file per school plus `vacancies-2026-12.mts` for the shared decisions). `npm run recruitment:seed` regenerates `migrations/0024_instructor_vacancies.sql`; `npm run recruitment:seed -- --check` confirms the file matches.
   - Each vacancy: published, part-time, remote, "Remote (online)", mid level, 2 positions, closes 31 Jan 2027 23:59:59 Lagos time (22:59:59 UTC), under its school (new column `school_slug`). Roles whose specialisation has no programme yet carry it in `planned_programme`, and applicants choose it on the Teaching step as `role:<vacancy>`. Roles that match an existing programme are linked to it.
   - Each assessment (24 questions, version 1, active): Part A, 4 written questions (200 words each, 10 points); Part B, 15 objective questions (4 options, one correct, 2 points each, **20-minute timer**); Part C, 3 standard essays (250 words) and 2 role-specific essays (300 words), 10 points each. Overall time limit 180 minutes; pass mark 60. Rubric: knowledge 30, applied practice 30, teaching 30, professionalism 10 (total 100). The correct option's position is shuffled (deterministically), and distractors were rewritten so the longest option is not a giveaway. All 315 objective answers were checked.
   - Only single-answer objective questions: the system has no multi-select question type.
   - The migration is **idempotent**: inserts skip existing rows, a hand-made draft or paused vacancy with the same address is published (never a closed one), an assessment is added only when the vacancy has none active, and the email switch is set only if it is not already on.
   - Admin: the existing screen can pause, publish, close, reopen and edit these vacancies, and "new version" copies the assessment (with the timer and word limits) as a draft. Editing keeps the school and specialisation.
2. **Standalone careers layout (Task 3).** `app/career/career-chrome.tsx`: header with the logo (same image, alt "Skill Mountain Academy", same size, not a link) and "Track my application"; footer with "© 2026 Skill Mountain Academy", the recruitment privacy notice (new page `/career/privacy/`, noindex) and the recruitment email. `/career/` and `/career/apply/` use it instead of the main header and footer, so the main navigation, Apply button, mobile menu and Ask Admissions assistant are gone there. The main site is unchanged (no change to `app/header.tsx`, the footer, `app/globals.css`, logos or colours). The pages stay noindex and out of the sitemap; filters and the expression of interest stay.
3. **Live journey (Task 4).**
   - Already present and checked end to end: email link sign-in (Turnstile, rate limits), save and resume, private R2 uploads (type, size and content checks; executables refused), submit with consent, reference number, tracking page, server deadline, autosave, automatic marking of objective questions, background AI scoring, per-vacancy ranking, documents downloadable only by authorised recruitment staff (audited).
   - New: the timed objective section (`POST /api/careers/me/applications/:id/assessment/objective/start`; its questions are sent only after the timer starts, and answers are refused after the deadline plus 30 seconds); word limits (answers trimmed to the limit on save, with a live word counter); sections A, B and C on the assessment screen; school names as departments in the filters; rate limits on the public vacancy and programme lists; emails to the recruitment inbox (`admission@skillmountainacademy.com`, or `RECRUITMENT_EMAIL` if set) on every new application and every submitted assessment.
   - AI failure: an answer the AI cannot score is flagged "AI unavailable" for a person, and the attempt shows as **needs review**. No score is invented.

### Workers AI usage

- Per application: 9 AI calls (4 written answers + 5 essays; objective questions are marked in code) + 1 summary call = **10 calls**.
- Estimate with Cloudflare's published rates for the Llama 3.1 8B fast model (4,119 neurons per million input tokens, 34,868 per million output tokens): about 8 neurons per answer (up to 18 with a long reply) and about 13 for the summary, so **about 85 neurons per application (up to about 180)**.
- The free allowance is 10,000 neurons a day (shared with the Revision Assistant). The recruitment cap (`aiDailyCap`, default **150 calls a day**) is reached first: **about 15 applications are scored a day**, using about 1,300 to 2,700 neurons. Applications over the cap wait and are scored the next day; nothing is bought. On the Free plan Cloudflare refuses calls over the allowance rather than charging. Do not raise the cap above about 500 (50 applications) without checking the assistant's use.
- The model name `@cf/meta/llama-3.1-8b-instruct-fast` is the one already used by the site; Cloudflare's pricing page now lists `@cf/meta/llama-3.1-8b-instruct-fp8-fast`. If scoring always comes back "AI unavailable", check the model in the Cloudflare dashboard (Workers AI > Models) and tell me.

### Database

- `migrations/0023_recruitment_live.sql` (additive): `vacancies.school_slug, planned_programme, seed_key` (unique where set), `assessments.objective_time_limit_min, approval_note`, `assessment_items.section, word_limit`, `assessment_attempts.objective_started_at, objective_deadline_at`.
- `migrations/0024_instructor_vacancies.sql` (data, generated): the 21 vacancies, links, assessments, 504 questions, the audit row and the email switch. Reviewed in `db/migration-reviews.json` (Owner approval required and given; the sha256 must be regenerated if the file changes).
- `src/server/schema-version.ts`: expected migration `0024_instructor_vacancies.sql`. Expected schema, rollback compatibility and anonymise rules updated.

### Files touched

New: `migrations/0023_recruitment_live.sql`, `migrations/0024_instructor_vacancies.sql`, `scripts/recruitment/` (`vacancy-types.mts`, `school1-ai.mts` to `school6-business.mts`, `vacancies-2026-12.mts`, `build-seed.mts`), `app/career/career-chrome.tsx`, `app/career/privacy/page.tsx` (its text is in `lib/legal.ts`, `RECRUITMENT_PRIVACY`, with the other legal notices), `tests/career-golive.test.ts` (10 tests).
Changed: `app/career/page.tsx`, `app/career/apply/page.tsx`, `app/career/apply/apply-client.tsx`, `app/app/recruitment-admin.tsx`, `app/app/recruitment-templates.ts`, `src/server/lms/routes/careers.ts`, `src/server/lms/routes/recruitment.ts`, `src/server/lms/data/recruitment.ts`, `src/server/env.ts`, `src/server/schema-version.ts`, `db/schema.expected.json`, `db/migration-reviews.json`, `scripts/db/rollback.mts`, `scripts/db/anonymise.mts`, `package.json` (one script: `recruitment:seed`), `docs/lms/API.md`, `docs/upgrade/LIMITS.md`, this file, OWNER-CHECKLIST; `lib/legal.ts`; tests updated for the two new migrations (db-gate, db-preflight, db-recovery, db-anonymise, stage3b-gates, stage3c (also allows the two rows 0024 adds), stageB, stageD, stageD1, stageE4, recruitment) and `tests/phase9.test.ts` (Worker budget).
Fixed along the way: "Duplicate" on a vacancy failed once vacancies carried a school (it copied a display-only field); it now copies the school, the timer and the word limits, and never the seed key.
Restored: `.dev.vars.example` and `.env.example` (left out of earlier ZIPs by mistake).

**Worker size:** 515.7 KiB minified; the internal budget is raised to **640 KiB** (your decision). Cloudflare's own limit is 64 MiB.

### Still for you

- Lawyer review of the recruitment privacy notice (`/career/privacy/`).
- Deleting or anonymising applicant records after 12 months is a manual Owner procedure (Admin > Recruitment), not automatic.
- You said you changed files in the deployed version. This build starts from the Prompt 09 code, not from your ZIP: re-apply any of your own edits you still want, then run the tests.
- Refunds (Prompt 10): later release, migration renumbered to 0025.


## Prompt 11: teaching sessions (5 Dec 2026)

Built on the careers go-live code (it includes migrations 0023 and 0024). Owner steps: OWNER-CHECKLIST section Y.

### Decision: Google Meet

The default was taken: **keep pasted links** (no Google Calendar API, no service account, no new secret). If you later want Meet rooms created automatically, that needs a Google Workspace account, a service account with domain-wide delegation for the Calendar API, and its key stored as a Wrangler secret; tell me and I will build it as a separate change.

### What was already there (not rebuilt)

- Meet links are validated (`https://meet.google.com/abc-defg-hij` only); an instructor can paste a link per class (student emailed; replacing re-notifies).
- An instructor's own Meet room (Profile > Google Meet settings) could be applied to existing classes.
- The 24-hour "Add the Meet link" warning email to the instructor (5-minute cron), and reminders that say "pending" rather than inventing a link.
- Admin: move one class (student emailed), set or change the weekly time (student and instructor emailed), change instructor (student emailed). Instructor: cancel a class (student emailed).
- A one-line attendance note per class (`class_sessions.notes`), visible to staff only.

### What changed

1. **Meet (keep links).** The instructor's own room now **fills every class automatically**: classes created from the timetable (daily run and when a weekly time is set), extra classes, moved classes, and classes handed over by a change of instructor (they take the new instructor's room, or none). "Save link" in Google Meet settings now also fills scheduled classes without a link; "Apply to all scheduled classes" is unchanged; a cleared field removes the room (classes keep their links). The 24-hour warning now only fires for classes that really have no link.
2. **Session notes.** New table `session_notes`, one row per class:
   - Instructor, on the Class Sessions teaching screen: "Session notes" (private notes, a summary for the student, "Share the summary with the student") once the class has started; and "Notes on earlier classes" for that student (including notes by a previous instructor, for continuity).
   - Student, under Calendar: "Class summaries from your instructor": read-only, only summaries that are shared. Private notes never reach the student. The student is emailed the first time a summary is shared.
   - API: `GET|PUT /api/app/instructor/sessions/:id/notes`, `GET /api/app/instructor/notes`, `GET /api/app/instructor/students/:id/notes`, `GET /api/app/student/session-summaries`. Own classes only; rate limited (120 saves an hour); audited (`session.notes`).
3. **Instructor email.** Messages tab > "Email your students": one student, or all current students (active or paused enrolments). Sent from the platform address through Resend's batch endpoint (one request for up to 100 emails, so it stays inside the Free plan), one email per student (nobody sees other addresses); replies go to the Academy and the email asks the student to reply in Messages. Every email is written to the student's contact history (visible in Admin > Students > Monitoring) with sent/failed, an in-app copy, and the audit log (`instructor.email`). Limits: 5 sends an hour and 20 a day per instructor. API: `GET|POST /api/app/instructor/email`.
4. **Timetable changes; every change emails the student.**
   - New: an extra class added by an admin now emails the student and instructor (it did not before).
   - New: admin **Cancel** of one class with a reason (`POST /api/app/admin/sessions/:id/cancel`); student and instructor emailed.
   - New: **Academy holidays** (Admin > Attendance > Academy holidays; `GET|POST /api/app/admin/holidays`, `DELETE /api/app/admin/holidays/:date`). Adding a date cancels that day's classes (Lagos date), emails each affected student and instructor once (one email per person listing their classes), and the daily run never creates a class on it. Removing a future holiday restores those classes and tells the people. The weekly timetables are never changed.
   - Fixed: an enrolment set to paused, completed or withdrawn kept its next two weeks of classes, and their reminders still went out. Now those future classes are cancelled (student and instructor emailed); when it is active again the same classes come back (plus the next 14 days) and both are emailed. Classes cancelled by a person stay cancelled.
   - Admin > Allocation > Manage now lists an enrolment's upcoming classes with **Move** and **Cancel**, and **Add extra class** (the API existed; there was no screen).
   - Moved classes keep their Meet link.
   - Bulk notices (holidays, enrolment changes) use one batch request to Resend and one database statement for the in-app notices, whatever the number of people.

### Database

`migrations/0025_teaching_sessions.sql` (additive): tables `session_notes` (deleted with its class, which only happens to future classes when a weekly time changes; notes need the class to have started) and `academy_holidays`; columns `class_sessions.auto_cancel` ("holiday" or "enrolment") and `class_sessions.holiday_date`. No data changes, so no owner review entry is needed. Expected schema, backup classification (academic), anonymise rules and rollback compatibility updated.

### Files touched

New: `migrations/0025_teaching_sessions.sql`, `src/server/lms/routes/sessions-p11.ts`, `app/app/teaching-sessions.tsx`, `tests/teaching-sessions.test.ts` (7 tests).
Changed: `src/server/lms/routes/teaching.ts` (generation skips holidays, Meet room on new/extra/moved classes, admin cancel, enrolment status), `src/server/lms/data/teaching.ts`, `src/server/lms/notify.ts` (`notifyMany`), `src/server/email.ts` (`deliverBatch`), `src/server/lms/permissions.ts` (new admin routes: academic area), `src/server/lms/index.ts`, `lib/notify-rules.ts` (extra/restored classes are urgent), `app/app/admin.tsx`, `app/app/instructor.tsx`, `app/app/instructor-records.tsx`, `app/app/student.tsx`, `src/server/schema-version.ts`, `db/schema.expected.json`, `scripts/db/rollback.mts`, `scripts/db/classification.mts`, `scripts/db/anonymise.mts`, `docs/lms/API.md`; tests updated for the new migration (db-gate, db-preflight, db-recovery, stage3b-gates, stage3c, stageB, stageD, stageD1, stageE4, recruitment, career-golive).

### Recruitment schema repair (found while checking the Owner's 0023_zz note)

**What happened.** Production applied the first `0019_recruitment.sql` on 3 Dec 2026 (the version in the Owner's `sma-site-recruitment-BG.zip`). On 4 Dec the file was revised in place (the second recruitment brief), on the belief that it had not reached production. D1 records migrations by name and never re-runs one, so production kept the first version. Every later release assumed the revised one. On 5 Dec the Owner added `0023_zz_vacancy_columns.sql` by hand because 0024 writes `vacancies.category`.

**What was lost** (all from the 0019 revision; nothing else differs: migrations 0001 to 0018 are byte-identical to the Owner's copy):
- vacancies: `category`, `duplicated_from` (restored by the Owner's 0023_zz), status `archived`;
- applications: `years_experience`, `certifications`, `employment_history`, `competencies`, `source`, `extra_minutes`, statuses `offer_prepared`, `offer_declined`, `info_requested`;
- application_programmes: `methodology`, `outcomes`, `preferred_arrangement`; application_documents: `interview_id`;
- assessment_attempts: `score_tries`; review_requests: `kind` (review or appeal); interviews: `questions_json`;
- recruitment_outbox: status `held`;
- table `recruitment_rankings` (append-only ranking history) with its index and two triggers.

**Effect on the live site.** Creating an application writes `years_experience` and `extra_minutes`, so starting an application on /career/ fails; archive, duplicate, the new stages, extra time, interview questions and documents, appeals, AI retries, held emails and ranking history fail too.

**The fix.**
- `migrations/0019_recruitment.sql` is restored to exactly the version production applied, so the repo replays production's history. This is the one exception to "never edit an old migration": it undoes an earlier in-place edit.
- `migrations/0023_zz_vacancy_columns.sql`: the Owner's two columns, under the name production recorded. Its wording does not matter after 0026 (vacancies is rebuilt). The migration-file check allows exactly this shared number (`HISTORIC_SHARED_NUMBERS` in `scripts/db/preflight.mts`).
- `migrations/0026_recruitment_schema_repair.sql` adds everything else. Three tables are rebuilt to widen their status lists: copy to a holding table, drop, recreate under the same name, copy back with the same ids, drop the holding table. Foreign keys stay on, with `PRAGMA defer_foreign_keys` (as Cloudflare documents for D1); the file commits only if every reference resolves. No table is renamed (a rename would rewrite other tables' references), and no value is changed.
- Checked:
  - The schema produced by the repaired chain equals, object by object (columns, constraints, foreign keys, indexes and triggers), the schema of the revised 0019 chain.
  - `tests/recruitment-schema-repair.test.ts` builds a production-shaped database with records in every recruitment table and applies 0026, through the test D1 and through `wrangler d1 migrations apply`. Every row and value is kept, `PRAGMA foreign_key_check` is empty, the new statuses and columns work, the old constraints and append-only triggers still hold, and the result equals `db/schema.expected.json`.
- Owner review entry in `db/migration-reviews.json` (destructive statements acknowledged; **ownerApproved false until the Owner approves**, OWNER-CHECKLIST Y1 step 3).
- A database that ran the revised 0019 (local or staging) must be recreated rather than migrated.

Files for the repair: `migrations/0019_recruitment.sql` (restored), `migrations/0023_zz_vacancy_columns.sql`, `migrations/0026_recruitment_schema_repair.sql`, `scripts/db/preflight.mts`, `scripts/db/rollback.mts`, `db/migration-reviews.json`, `db/schema.expected.json`, `src/server/schema-version.ts` (expects 0026), `tests/recruitment-schema-repair.test.ts` (2 tests); migration lists updated in db-gate, db-preflight, db-recovery, stage3b-gates, stage3c, stageB, stageD, stageD1, stageE4, recruitment and career-golive tests.

### Not done / for later

- Google Calendar integration (see the decision above).
- An admin view of session notes was not asked for and is not built; admins see the attendance note as before.


## Prompt 12: assessment model (5 Dec 2026)

Built on the Prompt 11 release (migrations 0025 and 0026 included). Owner steps: OWNER-CHECKLIST section Z.

### Already in place before this prompt (kept, not rebuilt)

- Per-student assignments (text or file, graded with feedback) and per-student quizzes and assessments (multiple choice marked automatically; written answers marked by the instructor as one score with feedback).
- Time limits on quizzes, enforced by the server (2 minutes' grace; a late submission counts no answers).
- One attempt per quiz (one attempt row per paper).
- Grades and progress views, engagement alerts, and the calendar of deadlines.

### What was missing, and what was added

1. **Cohort-wide work.**
   - An instructor (for their own active students on a programme) or an academic administrator (for every active student on it, whichever instructor) creates the work **once**. Each student is issued their own paper or assignment and gets an email.
   - It can go to the whole programme or to chosen students.
   - Students who join later can be issued open work from the list, once each; issuing is idempotent.
   - Papers are ordinary quiz and assignment rows linked to the set, so the existing student, marking and progress screens keep working.
2. **Types and weights.**
   - Weekly test, assignment, monthly exam, final exam. A set can be answered online (questions) or handed in (text or file).
   - **Owner decision, default kept: weekly tests 20%, assignments 30%, monthly exams 20%, final exam 30%.** An academic administrator can change them (whole numbers, total 100, audited) under Admin > Assessments.
   - **The course grade so far:**
     - Each type's average counts for its weight, worked out from the types that have marked work.
     - Of an original and its resits, the latest marked one counts.
     - Work set before this release counts as assignments (assignments) or weekly tests (quizzes and assessments).
3. **Question bank per programme.**
   - Question types:
     - multiple choice (2 to 6 options);
     - true/false;
     - short answer: with accepted answers it is marked automatically, ignoring case, spacing and a trailing full stop; without them it is marked by hand.
   - Each question has tags, a difficulty (easy, medium, hard) and points. You can filter by tag and difficulty.
   - Instructors who teach the programme and academic administrators can use it. An instructor edits only their own questions; an administrator edits any.
   - Archiving removes a question from new papers.
   - Issued papers keep a copy of the questions as they were, so later edits never change them.
   - **Random papers:**
     - A set can add "N questions (tag, difficulty), P points each".
     - Each student gets a different random selection, with no question twice and every paper worth the same total.
     - The most restrictive selections are filled first, and an unlucky draw is retried.
     - A set the bank cannot fill is refused before anything is issued.
4. **Exam calendar and timing.**
   - Opening and closing times are in Lagos time. Until a paper opens it shows as "scheduled" with its time, and it cannot be started.
   - A set paper shows **no questions until the student starts it**.
   - Time limits are required for exams. The deadline is the time limit or the closing time, whichever comes first (server-enforced, with the existing 2-minute grace).
   - The student's screen shows a countdown and submits what is answered when time runs out.
   - **One attempt.** An administrator with the academic area can allow a **resit**:
     - a reason is required;
     - it is written to the audit log;
     - the student gets a new paper (a fresh random selection) with its own closing time, and the original attempt and mark are kept;
     - it is refused while the student's latest paper is still open.
5. **Marking.**
   - Objective answers are marked on submission; a fully objective paper is marked at once.
   - Written answers are marked per question, each with optional feedback, plus overall feedback (`POST /api/app/quizzes/:id/mark`). Automatic marks can be corrected the same way.
   - The instructor's "Awaiting grading" list now uses this form for every quiz and assessment.
   - Students see each question's mark, feedback and the correct answer after marking.
6. **Dashboards.**
   - **Student Home:** an "Exam calendar" card.
   - **Student Assessments:** the full exam and test calendar (upcoming, and past with results) and "Course grade so far" (the weights and each type's average).
   - **Instructor Overview:** an "Exams and tests" card per group (submitted, to mark, average).
   - **Instructor Assessments:** "Set work for a whole group", the list of group work (per-student status, issue to late joiners), the question bank, then the existing per-student forms.
   - **Admin Assessments:** weights, group work for any programme (with resits), the question bank, then the existing coursework table.

### API (all new routes declare roles, check ownership, validate input, rate limit and audit changes)

`GET|POST /api/app/question-bank`, `PATCH /api/app/question-bank/:id`, `POST /api/app/question-bank/:id/archive`, `GET|POST /api/app/assessment-sets`, `GET /api/app/assessment-sets/:id`, `POST /api/app/assessment-sets/:id/issue`, `POST /api/app/quizzes/:id/mark`, `POST /api/app/admin/quizzes/:id/resit`, `GET|PUT /api/app/admin/settings/assessment-weights`, `GET /api/app/assessment-weights`, `GET /api/app/student/exams`, `GET /api/app/instructor/exams`, `GET /api/app/students/:id/assessment-summary`. Administrator access is the **academic** area (records for the grade summary); Finance and other groups are refused.

Free plan: issuing writes students in D1 batches of 50 and emails go to Resend in batches of 100 (notifyMany), so a large group stays within the per-request limits. The group list reads every set's papers in one query.

### Database

`migrations/0027_assessment_model.sql` (additive):
- New tables `assessment_sets` and `question_bank`.
- New columns:
  - `quizzes`: `set_id`, `category`, `opens_at`, `resit_of`;
  - `assignments`: `set_id`, `category`, `opens_at`;
  - `quiz_attempts`: `marks_json`.
- Unique indexes so a set is issued once per student; resits are separate rows.
- Expected migration, schema snapshot, backup classification, anonymisation rules and rollback compatibility are updated.

### Files

New: `migrations/0027_assessment_model.sql`, `src/server/lms/assessments.ts` (rules: types, random draw, marking, weights, grade), `src/server/lms/data/assessments.ts`, `src/server/lms/routes/assessments.ts`, `app/app/assessments-ui.tsx`, `tests/assessment-model.test.ts` (8 tests).
Changed: `src/server/lms/routes/coursework.ts` (opening times, sealed papers, deadlines, marking of new question types), `src/server/lms/data/coursework.ts`, `src/server/lms/permissions.ts`, `src/server/lms/index.ts`, `src/server/schema-version.ts`, `app/app/student.tsx`, `app/app/instructor.tsx`, `app/app/admin.tsx`, `db/schema.expected.json`, `scripts/db/classification.mts`, `scripts/db/anonymise.mts`, `scripts/db/rollback.mts`, `docs/lms/API.md`; migration lists in the database tests.

### Not done / for later

- No exam proctoring (camera, browser lock): the server enforces time and attempts only.
- Answers are not saved while a paper is in progress. If the browser closes, the student can reopen the paper while time remains, but must enter the answers again; the timer keeps running on the server.
- Cancelling or editing a set after it is issued is not built (create a corrected one; tell me if you need a withdraw action).
- Bulk import of questions (CSV) is not built.


## Prompt 13: grades and records (5 Dec 2026)

Built on the Prompt 12 release (0027), which includes Prompt 11 (0025, 0026). Owner steps: OWNER-CHECKLIST section AA.

### Already in place (kept)

- **The weighted total** from Prompt 12 (`/api/app/students/:id/assessment-summary`, unchanged).
- **Progress summaries:** lessons, assignments, quizzes and attendance (`/api/app/students/:id/progress`).
- **Graded work:** the list of graded work (`/api/app/students/:id/grades`).
- **The "completed" status:**
  - An administrator could set it on an enrolment with no checks.
  - It already sent the congratulations email and cancelled future classes.

### Decisions (defaults kept)

- **Grading scale:** A 70-100, B 60-69, C 50-59, D 45-49, F below 45. Pass mark 50.
- **Completion rules:** final grade 50 or more, attendance 75% or more, internship marked complete (only when the programme has an internship), fees fully paid.
- **Who can change them:** an administrator with the academic area, under Admin > Academic records > Grading scale and completion rules. Changes are audited.
- **The final grade:**
  - It is the Prompt 12 weighted total, except that work which closed without being submitted counts as **0%**. Without this, skipping an exam would raise a grade.
  - It is marked **provisional** while any work is open or awaiting marking.
  - Of an original paper and its resits, the most recent marked one counts.
  - The Prompt 12 "grade so far", which counts only marked work, is unchanged.

### What was added

1. **Student**
   - *My Programme* now has **My academic record** for each programme:
     - the final grade, letter and pass;
     - progress to completion (lessons, modules complete, attendance, and each completion rule with its state);
     - the grade by type;
     - every assessment result.
   - **Download transcript (PDF)** gives: student, registration number, programme, start date and status, final grade (with the scale), the type table, attendance %, modules (lessons completed), assessment results, internship, page numbers and a no-guarantee line.
   - *Assessments* shows the final grade and the transcript link. This replaces the Prompt 12 "Course grade so far" card.
2. **Instructor**
   - A new **Grade Book** tab: own students per programme, with each type's average, the final grade and letter, and attendance.
   - **Record** opens one student's full record.
   - **Export CSV** downloads the grade book. Cells that a spreadsheet would run as a formula are written as text.
3. **Admin (Academic records)**
   - The grade book for any programme, with each student's record.
   - **Correct mark** on any submitted result:
     - administrators with the academic area only; a reason is required;
     - the student is emailed;
     - each correction is written to the append-only `grade_corrections` log (old score, new score, reason, who, when) and to the audit log;
     - corrected marks show an asterisk on the record and the transcript.
   - **Mark internship complete**, or clear it with a reason; audited.
   - **Completion:**
     - Marking an enrolment "completed" (here, or from the enrolments list) now checks the rules and refuses while any is unmet, saying which.
     - To complete with an exception, the administrator must give a reason of at least 10 characters. It is recorded with the waived rules in the enrolment's completion record and in the audit log (`enrolment.complete_with_exception`).
     - A normal completion is recorded too (`enrolment.complete`), with the grade and checks at that moment.
   - **Fees:** "fully paid" means the enrolment's order, or the student's orders for that programme, are all paid with no unpaid parts. With no payment record linked, the rule is not met; complete with an exception if fees were waived.

### Technical

- **The PDF writer** (`src/server/pdf.ts`) is small and has no dependency, so the Worker stays inside the Free plan size limit.
  - It uses the standard Helvetica fonts on A4 pages, with tables that run onto new pages.
  - It keeps Windows-1252 characters; anything else becomes "?". For example, "₦" is printed as "?", so the transcript avoids it.
  - The tests read the PDF back with pdf.js.
- **Query budget:** the grade book and records read every student's work and attendance in one query each (D1's 50-queries-per-request Free plan limit).
- **New routes** (roles declared, ownership checked, input validated, rate limited, audited):
  - `GET|PUT /api/app/admin/settings/grading` and `GET /api/app/grading-scale`;
  - `GET /api/app/students/:id/record` and `GET /api/app/students/:id/transcript?enrolment=`;
  - `GET /api/app/gradebook` and `GET /api/app/gradebook.csv`;
  - `POST /api/app/admin/grades/correct`;
  - `GET /api/app/admin/enrolments/:id/completion` and `POST /api/app/admin/enrolments/:id/internship`.
  - Students see only their own record, instructors only their own students, and administrators by area: records to read, academic to change.

### Database

`migrations/0028_grades_records.sql` (additive):
- `grade_corrections`, append-only through two triggers;
- on `enrolments`: `internship_completed_at`, `internship_completed_by`, `internship_note`, `completion_json`.

### Files

New: `migrations/0028_grades_records.sql`, `src/server/pdf.ts`, `src/server/lms/data/records.ts`, `src/server/lms/routes/grades.ts`, `app/app/records-ui.tsx`, `tests/grades-records.test.ts` (7 tests).
Changed:
- `src/server/lms/assessments.ts`: scale, final grade and completion rules;
- `src/server/lms/routes/teaching.ts`: completion check on "completed";
- `src/server/lms/permissions.ts`, `src/server/lms/index.ts`, `src/server/schema-version.ts`;
- `app/app/student.tsx`, `app/app/instructor.tsx` (Grade Book tab), `app/app/admin.tsx`;
- `db/schema.expected.json`;
- `scripts/db/classification.mts`, `scripts/db/anonymise.mts`, `scripts/db/rollback.mts`;
- `docs/lms/API.md`;
- the migration lists in the database tests.

### Not done / for later

- **Transcript:** there is no seal or signature. It is a record download, not a certified document; it says so in plain words.
- **Bulk completion:** each enrolment is completed one at a time.
- **Re-marking by the instructor:** an instructor can still re-mark through the normal marking forms, which are audited but not in the corrections log. Corrections after marking are an administrator action.
