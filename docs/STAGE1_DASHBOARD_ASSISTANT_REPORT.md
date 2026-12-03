# Stage 1: Dashboard Experience and Student Revision Assistant

Date: 3 December 2026
Scope: local implementation only.

Production was not touched:
- nothing was deployed;
- production D1 was not touched, and no production migration was run;
- no email was sent, and no payment was started;
- the Owner account or email was not changed;
- no secret, DNS record or environment variable was changed.

## Summary

- **Dashboards.** All role dashboards now use the ivory background, white panels, light-grey surfaces and indigo, with orange as a visible secondary accent.
- **Live clock.** A live WAT clock (hh:mm:ss AM/PM, plus the date) replaces the faint date.
- **Student access.** The student dashboard works end to end locally. The likely reasons the Owner could not reach it are set out in section B.
- **Revision Assistant.** It now has its own page in the student dashboard and is connected to the existing Workers AI backend. Six revision modes and an optional lesson focus were added, with stronger safeguards.
- **No new dependencies or migrations.**
- **Tests:** 480 run, 478 pass, 2 fail. Both failures are pre-existing and are not caused by this stage (section E).

## A. Visual improvements and the live clock

These are shared components, so the changes apply to every role:
- the Owner (who is also the Super Administrator);
- the other administrator groups;
- the instructor;
- the student.

Navigation, permissions and data loading are unchanged.

| Element | Change |
|---|---|
| Background and surfaces | Ivory `bg-paper` (#FFFDF0) under white panels with a soft shadow. Light grey `bg-ink/[0.03]` (= #F8F8F9) inside panels. Only the project's existing colour tokens are used; no hex values in `app/app` (an existing test enforces this). |
| Sidebar | A thin orange top rule. The active section keeps the indigo pill and gains an orange side indicator and an orange icon. Hovering a section tints it orange. The role badge has an orange dot. "Need help?" has an orange-outlined card. |
| Section headings | Every `Card` and `Panel` title has a short orange marker bar. Page titles have an orange underline accent. |
| Welcome section | An orange edge bar, and the eyebrow line has an orange dot. |
| Statistic cards | Orange-tinted icon tiles; the "orange" tone is now solid orange. On hover, cards lift slightly and gain an orange border. |
| Progress | Progress bars and rings are orange. Calendar days with events and unread activity icons are orange. |
| Buttons | Indigo stays the primary colour. A new `accent` kind (orange, dark text for contrast) is used sparingly, for one important action per screen: the student's "Continue learning" and "Ask the assistant". |
| **Date and live clock** | `LiveClock` in `dash.tsx` shows hh:mm:ss, AM/PM and the date, labelled "WAT · Lagos", in `Africa/Lagos` time. Higher contrast: ink text on a white pill, with an orange dot. Where it appears: in the header on tablets and laptops (time on tablets, time and date from medium widths up), and on phones in a slim row under the header. |
| Clock behaviour | It updates once a second, aligned to the start of each second, with no network request. Only this small element re-renders. It cleans up its timer. The time is not announced to screen readers every second; its label carries the full time when focused. |

Desktop, tablet and phone layouts were checked with a headless browser for all five dashboards (section D). Every page had **0 px horizontal overflow**. The clock was confirmed to advance on every screen.

## B. Student dashboard access: diagnosis

From the code and local tests, the student dashboard, its sign-in and all twelve of its data requests work locally. I tested two cases: an enrolled student, and a newly created student with no enrolment, who correctly gets empty states. Tests S1.1–S1.3 cover this.

I cannot test production from here, because I have no production credentials. On the evidence, the Owner's difficulty comes from how access is designed, not from a broken page. In order of likelihood:

1. **The Owner's account is an administrator account.**
   - `/app` shows the dashboard for the signed-in person's role, decided by the server.
   - All student endpoints refuse administrator and instructor sessions (403). This is tested.
   - There is no "view as student" mode, and I did not add one, because it would weaken role separation.
2. **Entrances are separate.**
   - Requesting a link for the Owner's (staff) address at the student entrance `/app/student/login/` sends **no sign-in link**. Instead it sends a "Please use your Skill Mountain Academy entrance" email.
   - The on-screen reply is deliberately identical either way, so nobody can probe which addresses have accounts. This makes it look as if a link is coming.
3. **No student accounts may exist in production.**
   - Student accounts are created only when a first payment is confirmed (`ensureStudentAccount`), or when an administrator creates one.
   - Paystack is not active in production, so self-enrolled student accounts are unlikely to exist.
   - The sign-in page never creates accounts. An unknown address gets the same reply and no email.
4. **Production runs an older, unknown Worker build.**
   - The working tree expects schema 0018, which production does not have, so this tree cannot be deployed as it is (see the earlier deployment report).
   - If the live student dashboard shows errors, they would come from the deployed version, which I cannot inspect. That needs the production baseline.

I found no local defect in student authentication or routing that needed a fix. One small, related UI defect was fixed: an Owner session without a completed authenticator step saw "Loading…" forever under *Recent audit events*. It now shows the server's message ("Turn on two-step sign-in…").

**A safe way for the Owner to see the student dashboard:**
- **Locally:** see "Local preview" below. Preview sessions are inserted only into a disposable local database.
- **In production, if wanted:** the Owner, or an administrator acting on the Owner's decision, creates a real student account for a second email address the Owner controls, through *Students* in the admin dashboard. They then sign in at `/app/student/login/`.
- I did not do this. It creates a production record, which is the Owner's decision (**D-S1.1**).

## C. Revision Assistant: status

**Backend: an existing and suitable service.** `POST /api/app/student/assistant` already used Workers AI (the `AI` binding; model `@cf/meta/llama-3.1-8b-instruct-fast`) entirely on the server. It already enforced these safeguards:
- students only;
- the student's own active enrolment;
- the programme outline;
- full-text search over that programme's approved materials only;
- the student's own open work and progress;
- the last 6 turns of the student's own history;
- 5 questions a minute and 20 a day;
- materials treated as reference text and never as instructions.

**Added (server: `src/server/lms/routes/assistant.ts`):**
- **`mode`:** `ask`, `simplify`, `quiz`, `feedback`, `practice` or `review`. Each adds one guidance line. A quiz never reveals answers until the student replies, and is described as practice that is not recorded. Feedback on a graded-looking task gives hints only. Review uses the student's areas to work on. Any other value gets 400.
- **`lessonId`:** an optional lesson to revise. It is accepted **only if the lesson belongs to the student's own programme**; anything else gets 400 `not_in_programme`, with no AI call.
- **A new rule in the instructions:** replies are AI study guidance, not an official instructor assessment. A score is never presented as a grade, and the assistant never claims it changed or can change grades, attendance, payments or records. The instructor decides official marks.
- **The assistant has no tools.** It only reads context and answers, so it cannot change any record. This is tested: the student's activity creates no audit events beyond sign-in.

**Interface (`app/app/assistant.tsx`, plus a new *Revision Assistant* section in the student sidebar):**
- a header with the number of questions left today;
- mode buttons (chips on phones);
- a lesson picker grouped by module;
- suggestion prompts for each mode;
- a conversation view in which every answer is labelled "Revision Assistant · AI guidance";
- the approved sources used for each answer;
- Enter to send, with a character count;
- a clear "AI study guidance only" notice;
- separate states for not enrolled, not switched on, and errors.

Callouts on *Home* and *Learning Materials* open it. It replaces the small assistant box that was previously inside *Learning Materials*, so nothing was removed. No key, model name or credential is in the browser (tested).

**Testing:**
- The backend was tested with Workers AI mocked: modes, focus, refusals, access limits and the history of other students (S1.4–S1.5).
- In the local preview, Workers AI is not available (it needs Cloudflare credentials), so the real page shows the "not switched on" state.
- The populated conversation screenshot uses a **browser-side mock response, for illustration only**.
- In production, the feature works only where the `AI` binding is active. It is already declared in `wrangler.jsonc`.

## D. Screenshots and local preview

Screenshots (in `sma-stage1-screenshots.zip`):

| File | What it shows |
|---|---|
| `owner-*.png` | Owner / Super Administrator |
| `fin-*.png` | Finance administrator |
| `kola-*.png` | Academic administrator |
| `ins-*.png` | Instructor |
| `st-*.png` | Student |
| `st-assistant-1440.png`, `st-assistant-390.png` | The assistant, with an illustrative mock answer |
| `st-assistant-off-1440.png` | The real local backend, without Workers AI |
| `mobile-strip.png` | Phone views of the student, Owner and instructor dashboards and the assistant |

The dashboard screenshots are at widths 1440, 820 and 390.

**Local preview method** (local only; no secrets; no email):
1. Run `npm run build`.
2. Copy `wrangler.jsonc` to a temporary file outside the project. Point it at the project's `src/worker.ts`, `out` and `migrations` with absolute paths, and remove the `ai` line.
3. Run `npx wrangler d1 migrations apply skillmountainacademy-db --local --persist-to <tmp-dir> -c <tmp-config>`.
4. Seed a disposable local database with users, an enrolment, and `auth_sessions` rows whose `token_hash` is `sha256("s|" + token)`.
5. Run `npx wrangler dev -c <tmp-config> --persist-to <tmp-dir> --local --port 8787`.
6. Open `http://127.0.0.1:8787/app/` with the cookie `sma_session=<token>`.

These screenshots came from that setup, using the existing disposable database in `/tmp/sma-ui`. Its owner preview session has no authenticator step, so the Owner console's audit card shows the MFA message there; that is expected.

## E. Validation

| Check | Result |
|---|---|
| New tests: `tests/stage1-dashboard.test.ts` | 6 of 6 pass |
| Full suite (`npm test`) | 480 run, **478 pass, 2 fail**, 0 skipped |
| Pre-existing failure 1 | `stage3b-gates.test.ts:312` "3B.1 staging configuration … account_id is not pinned". Known and unchanged. |
| Pre-existing failure 2 | `stage3b-gates.test.ts:192` "backup shipping … write-once key". **New since the month changed, not caused by this stage.** The test builds a backup dated "now" (December) but expects a fixed `/2026/11/` key prefix. It is a date-dependent test, untouched here. It needs a one-line Owner-approved fix to use the current month; I did not change it. |
| TypeScript (both configs), ESLint | Pass |
| Build (31 pages; CSP post-build), CSP check, secret scan, `db:check` | Pass |
| `npm audit` | **4 advisories (1 critical, 3 high), new since 28 Nov.** They are in development tooling only: `cross-spawn`, and `ws` via `miniflare`/`wrangler`. Neither is in the Worker bundle. No dependencies were changed in this stage; the update needs a separate decision (**D-S1.3**). |
| Desktop, tablet and phone layouts | 5 dashboards × 3 widths: 0 overflow, no page errors |
| Live clock | Advanced on every screen |

Bundle sizes:

| Measurement | Before | After |
|---|---|---|
| Worker (minified test build) | 368,526 B | **370,175 B** (+1,649 B), against the 512 KiB internal budget (524,288 B); headroom 154,113 B |
| Dashboard page JavaScript (`/app`, 11 scripts) | 945,290 B raw / 271,184 B gzip | **957,556 B raw / 274,160 B gzip** (+12,266 B raw / +2,976 B gzip) |

## Files changed

Changed:
- `app/app/dash.tsx`: `LiveClock`, plus accents on the hero, statistic cards, panels and feed.
- `app/app/shell.tsx`: the clock in the header and the phone row; the sidebar accents and active indicator.
- `app/app/ui.tsx`: the Card heading marker, the `accent` button, orange progress bars, the PageTitle accent and surfaces.
- `app/app/student.tsx`: the Revision Assistant section and callouts. The old inline assistant box moved to the new page.
- `app/app/admin-home.tsx`: the audit card shows the server's message instead of "Loading…" forever.
- `src/server/lms/routes/assistant.ts`: modes, lesson focus and the official-assessment rule.

New:
- `app/app/assistant.tsx`: the Revision Assistant interface.
- `tests/stage1-dashboard.test.ts`
- `docs/STAGE1_DASHBOARD_ASSISTANT_REPORT.md`

Not touched:
- `app/globals.css`, logos and icons;
- `wrangler.jsonc`;
- dependencies and migrations;
- authentication, permissions and payments.

## Owner decisions

| ID | Decision needed |
|---|---|
| **D-S1.1** | Whether to create a real student account for an Owner-controlled second email in production, to inspect the live student dashboard. |
| **D-S1.2** | Approve the one-line fix to the date-dependent backup-shipping test. |
| **D-S1.3** | Update the development tooling (`wrangler`/`miniflare`, `cross-spawn`) for the new advisories. |

D-E1 to D-E13, D-E4.1 to D-E4.5 and D-UI1 to D-UI5 remain open.

Stage 1 is complete locally. Nothing was deployed. I am waiting for Owner review.
