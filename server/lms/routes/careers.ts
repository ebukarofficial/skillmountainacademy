// Public careers and the applicant's own application (Phases B and C; assessment taking, Phase D).
//   GET  /api/careers/vacancies?q&department&type&arrangement&level   published vacancies inside their dates only
//   GET  /api/careers/vacancies/:slug                                  one open vacancy (no assessment questions)
//   GET  /api/careers/programmes                                       teaching specialisations, from the catalogue
//   POST /api/careers/link {email, turnstileToken}                     emails a single-use link (same answer for any address)
//   POST /api/careers/verify {token} | POST /api/careers/logout        the applicant's own short session
//   /api/careers/me/...                                                the applicant's OWN records only
// Applicants are not users (D-R2): no account, no access to anything else. They never see scores, rankings or notes.
import { siteUrl } from "../../env";
import { ApiError, clientIp, getCookie, nowIso, sha256 } from "../../http";
import { button, esc, letter, notice, sendEmail, table } from "../../email";
import { verifyTurnstile } from "../../turnstile";
import { Checker, EMAIL_RE, text } from "../../validate";
import { Repo } from "../../repo";
import { ok, publicRoute, parseJsonCol, notFound } from "../api";
import { audit } from "../data/users";
import { b64u } from "./auth";
import { readCapped } from "./coursework";
import { checkContent, checkUpload, tooLarge } from "../upload-rules";
import { notify } from "../notify";
import {
  activeAssessment, addDocument, addOutbox, addReview, addSession, addToken, applicantByEmail, applicationsOf, attemptFor, catalogueOptions, closeAttempt, consumeToken, createApplicant,
  createApplication, createAttempt, deleteDocument, documentsOf, endSession, findApplication, getAssessment, getVacancy, getDocument, itemsOf, moveApplication, ownApplication, programmesOf,
  publicVacancies, responsesOf, reviewsOf, saveAnswers, sessionApplicant, startObjective, setProgrammes, stageHistory, statusBefore, teamOf, updateApplicant, updateApplication, vacancyBySlug, vacancyProgrammes, type Applicant, type Application,
  type AppProgramme, type Attempt, type VacancyRow,
} from "../data/recruitment";
import { APPLICANT_LABEL, isOpen, newRef, openness, type AppStatus } from "../recruitment";
import { recruitmentPolicy, scoreAttempt } from "../recruitment-ai";

const COOKIE = "sma_applicant";
const SESSION_HOURS = 2;
const LINK_MINUTES = 30;
export const RECRUIT_TYPES: Record<string, string> = { pdf: "application/pdf", doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg" };
export const RECRUIT_MAX_MB = 10;
export const MAX_DOCS = 8;
const DOC_KINDS = ["cv", "certificate", "portfolio", "reference", "work_sample"] as const;
const FINAL: string[] = ["withdrawn", "hired", "not_selected", "closed"];
type P = Parameters<Parameters<typeof publicRoute>[2]>[0];

// One message to one applicant, recorded in the outbox. Links are never stored there (the stored copy is redacted).
// Every applicant email is individual and recorded. Status emails are sent only once the Owner has switched recruitment
// emails on (and that kind is not switched off); until then they are recorded as "held". Sign-in links always go out.
export async function tellApplicant(c: Pick<P, "env" | "db">, to: string, appId: string | null, kind: string, subject: string, html: string, stored = html) {
  const policy = await recruitmentPolicy(c.db);
  const allowed = kind === "access_link" || (policy.emailEnabled && policy.notifications[kind] !== false);
  const sent = allowed ? await sendEmail(c.env, { to, subject, html }).catch(() => false) : false;
  await addOutbox(c.db, { id: crypto.randomUUID(), application_id: appId, kind, to_email: to, subject, body_html: stored, status: !allowed ? "held" : sent ? "sent" : "skipped", created_at: nowIso() }).catch(() => undefined);
  return sent;
}
// The recruitment inbox (Owner decision, 5 Dec 2026): told of every submitted application and assessment. Staff mail,
// so it is never "held"; it carries no answers, documents or scores, only what is needed to open the record.
export const recruitmentInbox = (env: { RECRUITMENT_EMAIL?: string }) => (env.RECRUITMENT_EMAIL || "admission@skillmountainacademy.com").trim();
function tellRecruitment(c: Pick<P, "env">, subject: string, rows: [string, string][]) {
  return sendEmail(c.env, { to: recruitmentInbox(c.env), subject, html: notice(subject, `${table(rows.map(([k, v]) => [k, esc(v)]))}<p>Open Admin &gt; Recruitment to review it.</p>${button(`${siteUrl(c.env)}/app/?tab=recruitment`, "Open recruitment")}`, "admin") }).catch(() => false);
}
const card = (v: VacancyRow) => ({ slug: v.slug, title: v.title, department: v.department_name ?? v.school_name ?? null, school: v.school_name ?? null, kind: v.kind, category: v.category, employmentType: v.employment_type, workArrangement: v.work_arrangement,
  location: v.location, experienceLevel: v.experience_level, summary: v.summary, opensAt: v.opens_at, closesAt: v.closes_at, positions: v.positions, availability: openness(v) });

async function applicantOf(c: P): Promise<Applicant> {
  const t = getCookie(c.req, COOKIE);
  const a = t && t.length <= 200 ? await sessionApplicant(c.db, await sha256(`ap|${t}`), nowIso()) : null;
  if (!a) throw new ApiError(401, "applicant_session", "Your secure link has expired. Request a new link to continue.");
  return a;
}
async function mine(c: P) {
  const a = await applicantOf(c);
  const app = await ownApplication(c.db, c.params.id, a.id);
  if (!app) throw notFound("That application");
  return { a, app };
}
const by = (a: Applicant) => `applicant:${a.id}`;
const record = (c: P, a: Applicant, action: string, target: string, detail: Record<string, unknown> = {}) =>
  audit(c.db, { actor_id: null, action, target_type: "application", target_id: target, detail: { applicant: a.id, ...detail }, ip_hash: c.ipHash });

// ---------- public catalogue ----------
// Public reads are rate limited per (hashed) address: generous for people, a wall for scrapers and floods.
const publicLimit = (c: P, key: string) => new Repo(c.db).limitOrThrow(`careers-${key}:${c.ipHash ?? "unknown"}`, 120, 600);
// A vacancy's "department" filter covers the institution department or, when it has none, its catalogue school.
const unitOf = (v: VacancyRow) => v.department_slug ? { slug: v.department_slug, name: v.department_name ?? v.department_slug } : v.school_slug ? { slug: `school:${v.school_slug}`, name: v.school_name ?? v.school_slug } : null;
publicRoute("GET", "/api/careers/vacancies", async (c) => {
  await publicLimit(c, "list");
  const q = c.url.searchParams;
  const f = (k: string) => text(q.get(k), 60) || null;
  const all = await publicVacancies(c.db, nowIso());
  const term = (f("q") ?? "").toLowerCase();
  const list = all.filter((v) => (!term || v.title.toLowerCase().includes(term)) && (!f("department") || unitOf(v)?.slug === f("department")) && (!f("type") || v.employment_type === f("type"))
    && (!f("arrangement") || v.work_arrangement === f("arrangement")) && (!f("level") || v.experience_level === f("level")) && (!f("category") || v.category === f("category")) && (!f("kind") || v.kind === f("kind")));
  const departments = [...new Map(all.map(unitOf).filter((u): u is { slug: string; name: string } => !!u).map((u) => [u.slug, u])).values()].sort((a, b) => a.name.localeCompare(b.name));
  return ok({ vacancies: list.map(card), departments, total: all.length });
});

// The programmes an applicant can choose on the Teaching step: the vacancy's linked programmes, or, for a teaching role
// whose specialisation has no programme yet, that specialisation itself (slug "role:<vacancy>").
export async function teachingChoices(db: D1Database, v: VacancyRow) {
  const linked = await vacancyProgrammes(db, v.id);
  if (linked.length || !v.planned_programme) return linked;
  return [{ programme_slug: `role:${v.slug}`, name_snapshot: v.planned_programme }];
}

publicRoute("GET", "/api/careers/vacancies/:slug", async (c) => {
  await publicLimit(c, "vacancy");
  const v = await vacancyBySlug(c.db, c.params.slug);
  if (!v || !isOpen(v)) throw notFound("That vacancy");
  const a = await activeAssessment(c.db, v.id);
  const list = (s: string) => parseJsonCol<string[]>(s, []);
  return ok({ vacancy: { ...card(v), description: v.description, responsibilities: list(v.responsibilities_json), education: list(v.education_json), skillsRequired: list(v.skills_required_json),
    skillsDesirable: list(v.skills_desirable_json), interviewStages: list(v.interview_stages_json), compensation: v.compensation_approved ? v.compensation_text : null,
    programmes: v.kind === "instructor" ? await teachingChoices(c.db, v) : [],
    assessment: a ? { timeLimitMin: a.time_limit_min, objectiveMinutes: a.objective_time_limit_min ?? null, questions: (await itemsOf(c.db, a.id)).length } : null } });
});

// Teaching specialisations come from the authoritative catalogue (D-R3): published and paused programmes; drafts only
// when the Owner allows recruiting ahead of launch; never retired programmes. A slug shared by a draft is listed once.
export async function teachingOptions(db: D1Database) {
  const policy = await recruitmentPolicy(db);
  return (await catalogueOptions(db)).filter((p) => p.status === "published" || p.status === "paused" || (policy.includeDrafts && p.status === "draft"));
}
publicRoute("GET", "/api/careers/programmes", async (c) => { await publicLimit(c, "programmes"); return ok({ programmes: await teachingOptions(c.db) }); });

// ---------- access links ----------
publicRoute("POST", "/api/careers/link", async (c) => {
  const b = await c.body<{ email?: string; turnstileToken?: string; vacancy?: string }>();
  const email = String(b.email ?? "").trim().toLowerCase().slice(0, 200);
  if (!EMAIL_RE.test(email)) throw new ApiError(400, "invalid", "Please enter a valid email address.");
  await verifyTurnstile(c.env, b.turnstileToken, clientIp(c.req));
  const repo = new Repo(c.db);
  await repo.limitOrThrow(`careers-link:${c.ipHash}`, 10, 600);
  // A per-address cap stops mailbox flooding; the answer is the same either way.
  if (await repo.hit(`careers-email:${email}`, 3, 600)) {
    const at = nowIso();
    await createApplicant(c.db, crypto.randomUUID(), email, at);
    const a = (await applicantByEmail(c.db, email))!;
    if (!a.anonymised_at) {
      const token = b64u(32);
      await addToken(c.db, await sha256(`at|${token}`), a.id, at, new Date(Date.now() + LINK_MINUTES * 60_000).toISOString());
      const slug = typeof b.vacancy === "string" && /^[a-z0-9-]{1,80}$/.test(b.vacancy) ? `&v=${b.vacancy}` : "";
      const link = `${siteUrl(c.env)}/career/apply/?t=${token}${slug}`;
      const body = (l: string) => letter("Your secure careers link", "Hello", `<p>Use this link to start or continue your application to Skill Mountain Academy. It works once and expires in ${LINK_MINUTES} minutes.</p>${l}<p style="opacity:.7;font-size:14px">If you did not ask for this, you can ignore this email.</p>`, "notification");
      c.exec.waitUntil(tellApplicant(c, email, null, "access_link", "Your Skill Mountain Academy careers link", body(button(link, "Open my application")), body("<p>[secure link removed from this copy]</p>")));
    }
  }
  return ok({ message: "If the address is valid, a secure link is on its way. It expires in 30 minutes." });
});

publicRoute("POST", "/api/careers/verify", async (c) => {
  const token = String((await c.body<{ token?: string }>()).token ?? "");
  if (!/^[\w-]{30,64}$/.test(token)) throw new ApiError(400, "invalid_link", "This link is not valid. Please request a new one.");
  const at = nowIso();
  const r = await consumeToken(c.db, await sha256(`at|${token}`), at);
  if (!r) throw new ApiError(400, "invalid_link", "This link has expired or was already used. Please request a new one.");
  const session = b64u(32);
  await addSession(c.db, await sha256(`ap|${session}`), r.applicant_id, at, new Date(Date.now() + SESSION_HOURS * 3600_000).toISOString());
  return ok({}, 200, { "set-cookie": `${COOKIE}=${session}; Path=/api/careers; Max-Age=${SESSION_HOURS * 3600}; HttpOnly; Secure; SameSite=Strict` });
});
publicRoute("POST", "/api/careers/logout", async (c) => {
  const t = getCookie(c.req, COOKIE);
  if (t && t.length <= 200) await endSession(c.db, await sha256(`ap|${t}`));
  return ok({}, 200, { "set-cookie": `${COOKIE}=; Path=/api/careers; Max-Age=0; HttpOnly; Secure; SameSite=Strict` });
});

// ---------- the applicant's own records ----------
const appView = (a: Application & { title?: string | null; vacancy_slug?: string | null }) => ({ id: a.id, ref: a.ref, kind: a.kind, title: a.title ?? (a.kind === "general" ? "General expression of interest" : null),
  vacancySlug: a.vacancy_slug ?? null, status: a.status, statusLabel: APPLICANT_LABEL[a.status as AppStatus], submittedAt: a.submitted_at, needsAssessment: a.status === "awaiting_assessment" || a.status === "assessment_in_progress",
  canWithdraw: !FINAL.includes(a.status), infoRequested: a.status === "info_requested" });
// The applicant may change their application before submitting it, and again while the team has asked for more
// information (the request and the resubmission are both recorded in the stage history).
const editable = (status: string) => status === "started" || status === "info_requested";
const SOURCES = ["website", "linkedin", "referral", "social_media", "job_board", "event", "other"];
const profileView = (a: Applicant) => ({ email: a.email, fullName: a.full_name, phone: a.phone, country: a.country, city: a.city, links: parseJsonCol<Record<string, string>>(a.links_json, {}) });

publicRoute("GET", "/api/careers/me", async (c) => {
  const a = await applicantOf(c);
  return ok({ profile: profileView(a), applications: (await applicationsOf(c.db, a.id)).map(appView) });
});

const URL_RE = /^https:\/\/[^\s]{3,300}$/;
publicRoute("PUT", "/api/careers/me/profile", async (c) => {
  const a = await applicantOf(c);
  const b = await c.body();
  const ch = new Checker();
  const fullName = ch.req(b.fullName, "Full legal name", 120);
  const phone = ch.phone(b.phone);
  const country = ch.req(b.country, "Country", 60);
  const city = ch.req(b.city, "City", 80);
  const links: Record<string, string> = {};
  for (const k of ["linkedin", "github", "portfolio", "profile"]) {
    const v = text((b.links as Record<string, unknown> | undefined)?.[k], 300);
    if (v && !URL_RE.test(v)) ch.errors.push("Links must start with https://.");
    if (v) links[k] = v;
  }
  ch.done();
  await updateApplicant(c.db, a.id, { full_name: fullName, phone, country, city, links_json: JSON.stringify(links), updated_at: nowIso() });
  return ok({ profile: profileView({ ...a, full_name: fullName, phone, country, city, links_json: JSON.stringify(links) }) });
});

publicRoute("POST", "/api/careers/me/applications", async (c) => {
  const a = await applicantOf(c);
  const b = await c.body<{ vacancy?: string; general?: boolean; source?: string }>();
  let v: VacancyRow | null = null;
  if (!b.general) {
    v = typeof b.vacancy === "string" ? await vacancyBySlug(c.db, b.vacancy) : null;
    if (!v || !isOpen(v)) throw new ApiError(409, "vacancy_closed", "This vacancy is not open for applications.");
  }
  const existing = await findApplication(c.db, a.id, v?.id ?? null);
  if (existing) return ok({ application: appView({ ...existing, title: v?.title }), existing: true });
  const at = nowIso();
  const app: Application = { id: crypto.randomUUID(), ref: newRef(), applicant_id: a.id, vacancy_id: v?.id ?? null, kind: v ? "vacancy" : "general", status: "started", experience: null, education: null,
    skills_json: "[]", motivation: null, years_experience: null, certifications: null, employment_history: null, competencies: null,
    source: typeof b.source === "string" && SOURCES.includes(b.source) ? b.source : null, accommodation_request: null, extra_minutes: 0, consent_json: null, assessment_id: null, submitted_at: null, reminder_sent_at: null, withdrawn_at: null, created_at: at, updated_at: at };
  try { await createApplication(c.db, app); }
  catch (e) { if (/UNIQUE/i.test(String(e))) { const again = await findApplication(c.db, a.id, v?.id ?? null); if (again) return ok({ application: appView(again), existing: true }); } throw e; }
  await record(c, a, "recruitment.application_started", app.id, { vacancy: v?.slug ?? "general" });
  return ok({ application: appView({ ...app, title: v?.title }) }, 201);
});

publicRoute("GET", "/api/careers/me/applications/:id", async (c) => {
  const { a, app } = await mine(c);
  const v = app.vacancy_id ? await getVacancy(c.db, app.vacancy_id) : null;
  return ok({
    application: { ...appView({ ...app, title: v?.title }), experience: app.experience, education: app.education, skills: parseJsonCol<string[]>(app.skills_json, []), motivation: app.motivation,
      yearsExperience: app.years_experience, certifications: app.certifications, employmentHistory: app.employment_history, capabilities: app.competencies, source: app.source,
      accommodation: app.accommodation_request, editable: editable(app.status),
      // What the team asked for (the reason recorded with the request), shown to the applicant.
      infoRequest: app.status === "info_requested" ? ((await stageHistory(c.db, app.id)).filter((h) => h.to_status === "info_requested").pop()?.reason ?? null) : null },
    vacancy: v ? { slug: v.slug, title: v.title, kind: v.kind, open: isOpen(v), programmes: v.kind === "instructor" ? await teachingChoices(c.db, v) : [] } : null,
    programmes: (await programmesOf(c.db, app.id)).map((p) => { const { application_id, ...rest } = p; void application_id; return rest; }),
    documents: (await documentsOf(c.db, app.id)).map((d) => ({ id: d.id, kind: d.kind, name: d.file_name, size: d.size })),
    reviews: (await reviewsOf(c.db, app.id)).map((r) => ({ kind: r.kind, reason: r.reason, status: r.status, createdAt: r.created_at, resolution: r.resolution })),
    storage: !!c.env.BUCKET, profile: profileView(a),
  });
});

publicRoute("PATCH", "/api/careers/me/applications/:id", async (c) => {
  const { a, app } = await mine(c);
  if (!editable(app.status)) throw new ApiError(409, "submitted", "A submitted application cannot be edited.");
  const b = await c.body();
  const ch = new Checker();
  const skills = Array.isArray(b.skills) ? b.skills.map((s) => text(s, 60)).filter(Boolean).slice(0, 30) : [];
  const years = b.yearsExperience === undefined || b.yearsExperience === null || b.yearsExperience === "" ? null : Number(b.yearsExperience);
  if (years !== null && (!Number.isInteger(years) || years < 0 || years > 60)) ch.errors.push("Years of experience must be a whole number between 0 and 60.");
  const patch: Partial<Application> = { experience: ch.opt(b.experience, 4000), education: ch.opt(b.education, 3000), skills_json: JSON.stringify(skills), motivation: ch.opt(b.motivation, 2000),
    years_experience: years, certifications: ch.opt(b.certifications, 2000), employment_history: ch.opt(b.employmentHistory, 4000), competencies: ch.opt(b.capabilities, 2000),
    accommodation_request: ch.opt(b.accommodation, 1000), updated_at: nowIso() };
  if (typeof b.source === "string") patch.source = SOURCES.includes(b.source) ? b.source : null;
  // Teaching interest for instructor applications: one, several or all the applicant is qualified for, from the
  // catalogue options. Each keeps the programme's name and lifecycle as they are now (historical snapshot).
  let progs: AppProgramme[] | null = null;
  if (Array.isArray(b.programmes)) {
    const options = new Map((await teachingOptions(c.db)).map((p) => [p.slug, p]));
    // A teaching role without a linked programme offers its own specialisation (see teachingChoices).
    const own = app.vacancy_id ? await getVacancy(c.db, app.vacancy_id) : null;
    if (own?.kind === "instructor") for (const x of await teachingChoices(c.db, own)) if (x.programme_slug.startsWith("role:")) options.set(x.programme_slug, { slug: x.programme_slug, name: x.name_snapshot, status: "planned" });
    progs = [];
    for (const raw of b.programmes.slice(0, 40) as Record<string, unknown>[]) {
      const o = options.get(String(raw?.slug ?? ""));
      if (!o) { ch.errors.push("Choose programmes from the list shown."); break; }
      const portfolio = text(raw.portfolioUrl, 300) || null;
      if (portfolio && !URL_RE.test(portfolio)) ch.errors.push("Portfolio links must start with https://.");
      const years = raw.years === undefined || raw.years === null || raw.years === "" ? null : Number(raw.years);
      if (years !== null && (!Number.isInteger(years) || years < 0 || years > 60)) ch.errors.push("Years of experience must be a whole number between 0 and 60.");
      progs.push({ application_id: app.id, programme_slug: o.slug, name_snapshot: o.name, lifecycle_snapshot: o.status, teaching_experience: text(raw.teachingExperience, 2000) || null,
        professional_experience: text(raw.professionalExperience, 2000) || null, years, qualifications: text(raw.qualifications, 1500) || null, tools: text(raw.tools, 800) || null,
        availability: text(raw.availability, 300) || null, portfolio_url: portfolio, projects: text(raw.projects, 1500) || null, industry_experience: text(raw.industryExperience, 1500) || null,
        methodology: text(raw.methodology, 2000) || null, outcomes: text(raw.outcomes, 1500) || null, preferred_arrangement: text(raw.preferredArrangement, 60) || null });
    }
  }
  ch.done();
  await updateApplication(c.db, app.id, patch);
  if (progs) await setProgrammes(c.db, app.id, progs);
  void a;
  return ok({ saved: true });
});

publicRoute("PUT", "/api/careers/me/applications/:id/documents", async (c) => {
  const { a, app } = await mine(c);
  if (!editable(app.status)) throw new ApiError(409, "submitted", "Documents can be changed only before you submit.");
  if (!c.env.BUCKET) throw new ApiError(503, "not_configured", "Document upload is not available yet. Add links to your CV or portfolio in your profile instead.");
  const kind = text(c.url.searchParams.get("kind"), 20) as (typeof DOC_KINDS)[number];
  if (!DOC_KINDS.includes(kind)) throw new ApiError(400, "invalid", "Choose the kind of document.");
  if ((await documentsOf(c.db, app.id)).length >= MAX_DOCS) throw new ApiError(409, "too_many", `You can upload up to ${MAX_DOCS} documents.`);
  const chk = checkUpload(c.url.searchParams.get("name") || "", Number(c.req.headers.get("content-length") || 0), RECRUIT_TYPES, RECRUIT_MAX_MB);
  if (!chk.ok) { await c.req.body?.cancel().catch(() => undefined); throw new ApiError(chk.status, chk.code, chk.message); }
  if (!c.req.body) throw new ApiError(400, "empty", "The file is empty.");
  await new Repo(c.db).limitOrThrow(`careers-upload:${a.id}`, 20, 3600);
  const bytes = await readCapped(c.req.body, chk.maxBytes);
  if (!bytes) throw new ApiError(413, "too_large", tooLarge(chk.ext, chk.maxBytes));
  const content = checkContent(chk.ext, bytes);
  if (!content.ok) { await record(c, a, "recruitment.upload_rejected", app.id, { reason: content.message }); throw new ApiError(400, "file_content", content.message); }
  const id = crypto.randomUUID();
  const key = `recruitment/${app.id}/${id}`;
  await c.env.BUCKET.put(key, bytes, { httpMetadata: { contentType: chk.type }, customMetadata: { name: chk.name, applicant: a.id } });
  await addDocument(c.db, { id, application_id: app.id, interview_id: null, kind, file_key: key, file_name: chk.name, content_type: chk.type, size: bytes.byteLength, uploaded_by: by(a), uploaded_at: nowIso() });
  return ok({ document: { id, kind, name: chk.name, size: bytes.byteLength } }, 201);
});

publicRoute("DELETE", "/api/careers/me/applications/:id/documents/:docId", async (c) => {
  const { app } = await mine(c);
  if (!editable(app.status)) throw new ApiError(409, "submitted", "Documents can be changed only before you submit.");
  const d = await getDocument(c.db, c.params.docId);
  if (!d || d.application_id !== app.id) throw notFound("That document");
  await deleteDocument(c.db, d.id, nowIso());
  await c.env.BUCKET?.delete(d.file_key).catch(() => undefined);
  return ok({});
});

// How the assessment is timed, in words, for emails.
const timing = (a: { time_limit_min: number | null; objective_time_limit_min?: number | null }) =>
  a.objective_time_limit_min ? ` (up to ${a.time_limit_min ?? 0} minutes once you start; the multiple-choice part is timed at ${a.objective_time_limit_min} minutes once you open it)`
    : a.time_limit_min ? ` (${a.time_limit_min} minutes once you start)` : "";
publicRoute("POST", "/api/careers/me/applications/:id/submit", async (c) => {
  const { a, app } = await mine(c);
  if (app.status !== "started") return ok({ application: appView(app), already: true });
  const b = await c.body<{ consent?: Record<string, unknown>; marketing?: boolean }>();
  const missing: string[] = [];
  if (!a.full_name || !a.phone || !a.country || !a.city) missing.push("your details (name, phone, country and city)");
  if (!app.experience) missing.push("your professional experience");
  if (!app.education) missing.push("your education and qualifications");
  if (!app.motivation) missing.push("a short motivation statement");
  if (!parseJsonCol<string[]>(app.skills_json, []).length) missing.push("at least one skill");
  const docs = await documentsOf(c.db, app.id);
  const links = parseJsonCol<Record<string, string>>(a.links_json, {});
  if (c.env.BUCKET ? !docs.some((d) => d.kind === "cv") : !Object.keys(links).length) missing.push(c.env.BUCKET ? "your CV" : "a link to your CV, LinkedIn or portfolio");
  let v: VacancyRow | null = null;
  if (app.vacancy_id) {
    v = await getVacancy(c.db, app.vacancy_id);
    if (!v || !isOpen(v)) throw new ApiError(409, "vacancy_closed", "This vacancy has closed, so the application cannot be submitted.");
    if (v.kind === "instructor" && !(await programmesOf(c.db, app.id)).some((p) => p.teaching_experience)) missing.push("at least one programme you can teach, with your teaching experience");
  }
  if (missing.length) throw new ApiError(400, "incomplete", `Please add ${missing.join(", ")}.`);
  const k = b.consent ?? {};
  if (!["accuracy", "processing", "privacy", "ai", "noGuarantee"].every((x) => k[x] === true)) throw new ApiError(400, "consent_required", "Please confirm each statement before submitting.");
  const at = nowIso();
  const consent = JSON.stringify({ accuracy: true, processing: true, privacy: true, ai: true, noGuarantee: true, notice: "recruitment-privacy-2026-12", marketing: b.marketing === true, at });
  if (!(await moveApplication(c.db, app.id, "started", "submitted", by(a), null, at, { submitted_at: at, consent_json: consent }))) return ok({ already: true });
  const assess = v ? await activeAssessment(c.db, v.id) : null;
  if (assess) await moveApplication(c.db, app.id, "submitted", "awaiting_assessment", "system", "Role assessment required", at, { assessment_id: assess.id });
  await record(c, a, "recruitment.application_submitted", app.id, { vacancy: v?.slug ?? "general", assessment: assess?.version ?? null });
  const title = v?.title ?? "General expression of interest";
  c.exec.waitUntil(tellApplicant(c, a.email, app.id, "application_received", `Application received: ${title}`, letter("Application received", `Dear ${esc((a.full_name ?? "").split(" ")[0] || "applicant")}`,
    `<p>Thank you for applying to Skill Mountain Academy. Your reference is <b>${esc(app.ref)}</b>.</p>${assess ? `<p>This role includes an online assessment${timing(assess)}. Open your application from the careers page to take it when you are ready.</p>` : ""}<p>Every application is reviewed by people. AI-assisted assessment supports their decisions and does not decide on its own.</p>${button(`${siteUrl(c.env)}/career/apply/`, "View my application")}`, "notification")));
  if (assess) c.exec.waitUntil(tellApplicant(c, a.email, app.id, "assessment_invitation", `Your assessment: ${title}`, letter("Your role assessment", `Dear ${esc((a.full_name ?? "").split(" ")[0] || "applicant")}`,
    `<p>Application <b>${esc(app.ref)}</b> includes an online assessment designed for this role${timing(assess)}. AI assists the recruitment team in reviewing written answers; people review every result and make the decisions.</p>${button(`${siteUrl(c.env)}/career/apply/`, "Take the assessment")}`, "notification")));
  c.exec.waitUntil(tellRecruitment(c, `New application: ${title}`, [["Vacancy", title], ["Reference", app.ref], ["Applicant", a.full_name ?? ""], ["Email", a.email], ["Next step", assess ? "Role assessment (sent to the applicant)" : "Human review"]]));
  if (v) {
    const team = await teamOf(c.db, v.id);
    c.exec.waitUntil(notify(c.env, c.db, team.map((t) => ({ id: t.user_id, email: t.email, name: t.full_name })), { kind: "recruitment.application", title: `New application: ${v.title}`, body: `Reference ${app.ref}.`, link: "/app/?tab=recruitment" }, false).catch(() => 0));
  }
  return ok({ application: appView({ ...app, status: assess ? "awaiting_assessment" : "submitted", title }) });
});

// Sends the requested information back: the application returns to the stage it was at when the team asked.
publicRoute("POST", "/api/careers/me/applications/:id/resubmit", async (c) => {
  const { a, app } = await mine(c);
  if (app.status !== "info_requested") throw new ApiError(409, "not_requested", "The recruitment team has not asked for more information.");
  const note = text((await c.body()).note, 1500) || "Information sent";
  const back = (await statusBefore(c.db, app.id, "info_requested")) ?? "awaiting_review";
  if (!(await moveApplication(c.db, app.id, "info_requested", back, by(a), note, nowIso()))) throw new ApiError(409, "changed", "This application changed. Reload and try again.");
  await record(c, a, "recruitment.information_sent", app.id, { to: back });
  if (app.vacancy_id) {
    const team = await teamOf(c.db, app.vacancy_id);
    c.exec.waitUntil(notify(c.env, c.db, team.map((t) => ({ id: t.user_id, email: t.email, name: t.full_name })), { kind: "recruitment.information", title: "Applicant sent more information", body: `Reference ${app.ref}.`, link: "/app/?tab=recruitment" }, false).catch(() => 0));
  }
  return ok({ status: back });
});

publicRoute("POST", "/api/careers/me/applications/:id/withdraw", async (c) => {
  const { a, app } = await mine(c);
  if (FINAL.includes(app.status)) throw new ApiError(409, "final", "This application can no longer be withdrawn.");
  const reason = text((await c.body()).reason, 500) || null;
  if (!(await moveApplication(c.db, app.id, app.status, "withdrawn", by(a), reason, nowIso(), { withdrawn_at: nowIso() }))) throw new ApiError(409, "changed", "This application changed. Reload and try again.");
  await record(c, a, "recruitment.application_withdrawn", app.id, { from: app.status });
  c.exec.waitUntil(tellApplicant(c, a.email, app.id, "application_withdrawn", "Application withdrawn", letter("Application withdrawn", `Dear ${esc((a.full_name ?? "").split(" ")[0] || "applicant")}`,
    `<p>We have withdrawn application <b>${esc(app.ref)}</b> as you asked. Thank you for your interest in Skill Mountain Academy.</p>`, "notification")));
  return ok({});
});

publicRoute("POST", "/api/careers/me/applications/:id/review-request", async (c) => {
  const { a, app } = await mine(c);
  if (app.status === "started") throw new ApiError(409, "not_submitted", "Submit your application first.");
  const body = await c.body();
  const reason = text(body.reason, 1500);
  // "review": a problem with the assessment (for example a technical fault); "appeal": the applicant contests an
  // outcome. Both are handled by people and recorded.
  const kind = body.kind === "appeal" ? "appeal" : "review";
  if (reason.length < 10) throw new ApiError(400, "invalid", "Please describe the issue (at least 10 characters).");
  try { await addReview(c.db, app.id, reason, nowIso(), kind); }
  catch (e) { if (/UNIQUE/i.test(String(e))) throw new ApiError(409, "open_exists", "You already have a review request open. The recruitment team will respond."); throw e; }
  await record(c, a, kind === "appeal" ? "recruitment.appeal_lodged" : "recruitment.review_requested", app.id);
  return ok({}, 201);
});

// ---------- the role assessment (taken by the applicant; scored on the server) ----------
async function expireIfDue(c: Pick<P, "env" | "db" | "exec">, t: Attempt | null, appId: string) {
  if (!t || t.status !== "in_progress" || !t.deadline_at || Date.parse(t.deadline_at) > Date.now()) return t;
  const at = nowIso();
  if (await closeAttempt(c.db, t.id, "expired", at)) {
    await moveApplication(c.db, appId, "assessment_in_progress", "assessment_completed", "system", "Time limit reached; saved answers submitted", at);
    c.exec.waitUntil(scoreAttempt(c.env, c.db, t.id).catch(() => "error"));
  }
  return { ...t, status: "expired" as const, submitted_at: at };
}
// Where an item belongs: its stored section, or (older assessments) objective for multiple choice, written otherwise.
const sectionOf = (i: { kind: string; section?: string | null }) => i.section ?? (i.kind === "mcq" ? "objective" : "written");
function objectiveState(a: { objective_time_limit_min?: number | null }, t: { objective_started_at?: string | null; objective_deadline_at?: string | null }) {
  if (!a.objective_time_limit_min) return { state: "untimed" as const, startedAt: null, deadlineAt: null };
  if (!t.objective_started_at) return { state: "not_started" as const, startedAt: null, deadlineAt: null };
  return { state: Date.now() < Date.parse(t.objective_deadline_at!) ? ("open" as const) : ("closed" as const), startedAt: t.objective_started_at, deadlineAt: t.objective_deadline_at ?? null };
}
publicRoute("GET", "/api/careers/me/applications/:id/assessment", async (c) => {
  const { app } = await mine(c);
  const a = app.assessment_id ? await getAssessment(c.db, app.assessment_id) : null;
  if (!a) return ok({ state: "none" });
  const t = await expireIfDue(c, await attemptFor(c.db, app.id), app.id);
  const now = Date.now();
  const window = (!a.opens_at || Date.parse(a.opens_at) <= now) && (!a.closes_at || Date.parse(a.closes_at) > now);
  const all = await itemsOf(c.db, a.id);
  const objectiveMin = a.objective_time_limit_min ? a.objective_time_limit_min + app.extra_minutes : null;
  const info = { objectives: a.objectives, timeLimitMin: a.time_limit_min ? a.time_limit_min + app.extra_minutes : null, objectiveMinutes: objectiveMin, extraMinutes: app.extra_minutes,
    questions: all.length, objectiveQuestions: all.filter((i) => i.kind === "mcq").length, closesAt: a.closes_at };
  if (!t) return ok({ state: app.status === "awaiting_assessment" ? (window ? "ready" : "unavailable") : "none", ...info });
  if (t.status !== "in_progress") return ok({ state: "submitted", submittedAt: t.submitted_at, ...info });
  const answers = Object.fromEntries((await responsesOf(c.db, t.id)).map((r) => [r.item_id, r.answer]));
  // Questions only while the attempt is open; answer keys and scoring guides are never sent. With a timed objective
  // section (careers go-live), its questions are sent only once the applicant has started that section's timer.
  const objective = objectiveState(a, t);
  const items = all.filter((i) => i.kind !== "mcq" || !objectiveMin || objective.state !== "not_started")
    .map((i) => ({ id: i.id, kind: i.kind, section: sectionOf(i), prompt: i.prompt, options: i.kind === "mcq" ? parseJsonCol<string[]>(i.options_json, []) : null, maxPoints: i.max_points, wordLimit: i.word_limit ?? null }));
  return ok({ state: "in_progress", deadlineAt: t.deadline_at, items, answers, objective, ...info });
});
publicRoute("POST", "/api/careers/me/applications/:id/assessment/start", async (c) => {
  const { a, app } = await mine(c);
  if (app.status !== "awaiting_assessment" || !app.assessment_id) throw new ApiError(409, "not_available", "There is no assessment to start for this application.");
  const asm = await getAssessment(c.db, app.assessment_id);
  const now = Date.now();
  if (!asm || (asm.opens_at && Date.parse(asm.opens_at) > now) || (asm.closes_at && Date.parse(asm.closes_at) <= now)) throw new ApiError(409, "not_available", "The assessment is not available at the moment.");
  const at = nowIso();
  await createAttempt(c.db, { id: crypto.randomUUID(), application_id: app.id, assessment_id: asm.id, status: "in_progress", started_at: at, deadline_at: asm.time_limit_min ? new Date(now + (asm.time_limit_min + app.extra_minutes) * 60_000).toISOString() : null });
  await moveApplication(c.db, app.id, "awaiting_assessment", "assessment_in_progress", by(a), null, at);
  await record(c, a, "recruitment.assessment_started", app.id, { assessment: asm.id, version: asm.version });
  return ok({ started: true });
});
// The timed objective section (careers go-live): started once by the applicant; its answers are accepted only until
// its deadline (plus 30 seconds for the last autosave in flight). Extra minutes agreed as an adjustment apply to it too.
publicRoute("POST", "/api/careers/me/applications/:id/assessment/objective/start", async (c) => {
  const { a, app } = await mine(c);
  const t = await expireIfDue(c, await attemptFor(c.db, app.id), app.id);
  if (!t || t.status !== "in_progress") throw new ApiError(409, "closed", "This assessment is no longer open.");
  const asm = await getAssessment(c.db, t.assessment_id);
  if (!asm?.objective_time_limit_min) return ok({ started: false });
  const now = Date.now();
  if (await startObjective(c.db, t.id, new Date(now).toISOString(), new Date(now + (asm.objective_time_limit_min + app.extra_minutes) * 60_000).toISOString()))
    await record(c, a, "recruitment.objective_started", app.id, { minutes: asm.objective_time_limit_min + app.extra_minutes });
  return ok({ started: true });
});
publicRoute("PUT", "/api/careers/me/applications/:id/assessment/answers", async (c) => {
  const { app } = await mine(c);
  const t = await expireIfDue(c, await attemptFor(c.db, app.id), app.id);
  if (!t || t.status !== "in_progress") throw new ApiError(409, "closed", "This assessment is no longer open.");
  // Autosave runs every 15 seconds; this cap only stops scripted abuse.
  await new Repo(c.db).limitOrThrow(`careers-answers:${t.id}`, 600, 3600);
  const raw = (await c.body<{ answers?: Record<string, unknown> }>()).answers ?? {};
  const asm = await getAssessment(c.db, t.assessment_id);
  const items = new Map((asm ? await itemsOf(c.db, asm.id) : []).map((i) => [i.id, i]));
  const objective = asm ? objectiveState(asm, t) : { state: "untimed" as const };
  let refused = 0, trimmed = 0;
  const answers: [string, string][] = [];
  for (const [k, v] of Object.entries(raw).slice(0, 60)) {
    const item = items.get(k.slice(0, 64));
    let answer = text(v, 8000);
    if (!item || !answer) continue;
    // Objective answers: only options of the question, and only while its timed section is open.
    if (item.kind === "mcq") {
      if (!parseJsonCol<string[]>(item.options_json, []).includes(answer)) { refused++; continue; }
      if (asm?.objective_time_limit_min && (objective.state === "not_started" || (objective.state === "closed" && Date.now() > Date.parse(objective.deadlineAt!) + 30_000))) { refused++; continue; }
    } else if (item.word_limit) {
      const words = answer.split(/\s+/).filter(Boolean);
      if (words.length > item.word_limit) { answer = words.slice(0, item.word_limit).join(" "); trimmed++; }
    }
    answers.push([item.id, answer]);
  }
  if (answers.length) await saveAnswers(c.db, t.id, answers, nowIso());
  return ok({ saved: answers.length, refused, trimmed });
});
publicRoute("POST", "/api/careers/me/applications/:id/assessment/submit", async (c) => {
  const { a, app } = await mine(c);
  const t = await expireIfDue(c, await attemptFor(c.db, app.id), app.id);
  if (!t) throw new ApiError(409, "not_started", "Start the assessment first.");
  if (t.status === "in_progress") {
    const at = nowIso();
    if (await closeAttempt(c.db, t.id, "submitted", at)) {
      await moveApplication(c.db, app.id, "assessment_in_progress", "assessment_completed", by(a), null, at);
      await record(c, a, "recruitment.assessment_submitted", app.id);
      c.exec.waitUntil(scoreAttempt(c.env, c.db, t.id).catch(() => "error"));
      const v = app.vacancy_id ? await getVacancy(c.db, app.vacancy_id) : null;
      c.exec.waitUntil(tellRecruitment(c, `Assessment submitted: ${v?.title ?? "application"}`, [["Vacancy", v?.title ?? ""], ["Reference", app.ref], ["Applicant", a.full_name ?? ""], ["Scoring", "AI-assisted scoring runs now; a person reviews every result"]]));
      c.exec.waitUntil(tellApplicant(c, a.email, app.id, "assessment_completed", "Assessment received", letter("Assessment received", `Dear ${esc((a.full_name ?? "").split(" ")[0] || "applicant")}`,
        `<p>Thank you. We have received your assessment for application <b>${esc(app.ref)}</b>. The recruitment team will review it and contact you about the next steps.</p>`, "notification")));
    }
  }
  return ok({ submitted: true });
});
