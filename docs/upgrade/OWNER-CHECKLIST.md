# Owner checklist: everything only you can do, in order

> **Stage 3A (22 Nov 2026), read first:** `npm run db:migrate` is now the GATED production migration tool. It refuses unless a verified backup, a passing preflight on the production state and a passing rehearsal exist, and it does nothing without `--execute`. Every older instruction below to run `npm run db:migrate` directly, to chain it with `wrangler deploy`, to run `wrangler d1 migrations apply --remote`, or to back up with `wrangler d1 export` (which cannot export this database) is superseded by `docs/SMA_STAGE_3A_PRODUCTION_MIGRATION_CHECKLIST.md`.


Work top to bottom. Until a step is done, the site keeps working safely: the original checkout, Google Form and Apps Script
flow carry on, and any new feature that is not set up shows a clear "contact us" message instead of breaking.

You need: a computer with Node 22, this project cloned from GitHub, and one login to Cloudflare from the terminal:
```
npm ci
npx wrangler login
```

## A. Before you push this code

1. **Google Apps Script (do this first).** Open the Google Sheet > Extensions > Apps Script. Paste the whole of
   `docs/google-sheet-script.gs` over the old code. Then Deploy > Manage deployments > pencil (Edit) > Version: **New version** > Deploy.
   The web-app address stays the same. (Without this, applications for UI/UX, Web Development and Cloud & DevOps are dropped by
   the old script, and bank-transfer learners may get two emails.)

2. **Create the D1 database.**
   ```
   npx wrangler d1 create skillmountainacademy-db
   ```
   Copy the `database_id` it prints into `wrangler.jsonc`, inside `d1_databases`, so the line reads:
   `{ "binding": "DB", "database_name": "skillmountainacademy-db", "database_id": "PASTE-ID-HERE", "migrations_dir": "migrations" }`

3. **Create the tables.**
   ```
   npm run db:migrate
   ```
   (This runs `wrangler d1 migrations apply skillmountainacademy-db --remote`. Answer **y**. It creates the tables and copies the
   eight programmes in.) Later, after changing prices in `lib/config.ts`:
   `npm run db:seed-sql` then `npx wrangler d1 execute skillmountainacademy-db --remote --file db/seed-programmes.sql`

4. **Create the KV namespace (exchange-rate cache).**
   ```
   npx wrangler kv namespace create skillmountainacademy-cache
   ```
   Copy the `id` into `wrangler.jsonc`: `"kv_namespaces": [{ "binding": "KV", "id": "PASTE-ID-HERE" }]`

5. **Cloudflare Turnstile (form protection).** Cloudflare dashboard > **Turnstile** > **Add widget**:
   - Widget name: `SMA forms`
   - Hostnames: `skillmountainacademy.com` and `www.skillmountainacademy.com` (add your `*.workers.dev` address too if you test there)
   - Widget mode: **Managed**. Pre-clearance: **No**.
   - Copy the **Site key** to: Workers & Pages > `skillmountainacademy` > Settings > Build > Variables and secrets > Add,
     name `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (a build variable, because the website reads it at build time).
   - Copy the **Secret key** into the Worker:
     ```
     npx wrangler secret put TURNSTILE_SECRET
     ```

6. **Resend (emails).** Sign up at resend.com.
   - Domains > **Add domain** > `skillmountainacademy.com`.
   - Add **exactly** the records Resend shows, in Cloudflare > DNS > Records, all **DNS only** (grey cloud). Usually: an `MX` record
     named `send` (priority 10), a `TXT` record named `send` (SPF), and a `TXT` record named `resend._domainkey` (DKIM). Newer
     Resend domains may show CNAME records instead: copy whatever it lists. Type only `send`, not `send.skillmountainacademy.com`.
   - Do **not** change your existing root `MX`, SPF `TXT` or `_dmarc` records: they run the admission@ mailbox.
   - Click **Verify DNS records** and wait until it says Verified (often 15 minutes).
   - API Keys > **Create API key**: permission **Sending access**, domain `skillmountainacademy.com`. Then:
     ```
     npx wrangler secret put RESEND_API_KEY
     ```
   - The sender is already set in `wrangler.jsonc`: `Skill Mountain Academy <admission@skillmountainacademy.com>`.

7. **Paystack.** Dashboard > Settings > **API Keys & Webhooks**. Start in **Test mode**:
   - Copy the **Secret key** (`sk_test_...`):
     ```
     npx wrangler secret put PAYSTACK_SECRET_KEY
     ```
   - **Webhook URL** (set it in both Test and Live): `https://skillmountainacademy.com/api/paystack/webhook`
   - Callback URL: leave empty (the Worker sends its own for each payment).
   - If the webhook URL used to point at the Google Apps Script, replacing it is fine: the old checkout's payments are still
     confirmed by the script's 5-minute check.

8. **Hold-token signing key** (a long random secret):
   ```
   openssl rand -base64 48 | npx wrangler secret put HOLD_SIGNING_KEY
   ```
   (On Windows without openssl, run `npx wrangler secret put HOLD_SIGNING_KEY` and paste 60+ random characters.)

9. **Google Sheet mirror.** The same Apps Script web-app address as `NEXT_PUBLIC_SHEET_URL`:
   ```
   npx wrangler secret put SHEET_WEBHOOK_URL
   ```

10. Optional: put your Calendly class-booking link in `wrangler.jsonc` > `vars` > `CLASS_BOOKING_URL` (used in welcome emails).

Secrets list (all set with `npx wrangler secret put NAME`, or Workers & Pages > skillmountainacademy > Settings > Variables and
secrets > Add > type **Secret**): `TURNSTILE_SECRET`, `PAYSTACK_SECRET_KEY`, `RESEND_API_KEY`, `HOLD_SIGNING_KEY`, `SHEET_WEBHOOK_URL`.
None of them is in the repository.

## B. Deploy

> **Production route (Stage 3B.2, 22 Nov 2026, owner instruction).**
> - Production is published by the owner's intended arrangement: work locally → push to GitHub → Cloudflare, connected to the repository, builds and publishes (`npm run build`, then `npx wrangler deploy`).
> - That route publishes **application code only**. D1 migrations are a separate, owner-approved step: `docs/SMA_STAGE_3A_PRODUCTION_MIGRATION_CHECKLIST.md`.
> - Never add a migration command to the Cloudflare deploy command. Since Stage 3A, `npm run db:migrate` without approvals refuses and exits 1, so it would also stop every publish.
> - The optional `deploy-worker.yml` workflow is not part of this route.

11. Commit the two ids in `wrangler.jsonc` and push to `main`. Workers Builds runs as before:
    build command `npm run build`, deploy command `npx wrangler deploy`, build variable `NODE_VERSION` = `22`.
    (Superseded in Stage 3A: never chain migrations into the deploy command; migrations go through the gated checklist. Formerly: make the deploy command `npm run db:migrate && npx wrangler deploy` so future migrations apply automatically,
    if the build token has D1 edit permission.)

## C. Check it works (with Paystack TEST keys)

12. Open `https://skillmountainacademy.com/api/status`. Every value under `ready` should be `true`.
13. Register for a programme with "Pay in 3 parts" and Paystack. Use a test card from Paystack's docs
    (https://paystack.com/docs/payments/test-payments/). You should return to "Payment received" and get the welcome email.
    Check the database:
    ```
    npx wrangler d1 execute skillmountainacademy-db --remote --command "SELECT reference, status, total_kobo FROM orders ORDER BY created_at DESC LIMIT 5"
    ```
14. Send a children's enquiry from `/children/` and check your inbox and the "Children enquiries" tab.
15. Go live: `npx wrangler secret put PAYSTACK_SECRET_KEY` with your `sk_live_...` key, and make sure the build variable
    `NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY` is your `pk_live_...` key (the original checkout still uses it). Redeploy. Make one small real payment.

## D. Content only you can supply

16. Curriculum PDFs: `public/curricula/graphics.pdf`, `uiux.pdf`, `webdev.pdf`, `marketing.pdf`, `cybersecurity.pdf`, `cloud.pdf`,
    `devops.pdf`, `cloud-devops.pdf`. Add PDF bookmarks for module headings if you want them listed on the programme pages.
17. Real reviews in `data/reviews.json` (shown from 3) and mentors in `data/mentors.json` (format in `data/README.md`).
18. Confirm the Web Development price (₦500,000 is a placeholder) and the new blurbs for UI/UX, Web Development and Cloud & DevOps.
19. Have your lawyer review the updated Privacy, Cookies and Terms text (Terms version 2026-11a).
20. `public/og-share.jpg` still says "University" in the picture itself; replace the image if you want.
21. When ready: set `timedPrice` on a programme to start a timed offer; set `groupPrice` values and `FLAGS.GROUP_ENABLED`; set
    `CHILDREN` ages/programmes/prices and `FLAGS.CHILDREN_ENABLED` (the child checkout will then need building).
22. Decide on the intro video if you want the home page above 90 in Lighthouse (see `docs/upgrade/LIMITS.md`).
23. Optional clean-up: `.github/workflows/deploy.yml` still deploys to GitHub Pages on every push. If you no longer use GitHub Pages,
    delete that file (Cloudflare Workers Builds does the real deploy).

## E. Learning platform (dashboards at /app/)

It uses the same database, secrets and Turnstile/Resend setup as above. Sign-in needs **Turnstile (A5)** and **Resend (A6)**.

24. **Tables.** `npm run db:migrate` also creates the learning-platform tables (migration `0003_lms.sql`). If you already ran it
    before this update, run it again; only the new migration is applied.
25. **Your admin address.** In `wrangler.jsonc` > `vars` > `ADMIN_EMAILS`, list the email(s) that should become admins on first sign-in
    (comma-separated; default `admission@skillmountainacademy.com`). Push to deploy.
26. **First sign-in.** Open `https://skillmountainacademy.com/app/login/`, enter that address, open the email, press **Sign in**.
27. **Instructors.** Admin > **Users** > Add a user > role *instructor*. They get a sign-in email.
28. **Students.** Learners who pay online get an account and enrolment automatically. For bank transfers: Admin > **Orders** >
    *Confirm bank payment* (this records the payment and creates the account). You can also add students by hand in **Users**,
    then enrol them in **Enrolments**.
29. **Each enrolment.** Admin > **Enrolments** > Manage: choose the instructor, then set the **fixed weekly class time**
    (day, start time in Lagos time, 45 or 60 minutes). The next 14 days of classes are created and both are notified.
30. **Courses and lessons.** Admin > **Courses**: add each programme's courses and lessons (they drive the progress bars).
31. **Materials.** Admin > **Materials**: add links/documents; paste the key text into "Text for the AI assistant" so the assistant
    can use it. Instructors can add materials too; you approve them before students see them.
32. **File uploads (R2).** Cloudflare dashboard > **R2 Object Storage** > turn it on (asks for a payment method; the free tier
    includes 10 GB). Then:
    ```
    npx wrangler r2 bucket create skillmountainacademy-files
    ```
    In `wrangler.jsonc`, remove the `//` in front of the `"r2_buckets"` line. Push. Until then, students can still type answers.
33. **AI assistant.** Works on the free plan, but the free allowance (10,000 neurons/day for the whole account) is roughly
    15-25 answers a day. For regular use: Workers & Pages > Plans > **Workers Paid** ($5/month, then $0.011 per 1,000 neurons).
    To change model: `npx wrangler ai models list`, then set `AI_MODEL` in `wrangler.jsonc`.
34. **Website traffic.** Cloudflare dashboard > **Web Analytics** > Add a site (free). Search rankings: Google Search Console.
35. **Local preview.** `npx wrangler dev` now needs `npx wrangler login` first (the AI binding only runs on Cloudflare).
36. **Lawyer review.** The Privacy and Cookies pages now describe the learning-platform data (messages, uploads, AI chats, sign-in cookie).

## F. Institutional transformation (20 Nov 2026)

37. **Run the new migration.** `npm run db:migrate` again (adds `0004_admissions.sql`: admissions, capacity and instructor
    verification). It is safe on live data: every programme starts **open** with capacity limits **off**, and instructors you
    already added count as **approved**. Until it runs, the site behaves as before (everything open).
38. **Check your existing instructors meet the standard.** They were marked approved automatically. Open Admin >
    **Recruitment** and record their checks (identity, credentials, technical assessment), so the public statement
    "every instructor passes verification" is true for all of them.
39. **New instructors go through Recruitment.** Admin > Recruitment > Add a candidate > record the checks > Approve. Approval
    sends their sign-in invitation. Candidates cannot sign in or be assigned students before that.
40. **Faculty page.** For each approved instructor who agrees, tick "Show on the public Faculty page". Ask them to complete
    their profile (photo, biography, qualifications, LinkedIn) in their dashboard first. Photos need R2 (item 32).
41. **Capacity.** Admin > **Admissions** > Manage: assign approved instructors to each programme with their maximum students.
    Only turn **Limit** on for a programme once its instructors are assigned; with no instructors the capacity is 0 and the
    programme shows as fully subscribed.
42. **Admission periods.** To run intakes, set a programme's mode to "By admission period" and add periods (Lagos time).
    "Closed" closes it immediately; "Open" ignores periods.
43. **Review the new copy.** Please read and correct, especially facts only you can confirm: About (founded in Abuja in
    2021; "not accredited by a government body"), programme pages (discipline text, "What you will master", outcomes and
    the completion wording), the Faculty selection stages, and the FAQ answers on admissions and class times.
44. **Currency markets.** Nigeria shows naira; the UK pounds; eurozone euros; everywhere else US dollars (guide amounts at
    the live rate, payment always in naira). To show naira to other African countries, add their codes to `NAIRA_MARKETS`
    in `lib/pricing.ts`.
45. **Lawyer review.** The Privacy Policy now covers instructor verification records and public faculty profiles, and the
    Cookie Policy covers the remembered country.

## G. Premium experience, admissions and sign-in (21 Nov 2026)

1. **Update the database (required).** From the `sma-site` folder in Command Prompt, after `git pull`:
   ```
   npm run db:migrate
   ```
   Answer **y**. This applies `0004` (instructor verification, the cause of the "no such column: verification" errors and of
   "could not add a tutor") and `0005` (registration numbers, staff numbers, notification priority, email preferences).
   Both only add columns and tables; no existing record is changed or removed. Until you run it, the dashboard shows
   "The database needs its latest update. Run npm run db:migrate" instead of a raw error.
2. **Bookmark the two private entrances.** The public website no longer shows any Sign in link.
   - Students: `https://skillmountainacademy.com/app/login/`
   - Faculty and staff (you): `https://skillmountainacademy.com/app/staff/`
   Your role still comes from your account, whichever page you use.
3. **Admit a student who paid by transfer or cash:** Admin > **Admit a student**. Fill in the form after the money is in the
   bank. It issues the registration number, records the payment and sends the admission and sign-in emails.
4. **Add `PAYSTACK_SECRET_KEY`** as a Secret (Workers > skillmountainacademy > Settings > Variables and Secrets) when you are
   ready to take card payments. Until then, online payment shows a "pay by transfer" message.
5. **Founding year.** The site no longer states a year (the old pages said both 2021 and other dates). If you want one shown,
   tell me the correct year and I will add it in one place.
6. Read the new home, programme and About pages and tell me any wording you want changed.

## H. Three private entrances (21 Nov 2026)
- Students: https://skillmountainacademy.com/app/student/login/
- Instructors: https://skillmountainacademy.com/app/instructor/login/
- Administrators only: https://skillmountainacademy.com/app/login/
A sign-in link is only sent when the account matches the entrance. Anyone using the wrong one gets an email pointing to
theirs (with no link). The old /app/staff/ page forwards to the instructor entrance.

**Email speed.** The Worker hands the email to Resend the moment the button is pressed. Any further delay is between
Resend and the receiving mailbox. To see where the time goes: Resend dashboard > Emails > open the email: "Sent" and
"Delivered" times. If Resend shows "Delivered" within a few seconds but the email shows up later, the delay is the
mailbox's own spam scanning (Northwest webmail). Gmail and Outlook addresses usually receive within seconds.

## I. If an email does not arrive
1. Admin > Platform > **Send a test email**. It shows Resend's exact answer:
   - "RESEND_API_KEY is not set": add it again as a **Secret** in Cloudflare (Workers > skillmountainacademy > Settings > Variables and Secrets).
   - "Resend refused the email (HTTP 401/403)": the API key is wrong or the domain is not verified in Resend.
   - "Accepted by Resend": the problem is the receiving mailbox. Check spam, and compare with a Gmail address.
2. Every failed email is also listed under Admin > Platform > Recent errors, with the reason.

## J. Instructor onboarding and sign-in pages (21 Nov 2026)
1. Run `npm run db:migrate` once after pushing (adds migration 0006: instructor profile fields; nothing existing changes).
2. Add an instructor: Admin > Recruitment > Add a candidate (or People). They get a congratulations email with their faculty
   entrance and a sign-in button that lasts 24 hours. After signing in they see only "My faculty profile": photo, citation,
   biography, languages, countries, LinkedIn / X / Facebook / portfolio, achievements and certifications with verification links.
3. When they submit, you get an email and a notification. Open Recruitment, check the profile (each certificate has a
   "Verify" link), tick the required checks and press Approved. They are emailed, the verified badge shows next to their name
   everywhere (their workspace, their students' dashboards, the public Faculty page if you list them) and their full workspace opens.
4. Sign-in pages show a different famous quotation on each visit over a faint photo (different for students, faculty and admins).
5. Abuja and Nigeria were removed from the site, sign-in pages and emails. They remain only in the Privacy Policy and Terms
   (data-protection regulator, governing law and the business address), which the law expects there. Ask your lawyer before changing those.

## K. Final refinement (21 Nov 2026)
1. **Run the database migration** before deploying the Worker: `npm run db:migrate` (applies `0007_refinement.sql`). It only
   adds the AI Automation row, new tables and new columns; existing records are untouched.
2. **No new secrets.** The admissions assistant uses the existing Workers AI binding; call requests use Resend and Turnstile.
3. **AI Automation photo.** The programme uses the Academy photo for now. Send a licensed photo and it will replace it in
   `lib/photos.ts`. Upload a curriculum PDF if you have one.
4. **Paystack currency.** Payments stay in naira. Paystack does not support GBP or EUR for Nigerian businesses, and USD only
   with an approved domiciliary account. Visitors see their own currency as a dated approximation and the naira amount
   before paying. Tell us if Paystack approves USD for your account.
5. **WhatsApp.** The public WhatsApp chat button was replaced by the admissions assistant and Book a call. No WhatsApp
   Business API is connected, so staff are notified by email and in the dashboard only.
6. **Review the copy** on the homepage, About, Admissions, Faculty, Learning Experience and the AI Automation page,
   including the pre-footer statement (an original line attributed to the Academy, not a quotation).
7. **Guardian contact.** Before ticking "Contact with the guardian is authorised" for a student, make sure you hold written
   consent; the note you enter is kept with the record.
8. **Assistant questions** are kept for 180 days (privacy policy section 6 says so). Check Admin > Admissions > Assistant
   enquiries regularly for questions marked for follow-up.

## L. Stage 2 security (22 Nov 2026)
Read `docs/SMA_SECURITY_REMEDIATION.md` first. Section 15 lists every step in order: backup, check migrations, apply 0008
with approval, set `IP_HASH_SALT` and `MFA_ENCRYPTION_KEY`, deploy (CSP report-only), enrol in two-step sign-in, assign
administrator groups, then switch on `MFA_ENFORCE_ADMINS` and the enforced CSP. Students are signed out after 10 minutes
without activity from this release.

## M. Stage 2B: owner console and set-up (22 Nov 2026)

Full detail: `docs/SMA_STAGE_2B_SECURITY_VERIFICATION.md` (sections 4, 7 and 15).

1. Back up D1 and apply migrations through the Stage 3A gated procedure (`docs/SMA_STAGE_3A_PRODUCTION_MIGRATION_CHECKLIST.md`). Formerly: `npx wrangler d1 migrations apply skillmountainacademy-db --remote`.
2. Set three secrets yourself (generate random values; never share them):
   `npx wrangler secret put IP_HASH_SALT`, `npx wrangler secret put MFA_ENCRYPTION_KEY`, `npx wrangler secret put OWNER_RECOVERY_TOKEN`.
   Keep the recovery token offline (paper or password manager). It works once; set a new one after any use.
3. Deploy. Sign in at `/app/login/` as bookebukar@gmail.com, turn on two-step sign-in under **Security** FIRST (Stage 2C: the owner
   console only opens with the authenticator code), then open **Owner console** and press **Complete set-up** (once).
4. Assign each existing administrator a group (Users or Owner console). Only you can appoint Super Administrators.
5. In Admin > Security confirm "IP key: secret", then add the var `IP_HASH_STRICT` = `"true"` and deploy again.
6. Lost your authenticator and recovery codes: sign in by email, open "Platform owner: break-glass recovery" and enter the
   token; or use the D1 command in section 7 of the Stage 2B document.

## N. Stage 2C: final security gate (22 Nov 2026)

Full detail: `docs/SMA_STAGE_2C_FINAL_SECURITY_GATE.md`.

1. `MFA_ENCRYPTION_KEY` must be set before anything in the owner console works. An email link alone never authorises owner or
   administrator-management actions (groups, new administrators, MFA resets, removals, audit search).
2. Apply migrations up to 0010 (owner record and audit-log protection). Check afterwards:
   `npx wrangler d1 execute skillmountainacademy-db --remote --command "SELECT name FROM sqlite_master WHERE type='trigger'"` (4 names).
3. After set-up: Owner console > **Review needed** lists administrators without a group. Assign each one a group, then tick
   "Make administrators without a group read-only".
4. "Revoke access permanently" never deletes records. If an instructor is removed, reassign the listed enrolments in
   Academics > Enrolments.
5. Ownership can only move to another account through the documented D1 owner-transfer procedure (section 4 of the report).

## O. Stage 3A: backups, restore and migration safety (22 Nov 2026)

Read `docs/SMA_STAGE_3A_PRODUCTION_MIGRATION_CHECKLIST.md`. In short, after approving Stage 3A:
1. Create your backup key pair (architecture document section 6) and keep the private key offline, in two copies.
2. Part A of the checklist (read-only): find out which migrations production has, whether `owner_record` and the triggers exist, and
   which Worker version is live. Send the summary to the engineer.
3. Take the first ever production backup and verify its restore (`npm run db:backup ...`, `npm run db:restore:verify ...`).
4. Check D1 Time Travel: `npx wrangler d1 time-travel info skillmountainacademy-db` (read-only).
5. Only then, and only if something is pending: preflight, rehearsal, and `npm run db:migrate` with your name (Part B).

## P. Prompt 02: production set-up (4 Dec 2026)

Goal: switch on uploads (R2), card payments (Paystack, TEST first) and price holds, and confirm the database and email
DNS, so the dashboards work live. Work top to bottom. Never paste a secret into chat, a file or the repository.

**Read this warning first.** `npx wrangler deploy` publishes **everything in this workspace**, not just this prompt's
changes. That includes work that is not yet live: the recruitment system, the Stage E payment hardening and the
other stages listed in this file since your last release. This Worker also expects the database at migration
**`0019_recruitment.sql`**. Do **P2 (database) before P1.4 (deploy)**. If you do not want to release everything,
stop here and tell the engineer which parts to release.

**Free plan check.** Everything below stays within the free tiers: Workers Free, D1 free, R2 free (10 GB stored,
1 million writes and 10 million reads a month), and Workers AI's free daily allowance. R2 asks for a payment method
when you turn it on, but charges nothing within the free tier.

### P1. R2 bucket (uploads), then deploy

1. **Turn R2 on.** Cloudflare dashboard → left menu **R2 Object Storage** → **Purchase R2 Plan** / **Get started**.
   Add the payment method it asks for. The free tier applies automatically.
2. **Create the bucket.** Use the default name `sma-files` unless you decided otherwise. Run this from the `sma-site` folder:
   ```
   npx wrangler login
   npx wrangler r2 bucket create sma-files
   npx wrangler r2 bucket list
   ```
   The list must show `sma-files`. If you chose another name, change `"bucket_name": "sma-files"` in `wrangler.jsonc` to
   exactly that name. **Create the bucket BEFORE you push.** `wrangler.jsonc` now binds it, and if it is missing the
   deploy stops with "bucket not found" (the previous version stays live, so nothing breaks).
   - Staging (only if you use it): `npx wrangler r2 bucket create sma-files-staging`.
3. **Do not make the bucket public.** Leave **Settings → Public access** off. Files are served only through the Worker,
   which checks who is asking.
4. **Deploy.** Only after P2 says the database is at `0019_recruitment.sql`. Either:
   - push to `main` (Cloudflare Workers Builds runs `npm run build`, then `npx wrangler deploy`), or
   - from your computer: `npm ci && npm run build && npx wrangler deploy`.

   If you use the optional GitHub workflow (`deploy-worker.yml`) or `npm run deploy`, its gate refuses an R2 binding until
   you set the repository variable `R2_APPROVED` = `true`: GitHub → Settings → Secrets and variables → Actions →
   Variables.
5. **Check.** Open `https://skillmountainacademy.com/api/status`. Under `"setup"`, `"r2Bound"` must be `true`, and
   under `"ready"`, `"uploads"` must be `true`. Then sign in as any user, open your profile and upload a photo.

### P2. Database migration level (do this before P1.4)

1. **See what production has (read-only):**
   ```
   npx wrangler d1 migrations list skillmountainacademy-db --remote
   ```
   It lists the migrations **not yet applied**. If it says none are pending, production is at the latest file and you
   can go to P3. Another way to see the level, once any version with Prompt 02 is deployed: `/api/status` → `"setup"` →
   `"migration"` (the latest applied file), and `"schema"` → `"status"` (`compatible` means it matches the Worker).
2. **If `0007_refinement.sql` or anything later is pending,** apply them through the gated procedure. Do not use plain
   `wrangler d1 migrations apply`, and do not add migrations to the deploy command. Since Stage 3A, `npm run db:migrate`
   **refuses** unless a verified backup, a preflight and a rehearsal exist. In order (full detail in
   `docs/SMA_STAGE_3A_PRODUCTION_MIGRATION_CHECKLIST.md`, Part B):
   ```
   npm run db:state -- --remote --owner-approved --account-id "<account id>" --database-uuid "<D1 UUID>" --out backups/prod-state.json
   npm run db:backup -- --remote --owner-approved --account-id "<account id>" --database-uuid "<D1 UUID>" --encrypt-for "<your backup public key>"
   npm run db:restore:verify -- "<the .sql.enc file>" --key "<your backup private key>"
   npm run db:preflight -- --state backups/prod-state.json --backup "<the .sql.enc file>"
   npm run db:rehearse -- "<the .sql.enc file>" --key "<your backup private key>"
   npm run db:migrate -- --preflight "<preflight record>" --rehearsal "<the .sql.enc file>.rehearsal.json" --approved-account-id "<account id>" --approved-database-uuid "<D1 UUID>" --confirm-database skillmountainacademy-db --approved-by "<your full name>"
   ```
   The last command is a dry run. When it says "All gates passed", run it again with `--execute` added.
   Find your account id with `npx wrangler whoami`, and the D1 UUID with `npx wrangler d1 list`.
3. **Check again:** `npx wrangler d1 migrations list skillmountainacademy-db --remote` must report none pending.

### P3. Secrets (Paystack TEST key first)

Set each one with the command below. Wrangler asks for the value; paste it there, never anywhere else. The same can be
done in Cloudflare → Workers & Pages → `skillmountainacademy` → Settings → Variables and Secrets → Add → type
**Secret**.

1. **Paystack TEST secret key.** Paystack dashboard → switch to **Test Mode** (top right) → Settings → **API Keys &
   Webhooks** → copy **Test Secret Key** (it starts with `sk_test_`).
   ```
   npx wrangler secret put PAYSTACK_SECRET_KEY
   ```
2. **Hold-token signing key** (price holds):
   ```
   openssl rand -base64 48
   npx wrangler secret put HOLD_SIGNING_KEY
   ```
   Paste the random value from the first command. On Windows without openssl, type 60+ random characters.
3. **IP hash salt** (a separate key, used only to pseudonymise visitors' IP addresses):
   ```
   openssl rand -base64 36
   npx wrangler secret put IP_HASH_SALT
   ```
   Use a different random value from the hold key. Once Admin → Security shows "IP key: secret", you may also
   add the plain variable `IP_HASH_STRICT` = `"true"` (section M5), so the site refuses to run without the salt rather
   than fall back to its stored key.
4. Secrets take effect immediately; no redeploy is needed. **Check:** `/api/status` → `"setup"`:
   - `"paystackMode": "test"`;
   - `"holdSigningKey": true`;
   - `"ipHashSalt": true`;
   - and under `"ready"`: `"payments": true` and `"holds": true`.

   `"paystackMode": "unrecognised"` means the value is not a secret key. A common mistake is pasting the public
   `pk_` key. Set it again.

### P4. Paystack webhook

1. Paystack dashboard, still in **Test Mode** → Settings → **API Keys & Webhooks**.
2. **Test Webhook URL:** `https://skillmountainacademy.com/api/paystack/webhook` → **Save changes**.
3. Leave **Test Callback URL** empty. The Worker sends its own return address with each payment.
4. Later, in **Live Mode**, set the same URL as the **Live Webhook URL** (P7).

The Worker accepts a webhook only if its `x-paystack-signature` matches your secret key. A webhook sent with a test
key is therefore checked against the test key, and a live one against the live key.

### P5. Resend email DNS (fixes audit finding F4)

Finding F4: the return path (bounce address) is not pointing at Resend. Resend sends from the `send` subdomain, which
needs these records. **Copy the exact values from Resend, not from here**, because the region and the DKIM key are
specific to your account.

1. resend.com → **Domains** → `skillmountainacademy.com`. It lists the records with a status beside each.
2. Cloudflare dashboard → `skillmountainacademy.com` → **DNS** → **Records**. Add each missing record, all
   **DNS only** (grey cloud):

   | Type | Name (type exactly this) | Content (copy from Resend) | Priority |
   |---|---|---|---|
   | `MX` | `send` | e.g. `feedback-smtp.us-east-1.amazonses.com` (the region part may differ) | `10` |
   | `TXT` | `send` | `v=spf1 include:amazonses.com ~all` | |
   | `TXT` | `resend._domainkey` | the long `p=…` DKIM key Resend shows | |

   - Type only `send`, not `send.skillmountainacademy.com`.
   - If Resend shows a CNAME instead, copy whatever it lists.
   - If a `send` record already exists with a different value, edit it to Resend's value; that is the usual cause of F4.
   - **Do not touch** the root `MX`, the root SPF `TXT` or `_dmarc`. They run the admission@ mailbox.
3. Back in Resend, press **Verify DNS records**. Wait until the domain and every record say **Verified**. This is
   often 15 minutes and can take up to 72 hours.
4. **Check:** Admin → **Security** → **Email check** card → send a test email. It must answer "Accepted by Resend". In Resend → **Emails**, the
   message shows **Delivered**.

### P6. A test payment, start to finish (Paystack TEST mode)

A test payment in production creates a **real order, payment record and student account** in the production
database. It is flagged with Paystack's test reference, but it will appear in the totals. Use a name that marks
it, such as `TEST Student`, and an email inbox you control. You can use a plus address, e.g.
`yourname+teststudent@gmail.com`.

1. Make sure `/api/status` shows `"paystackMode": "test"` and `"payments": true`.
2. Open any programme page → **Apply** (it leads to `/checkout/`). Fill in the form as `TEST Student`.
3. Choose **Pay in 3 parts**, then **Pay online with Paystack** → continue. You are sent to Paystack's page, which shows
   a **Test** badge.
4. Pay with Paystack's test card: `4084 0840 8408 4081`, any future expiry date, CVV `408`. If you are asked for a PIN
   or OTP, Paystack's test page shows the values to type.
5. You return to the site's "Payment received" page, and the welcome email arrives at the test inbox.
6. **Admin → Payments**:
   - **Payments and balances**: "Total revenue" and "Payments recorded" each go up by the first part (50%). "Recent
     payments" lists `TEST Student · <programme> · part 1 · paystack` with the Paystack reference and time.
     "Outstanding balances" shows the remaining 50%.
   - **Orders**: the order shows **Part paid**.
7. **Paystack dashboard (Test Mode) → Transactions**: the same reference, **Successful**. Settings → API Keys &
   Webhooks → the webhook log shows a `200` answer for `charge.success`.
8. If the payment does not show in Admin:
   - Check Admin → **Security** → **Recent errors**.
   - Check that the webhook URL is exactly the one in P4.
   - Check that the key in P3 is the **test** secret key.

### P7. Switch to the LIVE Paystack key

Only after P6 works end to end.

1. Paystack → turn off **Test Mode** → Settings → **API Keys & Webhooks**:
   - set **Live Webhook URL** = `https://skillmountainacademy.com/api/paystack/webhook`;
   - copy the **Live Secret Key** (`sk_live_…`).
2. Replace the secret:
   ```
   npx wrangler secret put PAYSTACK_SECRET_KEY
   ```
3. **Check:** `/api/status` → `"setup"` → `"paystackMode": "live"`.
4. Make one small real payment with your own card (any programme, **Pay in 3 parts**). Confirm it in Admin → Payments
   and in Paystack's live **Transactions**.
5. The original checkout page still reads the build variable `NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY`. Set it to your
   `pk_live_…` key only if you still use that page. Cloudflare → Workers & Pages → `skillmountainacademy` → Settings →
   Build → Variables, then redeploy. If you deploy with the gated workflow, also set the variable `PAYSTACK_APPROVED` =
   `true`.

### P8. One test student, one test instructor, one test administrator

Use inboxes you control (plus addresses work) and names starting with `TEST`. Suspend them when you finish testing.

1. **Student.** Either use the account created by the P6 test payment, or Admin → **Admit a student**: fill in
   `TEST Student`, the programme and the payment details. That form records a payment, so prefer the P6 account.
   The student signs in at `https://skillmountainacademy.com/app/student/login/`.
2. **Instructor.** Admin → **Institution** → **Invite one staff member**:
   - Full name `TEST Instructor`; your test email; Role **Instructor**; Position **Staff**.
   - Press **Send invitation**. Open the email and accept it (the link works once, for 24 hours).
   - Then go to Admin → **Instructors**, open TEST Instructor, record the checks and press **Approved**, so that
     students can be assigned to them.
   - They sign in at `/app/instructor/login/`.
3. **Administrator.** Admin → **Institution** → **Invite one staff member**:
   - Role **Administrator**; Administrator group **Read-only reporting**, the narrowest. Choose another group only if you
     are testing that area.
   - You must be signed in with your authenticator code, because creating administrators needs it.
   - Accept the invitation from the test inbox. They sign in at `/app/login/`.
4. Sign in as each one in a private browser window and check their dashboard opens.
5. **Afterwards:** Admin → **Security** → **All accounts** → the test account → **Suspend** (or the Owner console). Suspending
   ends their sessions at once.

### P9. Final check

`https://skillmountainacademy.com/api/status` should show:
- under `"setup"`: `"migration": "0019_recruitment.sql"`, `"r2Bound": true`, `"paystackMode": "live"`,
  `"emailConfigured": true`, `"holdSigningKey": true` and `"ipHashSalt": true`;
- under `"ready"`: every value `true`, except `sheetMirror` if you no longer use the Google Sheet.

No secret value ever appears on that page.

**Secrets you set in this section:** `PAYSTACK_SECRET_KEY`, `HOLD_SIGNING_KEY`, `IP_HASH_SALT`. Optional plain variable:
`IP_HASH_STRICT`. Already listed elsewhere, if not yet set: `RESEND_API_KEY`, `TURNSTILE_SECRET`,
`MFA_ENCRYPTION_KEY`, `OWNER_RECOVERY_TOKEN`.

## Q. Prompt 03: administrator security (4 Dec 2026)

What changes for administrators once this release is live **and** `MFA_ENCRYPTION_KEY` is set:
- Every administrator must set up an authenticator app (two-step sign-in) on their first sign-in, and enter its code at every sign-in after that. Students and instructors are not affected.
- An administrator's session lasts **12 hours** and is not extended by use. After that they sign in again with a new email link and the code.
- Everyone has **Sign out everywhere**:
  - students and instructors on their Profile page;
  - administrators under Security;
  - administrators can also sign another person out from Security → All accounts.

The same warning as section P applies: `npx wrangler deploy` releases everything in this workspace.

1. **Set the encryption key for authenticator secrets** (skip if you already set it in section L or M):
   ```
   openssl rand -base64 32
   npx wrangler secret put MFA_ENCRYPTION_KEY
   ```
   Paste the random value. Keep a copy in your password manager: losing or changing it disables every enrolled authenticator, and everyone must enrol again. **Until this key is set, two-step sign-in cannot be required**, and administrators sign in by email link alone, as today.
2. **Deploy** (section P1.4).
3. **Enrol yourself first.**
   - Open `https://skillmountainacademy.com/app/login/`, enter your address and open the email link.
   - The dashboard shows only the two-step set-up. Scan or type the key into your authenticator app (Google Authenticator, Microsoft Authenticator, 1Password …) and enter the 6-digit code.
   - Write down the **10 recovery codes**, store them offline, and confirm.
4. **Each other administrator** does the same at their next sign-in. Their current sessions show the set-up screen until they finish. Nobody is locked out.
5. **Permission levels.** Security → **All accounts** → filter Administrators → **Administrator group** for each person. The levels are:

   | Level | What it covers |
   |---|---|
   | Super Administrator | Everything except the owner's own powers. Only you can appoint one. |
   | Finance | Orders, payments, payment attempts, currency |
   | Admissions | Applications, admission status and periods, call requests, assistant enquiries, admitting a student |
   | Academic Administration | Programmes, courses, lessons, enrolments, timetables, class sessions, coursework, materials, records |
   | Also available | Faculty Management (instructor recruitment and verification), Student Support, Read-only Reporting |

   - Administrators who have **no group yet** keep full day-to-day access, the same as a Super Administrator except for managing administrators. That is how "existing admins become super admin" works here; nobody's access was changed automatically.
   - To make someone a Super Administrator explicitly, choose **Super Administrator** (you must be signed in with your code).
   - **Recommended:** give each person the narrowest level they need. The dashboard hides the tabs they cannot use, and the server refuses the rest.
6. **Add a second Super Administrator** for recovery. They can reset another administrator's authenticator if a phone is lost: Security → All accounts → **Reset two-step sign-in**. This is audited and emailed.
7. **Optional settings** (plain variables in `wrangler.jsonc` → `"vars"`, then deploy):
   - `"ADMIN_SESSION_HOURS": "8"` changes the 12-hour administrator lifetime (1 to 720).
   - `"ADMIN_IDLE_MINUTES": "15"` also signs administrators out after 15 idle minutes.
   - `"MFA_ENFORCE_ADMINS": "false"` turns the two-step requirement **off**. Use only in an emergency, and remove it afterwards.
8. **Check:**
   - Security → **Security status** shows "Two-step sign-in: Available and required for administrators".
   - In a private window, sign in as the TEST administrator from section P8. You must see the set-up screen first.
   - Then open Security → **Devices and sessions** → **Sign out everywhere**. You return to the sign-in page, and the other window is signed out too.
9. **Lost authenticator and recovery codes:**
   - With another Super Administrator: they press **Reset two-step sign-in** for you.
   - As the owner with nobody else: the break-glass token (section M6), or the D1 command in `docs/SMA_SECURITY_REMEDIATION.md` section 7.

**Secret to set:** `MFA_ENCRYPTION_KEY` (if not already set). No database migration is needed.

## R. Prompt 04: operations, backups and alerts (4 Dec 2026)

What this release adds:
- **A daily database backup into R2** (from 02:00 UTC, in small steps).
- **Retention:** 30 daily and 12 monthly copies are kept.
- **Operations alert emails**, at most one an hour, when:
  - more than 20 errors are recorded in an hour;
  - a backup fails;
  - the scheduled job fails.
- **A history** under Admin → Security → **Backups and alerts**.
- **CI on every push.**

Restore steps: `docs/ops/RESTORE.md`. The same warning as section P applies: `npx wrangler deploy` releases everything in this workspace.

1. **Apply migration `0020_operations.sql`** with the gated procedure (section P2, or `docs/SMA_STAGE_3A_PRODUCTION_MIGRATION_CHECKLIST.md`). It only adds two tables (`backup_runs`, `ops_alerts`). Check first:
   ```
   npx wrangler d1 migrations list skillmountainacademy-db --remote
   ```
2. **The R2 bucket `sma-files` must exist** (section P1). The backup switches itself on when the bucket and database are connected. Nothing else to set.
3. **Deploy** (section P1.4).
4. **The next morning,** open Admin → Security → **Backups and alerts**. Today's run should show **success**, with its tables, rows and size. The files are in Cloudflare → R2 → `sma-files` → `d1-backups/<date>/`; leave the bucket private.
5. **Optional settings** (plain variables in `wrangler.jsonc` → `"vars"`, then deploy):
   - `"ALERT_EMAIL": "you@example.com"` sends alerts somewhere other than the first `ADMIN_EMAILS` address (today `admission@skillmountainacademy.com`).
   - `"ALERT_ERRORS_PER_HOUR": "20"` changes the threshold.
   - `"BACKUP_KEEP_DAILY": "30"` and `"BACKUP_KEEP_MONTHLY": "12"` change the retention.
   - `"D1_BACKUP": "off"` stops the daily backup.
6. **Email for alerts** uses the existing Resend set-up (section P5). Admin → Security → **Email check** must say "Accepted by Resend".
7. **Commit the CI file** yourself: `.github/workflows/ci.yml` now runs on every push and every pull request. It installs, then runs both TypeScript checks, ESLint, the migration check, `npm audit --audit-level=high`, the secret scan, the tests and the build:
   ```
   git add .github/workflows/ci.yml
   git commit -m "CI on every push and pull request"
   git push
   ```
   Then GitHub → **Actions** → the "CI" run must be green. If you protect `main` (`docs/SMA_STAGE_3B_GITHUB_PROTECTION_GUIDE.md`), require the three CI checks.
8. **Practise a restore once a month** (10 minutes, nothing remote is written):
   ```
   npm run ops:backup -- fetch --date <yesterday, YYYY-MM-DD> --out backups/r2-check
   npm run ops:backup -- restore --dir backups/r2-check
   ```
   It must end with `RESTORE VERIFIED`. Then delete `backups/r2-check`: it contains every record.
9. **Monthly dependency check** (first Monday of each month, about 5 minutes):
   ```
   npm audit
   npm audit --audit-level=high
   ```
   - **"found 0 vulnerabilities":** nothing to do.
   - **High or critical:** run `npm audit fix` (never `--force` without the engineer), then `npm run build && npm run lint && npm test`. Commit only if all three pass.
   - **Low or moderate in development tools only** (for example inside `wrangler` or `eslint`): note it and wait for the next upstream release.
   - CI also fails on any high or critical advisory, so a red CI run after a push can mean exactly this.
10. **What an alert email means:**
    - **"errors in the last hour"**: open Admin → Security → **Recent errors** and look at the routes.
    - **"database backup failed"**: the Backups and alerts card shows the reason. The backup retries twice, 10 minutes apart; if every attempt fails, it tries again the next day.
    - **"scheduled job had failures"**: one part of the 5-minute job (class reminders, recruitment, exchange rates, retention, backup) failed. The part is named in the email and in Recent errors.

    You get at most one email an hour.

**Secrets:** none new. **Database:** migration `0020_operations.sql` (additive).

---

## S. Prompt 05: security hardening (4 Dec 2026)

Do these in order. Nothing here needs a new secret or a database migration.

### S1. Deploy

```
npm ci
npm run build
npm run lint
npm test
npx wrangler deploy
```

The build writes the page Content-Security-Policy as **report-only** (the default, `CSP_MODE=report`). Nothing is blocked yet.

### S2. Check the Content-Security-Policy reports (one to two weeks)

1. Use the site normally for a few days: home page, a programme page, the admissions form, checkout with a Paystack **test** payment, sign in, and the student, instructor and admin dashboards.
2. Open **Admin → Security and audit → Recent errors**. Report-only violations appear with the route **`csp`**. Each one names the directive (for example `script-src-elem`) and the blocked site, never a full address.
3. To see the policy a page sends: open the page in Chrome → right-click → **Inspect** → **Network** → reload → click the page itself (first row) → **Headers** → **Response headers** → `content-security-policy-report-only`. Any violation also shows in the **Console** tab, in yellow.
4. **When there are no `csp` entries for 7 days in a row** (browser extensions sometimes cause one-off entries from sites like `chrome-extension://`: ignore those), switch to enforcing:
   ```
   CSP_MODE=enforce npm run build
   npx wrangler deploy
   ```
   On Windows PowerShell: `$env:CSP_MODE="enforce"; npm run build; npx wrangler deploy`.
   The build prints `CSP (enforce): …`. To make it permanent, change the `"postbuild"` script in `package.json` to `CSP_MODE=enforce node … scripts/csp.mts` or set `CSP_MODE=enforce` in the CI or deploy environment.
5. After switching, repeat step 1 once. If something stops working (a button does nothing, a payment window does not open), go back to report-only with a normal `npm run build` and deploy, then send the `csp` entries to the engineer.

API responses already have an enforced strict policy (`default-src 'none'`). They are data and never load anything, so this has no effect on the pages.

### S3. Add the Cloudflare rate-limiting rule (Free plan: 1 rule)

The Worker already limits sign-in links, registrations and enquiries per email and per address. This rule adds a cheap first barrier at Cloudflare's edge, before the Worker runs (so floods do not use your Workers or D1 quota).

On the Free plan you get **one** rate-limiting rule, it can match on the **path** only, counts **per IP**, over **10 seconds**, and blocks for **10 seconds**. One rule covers all three routes:

1. Cloudflare dashboard → choose **skillmountainacademy.com** → **Security** → **Security rules** (older dashboards: **Security → WAF → Rate limiting rules**) → **Create rule** → **Rate limiting rule**.
2. **Rule name:** `SMA sign-in and forms`.
3. **If incoming requests match…** → click **Edit expression** and paste:
   ```
   (starts_with(http.request.uri.path, "/api/auth/")) or (http.request.uri.path eq "/api/register") or (http.request.uri.path eq "/api/children-enquiry")
   ```
   (Your prompt said `/api/app/auth/*`; the sign-in routes are actually at `/api/auth/*`, which is what this rule covers.) If the editor refuses `starts_with` on your plan, use the builder instead: Field **URI Path**, Operator **starts with**, Value `/api/auth/`, then **Or** → **URI Path** **equals** `/api/register`, **Or** → **URI Path** **equals** `/api/children-enquiry`.
4. **With the same characteristics:** IP (the only choice on Free).
5. **When rate exceeds:** Requests `20`, Period `10 seconds`. (20 is generous on purpose: many Nigerian mobile users share one IP address through their network operator, and dashboards call `/api/auth/activity` in the background.)
6. **Then take action:** **Block**. **Duration:** `10 seconds`.
7. **Deploy**.
8. Check it: Security → **Events** should show the rule. To test without locking yourself out, from a terminal run 25 quick requests and confirm the last ones answer 429:
   ```
   for i in $(seq 1 25); do curl -s -o /dev/null -w "%{http_code}\n" -X POST https://skillmountainacademy.com/api/children-enquiry -H "content-type: application/json" -d '{}'; done
   ```
   The first ones answer 400 (empty form) and the last ones 429. Wait 10 seconds and it works again.
9. If real users report "Too many requests", raise the number in step 5 to 40.

A second rule (for example for `/api/app/*`) needs the Pro plan; it is not needed now.

### S4. Data retention is now on

These periods now run every morning at 05:00 UTC, and the Privacy Policy (section 6) states the same:

| Records | Deleted after |
|---|---|
| Messages between students and instructors | 2 years |
| Student AI study-assistant conversations | 1 year |
| Dashboard notifications | 1 year |
| Contact records (students and guardians) | 2 years |
| Technical error records | 90 days |
| Security audit log | 3 years (the database refuses to delete anything younger than 1 year) |

1. **Before the first deploy, make sure a backup exists** you can return to: yesterday's daily R2 backup must show **success** in Admin → Security and audit → Backups and alerts (section R). D1 Time Travel also keeps 7 days on the Free plan.
2. After deploy, open **Admin → Security and audit → Data retention**. Each row above should say **On** with the period shown. **If you saved retention settings before** (for example you switched the error log on or off), your saved choice still wins: set each row to the table above and save. The audit-log row needs your authenticator code.
3. The day after, the **Last run** line shows how many records were deleted. Each run deletes at most 500 per category, so a large first backlog clears over a few days (it is flagged, not an error).
4. If you ever change a period here, update section 6 of the Privacy Policy (`lib/legal.ts`) to match and the "Last updated" date (`PRIVACY_UPDATED`).

### S5. Exchange rates

Twice a day the Worker fetches new rates. A new rate that moves **more than 15%** from the stored one is now refused: the old rate stays and Admin → **Security and audit** → **Recent errors** shows an entry with route **`fx`** (for example "USD moved 40.0% … Kept the stored rates").

- One `fx` entry is usually a bad feed; the next fetch normally succeeds.
- **If the naira really did move that much** (a devaluation), the rate stays stuck and the `fx` entry repeats every 12 hours. Check the real rate (for example on the Central Bank of Nigeria website). If it is real, clear the stored rate so the next fetch is accepted:
  ```
  npx wrangler kv key delete --binding KV "fx:NGN" --remote
  ```
  Then wait for the next 05:00 or 17:00 UTC run (or open any page: the first visitor fetches rates again).
- `GET /api/app/admin/pricing/diagnostics` (signed in as a finance administrator) shows the rate's source and age. Pound and euro prices stop showing when the rate is older than your approved maximum age (exchange-rate policy), so a stuck rate cannot be used for long.

### S6. Uploads

No action. Every upload is checked by its real contents (a renamed file is refused with a message saying so) and each type has its own size cap: text files (txt, md, csv) 5 MB, images 10 MB, documents, spreadsheets, presentations, PDFs and zip files 25 MB. Profile photos stay at 3 MB and recruitment documents at 10 MB.

**Secrets:** none new. **Database:** no migration.

---

## T. Prompt 06: programme data (4 Dec 2026)

Decisions used (the prompt's defaults): the programme catalogue is **edited in Admin**, and of the website wording only the **FAQ and the admissions steps** are editable. No new secret.

### T1. Apply migration 0021, then deploy

1. **Apply migration `0021_catalogue_was_price.sql`** with the gated procedure (section P2, or `docs/SMA_STAGE_3A_PRODUCTION_MIGRATION_CHECKLIST.md`). It only adds one empty column (`programme_drafts.was_kobo`, the crossed-out price on a draft) and copies existing crossed-out prices onto open drafts. Check first:
   ```
   npx wrangler d1 migrations list skillmountainacademy-db --remote
   ```
   0020 must already be applied (section R).
2. **Deploy** (section P1.4):
   ```
   npm ci
   npm run build
   npm run lint
   npm test
   npx wrangler deploy
   ```
   The build reads the published catalogue and the saved FAQ and steps from the live site before it builds. In the build output look for `catalogue export: N published programmes` and `site content export: …`. If either says "using the current file", the site could not be reached and the pages keep the last exported copy.
3. **Check it:**
   - Open `https://skillmountainacademy.com/programmes`. It must land on the programme list (`/programmes/`), not the home page.
   - On any programme page, choose **View page source** (Ctrl+U) and search for `₦`. The tuition must be in the source, with no `…`. The cards on the home page and on /programmes/ also show the tuition.
   - From outside Nigeria (or with a VPN), the naira tuition stays and the amount for your country appears underneath.

### T2. Changing a price, a duration or programme text

1. Admin → **Programmes** → Catalogue → open the programme → **Edit draft**. You can change the name, local tuition (₦), crossed-out price, international tuition (USD), training and internship months, level, who it is for, short and full description, learning outcomes and curriculum. The preview on the right shows the card with the price. Academic and Super Administrators can edit drafts.
2. **Publish** (owner, or a Super Administrator you have authorised, with the authenticator code). From that moment, quotes, registrations and Paystack charges use the new price.
3. **Deploy again** (T1 step 2) so the public pages and their static prices show the new values. Until then the pages show the old figure in the HTML, and the live quote on the programme page shows the new one.
4. **Apps Script:** the updated `docs/google-sheet-script.gs` reads live prices from the website. Paste it into the Google Sheet's Apps Script **once** (Extensions → Apps Script → paste → Save → Deploy → Manage deployments → Edit → New version), and accept the new permission ("connect to an external service"). After a price change, also refresh its fallback list:
   ```
   npm run sheet:fees
   ```
   Paste the printed `var FEES = {…};` block over the old one in the Apps Script and in `docs/google-sheet-script.gs`. `npm test` fails until the two match the published catalogue, so this cannot be forgotten.

### T3. Editing the FAQ and the admissions steps

1. Admin → **Website content** → **FAQ: Before you apply** or **Admissions steps**. Edit the text, add or remove questions and steps, and check the preview. **Save**.
2. The text must be plain (no HTML or links), within the length limits, and must not promise jobs, placement, guarantees or income. The form tells you what to fix.
3. **Restore the original** puts back the text the site launched with.
4. The admissions assistant uses the saved FAQ straight away. The public pages show it after the next deployment (T1 step 2).
5. Every save is in Admin → Security and audit → Audit log (`site_content.update`), listing what changed and who changed it. The last 10 previous versions are kept in the database (`app_settings` keys `site_content.history.faq` and `site_content.history.admission_steps`).

### T4. Who can do what

| | Edit drafts, FAQ, steps | Publish prices and programmes |
|---|---|---|
| Owner | yes | yes (authenticator code) |
| Super Administrator | yes | only if you tick "Allow Super Administrators to publish…" in Admin → Programmes → Catalogue, with the code |
| Academic Administrator | yes | no |
| Reporting | read only | no |
| Admissions, Finance, Faculty, Support | no | no |

### T5. Fresh database only

`lib/config.ts` (programmes and FAQ) and `lib/site-copy.ts` (admissions steps) are now only the starting copy for a brand-new database or a build that cannot reach the site. Do not edit prices there to change the website. Use Admin.

### T6. Crossed-out ("was") prices: keep evidence

Nigeria's Federal Competition and Consumer Protection Act (FCCPA 2018) treats misleading price claims as an offence, and a crossed-out price is a claim that the programme was really sold at that price.

- **Cloud Engineering ₦700,000:** it is **not shown on the site today**. You decided on 20 Nov 2026 to show no crossed-out price, and migration 0011 cleared it from the database. This prompt changed nothing there. If you want it shown again, set **Crossed-out price** to 700000 on Cloud Engineering in Admin → Programmes and publish. Do this only if you can prove it was charged.
- **Before you show any crossed-out price, keep evidence** that students really paid it, for a reasonable period before the reduction. Keep Paystack transaction exports or bank statements showing payments at that amount, with dates, plus the dated website page or flyer that showed the price. Store them in a folder named `price-evidence/<programme>/`, outside the website repository. Keep them at least 6 years (the accounting records period), and for as long as the crossed-out price is shown.
- If you cannot show that evidence, leave the crossed-out price empty.
- Every crossed-out price change is in the audit log (`catalogue.price_change`, price `ngn_was`) with the old and new values and who made it.

**Secrets:** none new. **Database:** migration `0021_catalogue_was_price.sql` (additive).

---

## U. Prompt 07: design consistency (4 Dec 2026)

There is no secret, migration or setting to change. This is a visual update only.

1. **Look at the before/after screenshots** in `sma-prompt07-screenshots.zip`. The `compare/` folder puts them side by side: home, a programme page, checkout and the three dashboard homes at 390, 768 and 1440 px, plus the bottom of each page on a phone. The biggest visible change is in the dashboards: cards have smaller corners and buttons are now pill-shaped, like on the public site. If you would rather keep any of it as it was, say which and it can be reversed on its own. Every edit is listed in `docs/upgrade/PROMPT07-DESIGN-CHANGES.md`.
2. **Deploy** when you are happy (section P1.4):
   ```
   npm ci
   npm run build
   npm run lint
   npm test
   npx wrangler deploy
   ```
3. **Check on your phone** after the deploy:
   - Scroll to the bottom of any page. The **Ask Admissions** button must not cover the "Terms · Privacy · …" links.
   - Open `/children/` and scroll through the form. The button moves out of the way while a field or the send button is underneath it.
   - Open a programme and go to checkout. There is no Ask Admissions button there.
4. **Optional, accessibility spot check.** In Chrome, open any page → right-click → **Inspect** → **Lighthouse** → tick **Accessibility** → **Analyze page load**. "Background and foreground colours have a sufficient contrast ratio" should pass. Lighthouse cannot see behind images; text over photos was not part of this change.

---

## V. Prompt 08: public content (4 Dec 2026)

### V1. Upload the curriculum PDFs

1. Put the PDFs in the folder `public/curricula/`. Create the folder if it does not exist. Use exactly these names: `graphics.pdf`, `uiux.pdf`, `webdev.pdf`, `marketing.pdf`, `cybersecurity.pdf`, `cloud.pdf`, `devops.pdf`, `cloud-devops.pdf`, `ai-automation.pdf`.
2. Optional but recommended: give each PDF **bookmarks** (an outline) for its main sections. Most PDF exporters have a "create bookmarks from headings" option. The programme page's "What you'll learn" list then uses those headings.
3. Check which are still missing:
   ```
   npm run curricula:check
   ```
   Each programme shows ✓ (found) or ✗ (missing, with the exact file name).
4. Rebuild and deploy:
   ```
   npm run build
   npm test
   npx wrangler deploy
   ```
   "View curriculum" now opens the PDF in a new tab for every programme that has one. The others keep the built-in outline.
5. Keep each PDF reasonably small (under about 5 MB) so it opens quickly on a phone. Cloudflare serves files up to 25 MB.

### V2. AI Automation photo (optional)

To replace the Academy photo on the AI Automation card and page, send the photo in a chat (landscape, at least 1600 px wide, with rights to use it). It will be converted to WebP, added as `assets/photos/photo-ai-automation.webp`, and its credit recorded in `docs/IMAGE-LICENSES.md`.

### V3. Check the external links once

These could not be opened from the build environment. Click each from the site's footer on your phone:
- Facebook `facebook.com/skillmountainacademy`
- Instagram `instagram.com/skillmountainacademy`
- LinkedIn `linkedin.com/company/skill-mountain-academy`
- TikTok `tiktok.com/@skillmountainacademy`
- X `x.com/skillmountain_`
- the WhatsApp partnership link on the home page

If one is wrong, send the correct address.

### V4. Children's package

While `FLAGS.CHILDREN_ENABLED` is `false` in `lib/config.ts`, the page and the confirmation email say "Register your interest". When you are ready to open places:
1. set the ages, programmes and prices in `CHILDREN` (same file);
2. set `CHILDREN_ENABLED: true`;
3. rebuild and deploy.

The enquiry wording then returns automatically.

---

## W. Prompt 09: admissions and payments (4 Dec 2026)

Decisions used (the prompt's defaults): abandoned orders get a reminder at day 7 and expire at day 14; overdue parts: reminder at +3 days, dashboard banner at +7, learning content paused at +14 until paid, with an extension Finance can grant; no review step. To change a number later, tell me: they are in one file, `src/server/payment-policy.ts`.

### W1. Apply migration 0022, then deploy

1. **Apply migration `0022_payment_operations.sql`** with the gated procedure (section P2, or `docs/SMA_STAGE_3A_PRODUCTION_MIGRATION_CHECKLIST.md`). It only adds one table (`payment_exceptions`) and empty columns; no existing value changes. Check first:
   ```
   npx wrangler d1 migrations list skillmountainacademy-db --remote
   ```
   0021 must already be applied (section T1).
2. **Deploy** (section P1.4):
   ```
   npm ci
   npm run build
   npm run lint
   npm test
   npx wrangler deploy
   ```
   The deploy gate refuses to deploy until the database is at 0022.
3. **Check it:** sign in as a Finance administrator. Admin > Payments shows **Exceptions** and **Reconciliation**; Admin > Admissions shows **Children's enquiries** (as an Admissions or Super Administrator).

### W2. Make sure the right people get "Payment needs review" emails

Every active administrator whose group is **Finance** or **Super Administrator** is emailed when a payment needs review (if there is none, `ADMIN_EMAIL` gets it).
1. Admin > Security and audit > All accounts (role filter "Administrators"): check each finance person has the administrator group **Finance** and status active.
2. Matching and refunding need **two-step sign-in** (authenticator code). Each finance person turns it on under Security, then signs out and in again with the code.

### W3. Daily work for Finance

- **Exceptions** (Admin > Payments > Exceptions), as emails arrive:
  - money for the right person under a wrong or missing reference → **Match** (order reference, part, reason). If the money covers the part in naira, it is recorded and the learner gets the normal admission or receipt email. If not (short or another currency), it is only linked: collect the balance, then use "Record bank transfer" on the order;
  - refunded in the Paystack dashboard or by bank → **Mark refunded** with the refund reference;
  - a Paystack test or something not real → **Dismiss** with a reason.
- **Bank transfers** (Admin > Payments > Reconciliation > Bank statement): export the statement from your bank as **CSV** (not PDF or Excel): in most Nigerian banks' internet banking, Account statement → choose dates → download "CSV" (or open the Excel file and "Save as CSV"). The file needs a heading row with a date column and a Credit (or Amount) column. Choose the file: it is read on your computer and never uploaded. Each credit shows suggested orders (high confidence = the order reference and the exact amount are both in the line). Confirm each one with **Record bank transfer**. A credit with no match: check the narration with the learner, then record it on their order. Nothing is recorded until you confirm.
- **Month end:** Reconciliation → choose the month → **Export CSV** (needs the authenticator code; the file downloads from the browser). Compare "Received" with the Paystack settlement report and the bank statement.

### W4. Extensions (learners who need more time)

Admin > Payments > Orders → the order → **Extend part N** → new date (after today, at most 60 days ahead) and the reason (for example "agreed by phone on 4 Dec"). Reminders, the banner and the pause then count from the new date, and paused content opens again at once. Agree it with the learner first; it is recorded in the audit log.

### W5. Retire the legacy Google Sheet checkout (after Paystack is live)

Do this only after section P (Paystack live keys) is done and one real live payment has worked on the website.
1. Once `PAYSTACK_SECRET_KEY` is a live key (`sk_live_…`) and deployed, the website already stops asking the Sheet to send emails (it sends only a log row). Nothing to do for that part.
2. Open the Google Sheet → Extensions → Apps Script. Paste the new `docs/google-sheet-script.gs` from this ZIP over the old code.
3. Near the top, change `var LEGACY_CHECKOUT = true;` to `var LEGACY_CHECKOUT = false;`. Save.
4. Deploy → Manage deployments → the existing web app → Edit (pencil) → Version: **New version** → Deploy. Keep the same URL (the website's `SHEET_WEBHOOK_URL` does not change).
5. In the editor choose the function **setup** and click Run. It removes the 5-minute Paystack timer and the PAID-column trigger.
6. Project Settings (gear) → Script properties → delete **PAYSTACK_SECRET**.
7. Check: register on the website with a test learner (bank transfer). A row appears in the Sheet, and the learner receives only the website's email (one email, not two).

### W6. Terms of service changed (lawyer review)

Section 6A of the terms now says reminders come 3 days before and 3 days after a due date, and that learning content is paused when a payment is more than 2 weeks late, until it is paid (extensions by agreement). `TERMS_VERSION` is now **2026-12a** ("Last updated 4 December 2026"). Ask your lawyer to review section 6A before deploying; new registrations accept the new version. Earlier learners agreed to the previous text: if you want the pause to apply to them, tell them by email first.

### W7. What is not paused

Live-session join links stay open when content is paused (only lessons, materials and resource files, and the Revision Assistant are paused). Tell me if you want live sessions paused too.

### W8. Decision needed before Recruitment v2 Stage B: Worker size budget

The tests keep the minified Worker under an internal budget of 512 KiB (your decision D-UI6). After this prompt it is **511.2 KiB**: no room left. This is not a Cloudflare limit: Cloudflare checks only the uncompressed upload, against 64 MiB on every plan including Free (`docs/upgrade/LIMITS.md`), and the Worker is far below that. Recruitment v2 adds about 20 to 40 KiB. Reply with one of:
- raise the internal budget to **640 KiB** (recommended; still far under the Free plan limit), or
- keep 512 KiB, and I trim or split features to fit (slower, and some wording gets shorter).

**Secrets:** none new. **Database:** migration `0022_payment_operations.sql` (additive). **Scheduled job:** a new 06:00 UTC slot (07:00 Lagos) for the reminders and expiry; no change to `wrangler.jsonc`.

## X. Careers go-live: 21 instructor vacancies (5 Dec 2026)

What this release does: publishes the 21 instructor vacancies with their assessments (migrations `0023_recruitment_live.sql` and `0024_instructor_vacancies.sql`), gives `/career/` its own header and footer, and turns on recruitment emails to applicants. Details: HANDOVER, section "Careers go-live". Refunds (Prompt 10) are **not** in this release.

All commands are for **Windows Command Prompt** (cmd.exe), run in the project folder. Type them one line at a time.

### X0. Before you start

1. Unzip this ZIP over a clean copy of your project (or a new folder), then:
   ```
   npm ci
   npm run lint
   npm test
   npm run build
   ```
   All four must finish without errors (`npm test` takes about 15 minutes). If you changed files in your own copy, re-apply those changes first and run these again.
2. Check where production is now (read-only):
   ```
   npx wrangler d1 migrations list skillmountainacademy-db --remote
   npx wrangler d1 execute skillmountainacademy-db --remote --command "SELECT status, COUNT(*) AS n, MIN(closes_at) AS first_close FROM vacancies GROUP BY status"
   ```
   Expected: the list shows `0023_recruitment_live.sql` and `0024_instructor_vacancies.sql` as pending (and nothing else pending); the second command returns **no rows** (this is why no vacancies show).

### X1. Time Travel bookmark (your undo point)

```
npx wrangler d1 time-travel info skillmountainacademy-db
```
Copy the **bookmark** it prints into a note with today's date and time. To undo the database to this moment (only if something goes badly wrong, and it also removes anything written after it):
```
npx wrangler d1 time-travel restore skillmountainacademy-db --bookmark=PASTE-BOOKMARK-HERE
```

### X2. Apply the migrations (gated route)

Set these once in the same Command Prompt window:
```
set SMA_ACCOUNT_ID=7d15b62fcb8a05a5611535061b690162
set SMA_DB_UUID=36fb8bde-5fbf-4b6e-9074-cb92775d0e7a
```
Then (replace the angle-bracket parts with your backup key files and the file names the commands print):
```
npm run db:state -- --remote --owner-approved --account-id "%SMA_ACCOUNT_ID%" --database-uuid "%SMA_DB_UUID%" --out backups/prod-state.json
npm run db:backup -- --remote --owner-approved --account-id "%SMA_ACCOUNT_ID%" --database-uuid "%SMA_DB_UUID%" --encrypt-for "<your backup public key .pem>"
npm run db:restore:verify -- "<the .sql.enc file from db:backup>" --key "<your backup private key .pem>"
npm run db:preflight -- --state backups/prod-state.json --backup "<the .sql.enc file>"
npm run db:rehearse -- "<the .sql.enc file>" --key "<your backup private key .pem>"
npm run db:migrate -- --preflight "<the preflight record it printed>" --rehearsal "<the .sql.enc file>.rehearsal.json" --approved-account-id "%SMA_ACCOUNT_ID%" --approved-database-uuid "%SMA_DB_UUID%" --confirm-database skillmountainacademy-db --approved-by "Ebuka Pascal Solomon"
```
- `db:rehearse` prints `REVIEW data changed in 0024_instructor_vacancies.sql`: expected (it adds the vacancies). The review is already recorded with your approval in `db/migration-reviews.json`.
- The last command is a dry run. When it says "All gates passed", run the **same line again with ` --execute` added at the end**.

**Fallback** (only if the gated route cannot run, for example no backup key on this computer; you still have the Time Travel bookmark from X1):
```
npx wrangler d1 migrations apply skillmountainacademy-db --remote
```
Answer **y**. It applies 0023 and 0024 only.

Check:
```
npx wrangler d1 migrations list skillmountainacademy-db --remote
npx wrangler d1 execute skillmountainacademy-db --remote --command "SELECT status, COUNT(*) AS n, MIN(closes_at) AS first_close FROM vacancies GROUP BY status"
```
Expected: nothing pending; one row `published | 21 | 2027-01-31T22:59:59.000Z`. The site keeps working while the old Worker is still live (the changes only add columns and rows), but deploy straight away.

### X3. Commit

```
git add -A
git commit -m "Careers go-live: 21 instructor vacancies, standalone careers layout, live applicant journey"
git rev-parse HEAD
```
Copy the 40-character code that `git rev-parse HEAD` prints. (Optional: `git tag v2026.12.05-2` and `git push --follow-tags`.)

### X4. Deploy

```
set RELEASE_TAG=v2026.12.05-2
set COMMIT_SHA=PASTE-THE-40-CHARACTER-CODE
set "APPROVER=Ebuka Pascal Solomon"
set APPROVED_ACCOUNT_ID=7d15b62fcb8a05a5611535061b690162
set APPROVED_D1_UUID=36fb8bde-5fbf-4b6e-9074-cb92775d0e7a
set APPROVED_KV_ID=2fe87bb433774953a671a2389a7e875c
set CSP_MODE=report
set R2_APPROVED=true
npm run build
npm run deploy
```
The deploy gate refuses if the database is not at 0024 or any value above is wrong; read its message, fix that one thing and run `npm run deploy` again. No new secrets are needed. (Optional: `npx wrangler secret put RECRUITMENT_EMAIL` only if the recruitment inbox should be an address other than admission@skillmountainacademy.com.)

### X5. Check it live

1. Open `https://skillmountainacademy.com/api/status`. Under `schema`: `"expected": "0024_instructor_vacancies.sql"`, `"applied": "0024_instructor_vacancies.sql"`, `"status": "compatible"`.
2. Open `https://skillmountainacademy.com/career/` (use a private window to avoid an old cached page): **21 vacancies**, filters by school work, the header shows only the logo (not clickable) and "Track my application", the footer shows only the copyright, the privacy notice and the recruitment email. No Ask Admissions button.
3. Open `https://skillmountainacademy.com/` : the main site header, menu and Apply button are unchanged.
4. **Test application** (use an email address you control, for example a Gmail address that is not your staff address):
   - Choose any vacancy → Apply → enter the email → open the link in the email.
   - Fill in the profile and the Teaching step, upload a small PDF as the CV, accept the statements, Submit. You see a reference number; the email arrives with the reference and a "Track my application" link; admission@ receives "New application: …".
   - Start the assessment. Answer a written question, then "Start the objective test" (20-minute timer), answer a few, then Submit. admission@ receives "Assessment submitted: …".
   - Within a few minutes, Admin → Recruitment → Vacancies → that vacancy → "Ranking (decision support)" shows it (or under "awaiting review" if the AI could not score; that is the safe fallback). Open the application and download the CV.
5. **Remove the test application** (scores and history are append-only by design, so the record is closed and anonymised rather than deleted):
   - In the tracking page (`/career/apply/`), open the application → **Withdraw** (or, as Owner, Admin → Recruitment → the application → move it to **Closed** with the reason "Go-live test").
   - Admin → Recruitment → the application → **Retention: anonymise this applicant** → reason "Go-live test" → confirm with your authenticator code. This removes the name, email, answers and the uploaded files from storage.
   - A closed application no longer counts as a live candidate.

### X6. Things to keep in mind

- Each application uses about 10 Workers AI calls; the daily cap of 150 calls scores about 15 applications a day inside the free allowance. Busier days wait until the next day. Change the cap in Admin → Recruitment → Access and settings (do not go above about 500 without asking me).
- Vacancies close automatically at 23:59 Lagos time on 31 January 2027. To change an advert, pause it, edit, publish. To change an assessment, create a new version: it applies to new applications only.
- Ask your lawyer to review `/career/privacy/`. Anonymising applicants after 12 months is a manual task for you (X5 shows how).


## Y. Prompt 11: teaching sessions + recruitment schema repair (5 Dec 2026)

**Urgent part first.** Production ran the first version of `0019_recruitment.sql` (3 Dec), not the revised one (4 Dec): D1 never re-runs a migration whose name it has recorded. Your hand-made `0023_zz_vacancy_columns.sql` restored two columns; the rest is restored by `0026_recruitment_schema_repair.sql`. Until it is applied, **starting an application on /career/ fails** (the Worker writes columns production does not have), and archiving or duplicating vacancies, the offer and information-requested stages, extra time, interview questions, appeals and held emails fail too. Details: HANDOVER, "Prompt 11", section "Recruitment schema repair".

This release applies **0025_teaching_sessions.sql** and **0026_recruitment_schema_repair.sql**. It assumes the careers release is live (0023, your 0023_zz and 0024 applied). No new secrets.

All commands are for Windows Command Prompt, in the project folder.

### Y1. Prepare and confirm

1. Unzip over a clean copy of the project. If your own copy of `migrations/0023_zz_vacancy_columns.sql` differs from the one in this ZIP, put yours back (same name). Then:
   ```
   npm ci
   npm run lint
   npm test
   npm run build
   ```
2. Read-only checks:
   ```
   npx wrangler d1 migrations list skillmountainacademy-db --remote
   npx wrangler d1 execute skillmountainacademy-db --remote --command "SELECT name FROM pragma_table_info('applications') WHERE name IN ('years_experience','extra_minutes')"
   npx wrangler d1 execute skillmountainacademy-db --remote --command "SELECT (SELECT COUNT(*) FROM vacancies) AS vacancies, (SELECT COUNT(*) FROM applications) AS applications, (SELECT COUNT(*) FROM recruitment_outbox) AS emails"
   ```
   Expected: pending `0025_teaching_sessions.sql` and `0026_recruitment_schema_repair.sql` only; the second command returns **no rows** (the missing columns); note the three numbers from the third: they must be the same after Y3.
3. Approve 0026. It rebuilds three tables (vacancies, applications, recruitment_outbox) to widen their status lists: every row is copied to a holding table, the table is recreated and the rows are copied back with the same ids; if anything fails D1 rolls the whole file back. If you approve, open `db/migration-reviews.json` in Notepad, find `"0026_recruitment_schema_repair.sql"`, change `"ownerApproved": false` to `"ownerApproved": true`, and save. (The gated route refuses 0026 until you do.)

### Y2. Undo point

```
npx wrangler d1 time-travel info skillmountainacademy-db
```
Note the bookmark. To return the database to that moment (removes anything written after it): `npx wrangler d1 time-travel restore skillmountainacademy-db --bookmark=PASTE-BOOKMARK-HERE`.

### Y3. Apply 0025 and 0026

Gated route, exactly as in **X2** (db:state, db:backup, db:restore:verify, db:preflight, db:rehearse, db:migrate dry run, then the same line with `--execute`).
- `db:rehearse` reports `REVIEW` and `DESTRUCTIVE` (DROP TABLE) for 0026: expected; the rehearsal on your backup copy must still end with every table's rows kept.
- If `db:preflight` says *the database differs from what its applied migrations produce* and names only `table:vacancies`, your 0023_zz is worded differently from the copy here: put your own file back (Y1 step 1) and run db:preflight again. If it names anything else, stop and send me the message.

Fallback (only if the gated route cannot run; you have the bookmark from Y2):
```
npx wrangler d1 migrations apply skillmountainacademy-db --remote
```
Then repeat the checks from Y1 step 2: no migrations pending; the second command now returns **two rows**; the three numbers are unchanged.

### Y4. Commit and deploy

```
git add -A
git commit -m "Prompt 11: teaching sessions; recruitment schema repair (0026)"
git rev-parse HEAD
set RELEASE_TAG=v2026.12.05-3
set COMMIT_SHA=PASTE-THE-40-CHARACTER-CODE
set "APPROVER=Ebuka Pascal Solomon"
set APPROVED_ACCOUNT_ID=7d15b62fcb8a05a5611535061b690162
set APPROVED_D1_UUID=36fb8bde-5fbf-4b6e-9074-cb92775d0e7a
set APPROVED_KV_ID=2fe87bb433774953a671a2389a7e875c
set CSP_MODE=report
set R2_APPROVED=true
npm run build
npm run deploy
```
(If `v2026.12.05-3` is already used, take the next number.)

### Y5. Check it live

- `https://skillmountainacademy.com/api/status`: `expected` and `applied` are both `0026_recruitment_schema_repair.sql`, status `compatible`.
- **Careers:** start a test application on `/career/` with an email you control, up to the CV upload and Submit (OWNER-CHECKLIST X5 step 4), then remove it as in X5 step 5. Admin > Recruitment: open any vacancy > **Duplicate as a new draft**; on the copy press **Close**, then **Archive**; it appears under "Archived" (it was never public).
- **Meet:** ask each instructor to open Profile > Google Meet settings and press **Save link** with their own Meet room: every class then has it, and new classes get it automatically.
- **Holidays:** Admin > Attendance > Academy holidays: add the holidays you want (for example 25 and 26 December, 1 January). Each one cancels that day's classes and emails the students and instructors affected; check the "classes cancelled" count.
- **Session notes:** instructor: Class Sessions > a past class > Session notes > write a summary, tick "Share", Save. The student sees it under Calendar and gets an email.
- **Instructor email:** Messages > Email your students > send a short test to one student.
- Note: pausing, completing or withdrawing an enrolment now cancels its future classes and emails the student and instructor. Setting it back to active restores them.

### Y6. Staging or local copies

A database that ran the **revised** 0019 (a local test database, or staging if you applied the 4 Dec code there) cannot take 0023_zz or 0026 (the columns already exist). Recreate such a database from scratch rather than migrating it. Production is the only database this affects in practice.


## Z. Prompt 12: assessment model (5 Dec 2026)

This ZIP **includes Prompt 11** (section Y: 0025 and the recruitment repair 0026). If you have not deployed Prompt 11 yet, do section Y's steps Y1 to Y3 first (including approving 0026), then continue here; the migration step then applies 0025, 0026 and 0027 together. No new secrets. No paid services.

All commands are for Windows Command Prompt, in the project folder.

1. Unzip over a clean copy of the project, then:
   ```
   npm ci
   npm run lint
   npm test
   npm run build
   ```
2. Check what is pending (read-only):
   ```
   npx wrangler d1 migrations list skillmountainacademy-db --remote
   ```
   Expected: `0027_assessment_model.sql` (plus 0025 and 0026 if Prompt 11 is not deployed yet).
3. Undo point: `npx wrangler d1 time-travel info skillmountainacademy-db` and note the bookmark.
4. Apply the migrations by the gated route, exactly as in **X2** (db:state, db:backup, db:restore:verify, db:preflight, db:rehearse, db:migrate dry run, then the same line with `--execute`). 0027 only adds tables and columns: no review entry is needed. Fallback (only if the gated route cannot run): `npx wrangler d1 migrations apply skillmountainacademy-db --remote`.
5. Commit and deploy:
   ```
   git add -A
   git commit -m "Prompt 12: assessment model (group work, exams, question bank, weights, resits)"
   git rev-parse HEAD
   set RELEASE_TAG=v2026.12.05-4
   set COMMIT_SHA=PASTE-THE-40-CHARACTER-CODE
   set "APPROVER=Ebuka Pascal Solomon"
   set APPROVED_ACCOUNT_ID=7d15b62fcb8a05a5611535061b690162
   set APPROVED_D1_UUID=36fb8bde-5fbf-4b6e-9074-cb92775d0e7a
   set APPROVED_KV_ID=2fe87bb433774953a671a2389a7e875c
   set CSP_MODE=report
   set R2_APPROVED=true
   npm run build
   npm run deploy
   ```
   (Use `v2026.12.05-3` if Prompt 11 was not deployed separately; if a tag is already used, take the next number.)
6. Check:
   - `https://skillmountainacademy.com/api/status`: `expected` and `applied` are both `0027_assessment_model.sql`.
   - Admin > Assessments > **Assessment weights** shows 20 / 30 / 20 / 30 (your decision). Change them only if you decide differently; they must total 100.
   - Ask one instructor to add three questions to their programme's **Question bank**, then **Set work for a whole group**: type Weekly test, a closing date tomorrow, one random selection of 2 questions. Each of their active students gets an email and the test under Assessments.
   - A student opens it, presses Start, answers and submits: the result appears at once (objective questions), and under Assessments > Exam calendar > Past.
   - To allow a resit (administrators with the academic area): Admin > Assessments > Work set for groups > open the set > **Allow a resit** next to the student > give the reason and a closing date. It is recorded in the audit log.
7. Tell instructors: work for a whole group is now set once (Assessments > Set work for a whole group). Exams need a time limit; students get one attempt; resits come from an administrator.


## AA. Prompt 13: grades and records (5 Dec 2026)

This ZIP **includes Prompts 11 and 12** (sections Y and Z). If they are not deployed yet, do Y1 to Y3 first (including approving 0026); the migration step then applies everything pending together. No new secrets.

All commands are for Windows Command Prompt, in the project folder.

1. Unzip over a clean copy of the project, then:
   ```
   npm ci
   npm run lint
   npm test
   npm run build
   ```
2. Read-only check: `npx wrangler d1 migrations list skillmountainacademy-db --remote`. Expected pending: `0028_grades_records.sql` (and 0025 to 0027 if not deployed yet).
3. Undo point: `npx wrangler d1 time-travel info skillmountainacademy-db` and note the bookmark.
4. Apply by the gated route exactly as in **X2** (0028 only adds a table, two triggers and columns: no review entry needed). Fallback: `npx wrangler d1 migrations apply skillmountainacademy-db --remote`.
5. Commit and deploy:
   ```
   git add -A
   git commit -m "Prompt 13: grades and records (scale, transcript PDF, grade book, corrections, completion rules)"
   git rev-parse HEAD
   set RELEASE_TAG=v2026.12.05-5
   set COMMIT_SHA=PASTE-THE-40-CHARACTER-CODE
   set "APPROVER=Ebuka Pascal Solomon"
   set APPROVED_ACCOUNT_ID=7d15b62fcb8a05a5611535061b690162
   set APPROVED_D1_UUID=36fb8bde-5fbf-4b6e-9074-cb92775d0e7a
   set APPROVED_KV_ID=2fe87bb433774953a671a2389a7e875c
   set CSP_MODE=report
   set R2_APPROVED=true
   npm run build
   npm run deploy
   ```
   (Use the next free tag number if `-5` is taken, or the earlier one if several prompts go out together.)
6. Check:
   - `https://skillmountainacademy.com/api/status`: `expected` and `applied` are both `0028_grades_records.sql`.
   - Admin > Academic records > **Grading scale and completion rules** shows A 70, B 60, C 50, D 45, F 0, pass 50; completion 50% grade, 75% attendance, internship and fees ticked. Change only if you decide differently.
   - Sign in as a student (or ask one): My Programme > My academic record > **Download transcript (PDF)** opens a PDF.
   - Instructor: **Grade Book** tab > Export CSV opens in Excel or Google Sheets.
7. **Before marking anyone "completed" from now on:** the platform checks the rules. For students already finished under earlier arrangements (no linked payment record, internship not recorded), mark the internship complete where it is, then use "Mark completed with an exception" with the reason (for example "Completed before the Prompt 13 rules; fees settled offline, receipt 1234"). Every exception is in the audit log.
8. Optional: ask your lawyer whether the transcript wording (it is a record, not a certificate, and makes no employment promise) suits how you will use it.
