// Recruitment management (Phases B, D, E, F). A CLOSED area (D-R1): every handler checks recruitment authority on the
// server. The Owner holds it; anybody else needs an Owner grant (manager or reviewer) AND, for a vacancy's records,
// membership of that vacancy's team. Super Administrators and unassigned administrators get nothing implicitly.
// Interview panel members (administrators or verified instructors) see only the interviews they sit on.
//   /api/app/recruitment/me | access | policy | options
//   /api/app/recruitment/vacancies[/:id][/status|/team|/assessments|/rankings]   /assessments/:id[/activate]
//   /api/app/recruitment/applications[/:id][/stage|/notes|/override|/rescore|/interviews|/hire|/documents/:docId]
//   /api/app/recruitment/reviews/:id/resolve   /interviews/:id[/evaluation]   /my-interviews
//   /api/app/recruitment/decisions[/:id/decide]   /reports[/export]   /outbox   /applicants/:id/anonymise
import type { AppEnv } from "../../env";
import { ApiError, nowIso, sha256 } from "../../http";
import { esc, letter } from "../../email";
import { Checker, text } from "../../validate";
import { forbidden, notFound, ok, page, parseJsonCol, requireStrongAuth, route, type Ctx } from "../api";
import { getUser, getUserByEmail } from "../data/users";
import { listDepartments } from "../data/institution";
import { putSetting } from "../data/engagement";
import { sendFile } from "./coursework";
import { b64u, sendStaffInvitation } from "./auth";
import { ADMIN_ROLES, ownerEmail } from "../permissions";
import {
  activate, activeAssessment, activeStaff, activeVacancyCount, addEvaluation, addNote, addScore, addTeam, anonymise, applicationsOf, approveDecision, assessmentsFor, attemptFor, awaitingReminder,
  createAssessment, createDecision, createInterview, createVacancy, decisionFor, departmentExists, documentsOf, dueAttempts, endTeam, evaluationsOf, getAccess, getApplicant, getApplication,
  getAssessment, getDocument, getInterview, getVacancy, grantAccess, interviewsOf, itemsOf, latestScore, listAccess, listApplications, listOutbox, listVacancies, moveApplication, moveVacancy,
  myInterviews, myVacancyIds, nextAssessmentVersion, notesOf, onPanel, onTeam, panelOf, pendingAttempts, pendingDecisions, pendingInvitationFor, programmesOf, rejectDecision, report,
  resolveReview, reviewsOf, revokeAccess, saveDraft, scoresOf, setPanel, setScoreStatus, setVacancyProgrammes, stageHistory, stuck, teamOf, updateApplication, updateInterview,
  updateVacancy, vacancyBySlug, vacancyProgrammes, closeAttempt, responsesOf, computeRanking, snapshotRanking, rankingHistory, interviewDocuments, addDocument,
  vacancyAudit, type Application, type Item, type Vacancy, type VacancyRow,
} from "../data/recruitment";
import { CATEGORIES, combine, NEEDS_REASON, parseJson, rubricProblems, stageRefusal, STAFF_LABEL, STATUSES, VACANCY_ACTIONS, VACANCY_TARGET, type Access, type AppStatus, type Competency } from "../recruitment";
import { NOTIFICATION_KINDS, recruitmentPolicy, scoreAttempt } from "../recruitment-ai";
import { RECRUIT_MAX_MB, RECRUIT_TYPES, teachingOptions, tellApplicant } from "./careers";
import { readCapped } from "./coursework";
import { checkContent, checkUpload, tooLarge } from "../upload-rules";
import { runModel } from "../ai-client";
import { Repo } from "../../repo";

const A = ["admin"] as const;
const INVITE_HOURS = 72;

// ---------- authority ----------
async function accessOf(c: Ctx): Promise<Access> {
  return { owner: c.isOwner, role: c.user.role === "admin" ? ((await getAccess(c.db, c.user.id))?.role ?? null) : null };
}
async function need(c: Ctx, ...roles: ("manager" | "reviewer")[]): Promise<Access> {
  const a = await accessOf(c);
  if (a.owner || (a.role && roles.includes(a.role))) return a;
  throw new ApiError(403, "recruitment_forbidden", a.role ? "Your recruitment role does not include this." : "Recruitment access is granted by the Owner. You do not have it.");
}
const ownerOnly = (c: Ctx) => { if (!c.isOwner) throw new ApiError(403, "forbidden", "Only the Owner can do this."); };
const scopeOf = async (c: Ctx, a: Access) => (a.owner ? null : myVacancyIds(c.db, c.user.id));
async function vacancyFor(c: Ctx, id: string, a: Access) {
  const v = await getVacancy(c.db, id);
  if (!v) throw notFound("That vacancy");
  if (!a.owner && !(await onTeam(c.db, v.id, c.user.id))) throw new ApiError(403, "recruitment_forbidden", "You are not on this vacancy's recruitment team.");
  return v;
}
// An application's records: the vacancy's team (and the Owner). General applications: the Owner and managers.
async function applicationFor(c: Ctx, id: string, a: Access) {
  const app = await getApplication(c.db, id);
  if (!app || app.status === "started") throw notFound("That application");
  if (a.owner) return app;
  if (app.vacancy_id ? !(await onTeam(c.db, app.vacancy_id, c.user.id)) : a.role !== "manager") throw new ApiError(403, "recruitment_forbidden", "This application is outside your recruitment scope.");
  return app;
}

// ---------- me, access grants, policy, options ----------
route("GET", "/api/app/recruitment/me", ["admin", "instructor"], async (c) => {
  const a = await accessOf(c);
  return ok({ owner: a.owner, role: a.role, vacancies: a.owner ? null : await myVacancyIds(c.db, c.user.id), interviews: (await myInterviews(c.db, c.user.id)).length });
});
route("GET", "/api/app/recruitment/access", [...A], async (c) => { ownerOnly(c); return ok({ grants: await listAccess(c.db) }); });
route("POST", "/api/app/recruitment/access", [...A], async (c) => {
  ownerOnly(c);
  const b = await c.body();
  const ch = new Checker();
  const role = ch.oneOf(b.role, ["manager", "reviewer"] as const, "a recruitment role");
  const reason = ch.req(b.reason, "Reason", 500);
  ch.done();
  const u = await getUser(c.db, String(b.userId ?? ""));
  if (!u || u.role !== "admin" || u.status !== "active" || u.removed_at) throw new ApiError(400, "invalid", "Recruitment roles can be granted only to active administrators.");
  if (u.id === c.user.id) throw new ApiError(400, "invalid", "The Owner already holds recruitment authority.");
  await requireStrongAuth(c, "recruitment.access_grant", u.id);
  try { await grantAccess(c.db, { id: crypto.randomUUID(), user_id: u.id, role, reason, granted_by: c.user.id, granted_at: nowIso() }); }
  catch (e) { if (/UNIQUE/i.test(String(e))) throw new ApiError(409, "exists", "This person already has a recruitment role. Revoke it first to change it."); throw e; }
  await c.audit("recruitment.access_granted", "user", u.id, { role, reason });
  return ok({}, 201);
});
route("POST", "/api/app/recruitment/access/:id/revoke", [...A], async (c) => {
  ownerOnly(c);
  const reason = text((await c.body()).reason, 500);
  if (!reason) throw new ApiError(400, "invalid", "Reason is required.");
  await requireStrongAuth(c, "recruitment.access_revoke", c.params.id);
  if (!(await revokeAccess(c.db, c.params.id, c.user.id, nowIso()))) throw notFound("That active grant");
  await c.audit("recruitment.access_revoked", "recruitment_access", c.params.id, { reason });
  return ok({});
});
route("GET", "/api/app/recruitment/policy", [...A], async (c) => { await need(c, "manager", "reviewer"); return ok({ policy: await recruitmentPolicy(c.db) }); });
route("PUT", "/api/app/recruitment/policy", [...A], async (c) => {
  ownerOnly(c);
  const b = await c.body();
  const ch = new Checker();
  const cap = ch.int(b.aiDailyCap, 0, 2000, "Daily AI scoring cap");
  ch.done();
  await requireStrongAuth(c, "recruitment.policy");
  // emailEnabled: recruitment emails to applicants go out only once the Owner switches them on (after confirming the
  // email service works); each kind of message can also be switched off on its own.
  const given = (b.notifications ?? {}) as Record<string, unknown>;
  const p = { includeDrafts: b.includeDrafts === true, aiDailyCap: cap, assessmentReminders: b.assessmentReminders === true, emailEnabled: b.emailEnabled === true,
    notifications: Object.fromEntries(NOTIFICATION_KINDS.map((k) => [k, given[k] !== false])) };
  await putSetting(c.db, "recruitment_policy", p, c.user.id, nowIso());
  await c.audit("recruitment.policy_changed", "setting", "recruitment_policy", p);
  return ok({ policy: p });
});
route("GET", "/api/app/recruitment/options", [...A], async (c) => {
  const a = await need(c, "manager", "reviewer");
  const staff = await activeStaff(c.db);
  const grants = a.owner || a.role === "manager" ? new Map((await listAccess(c.db)).map((g) => [g.user_id, g.role])) : new Map();
  return ok({ departments: (await listDepartments(c.db)).filter((d) => d.status === "active").map((d) => ({ slug: d.slug, name: d.name })), programmes: await teachingOptions(c.db),
    staff: staff.map((s) => ({ id: s.id, name: s.full_name, role: s.role, recruitment: grants.get(s.id) ?? null })), adminGroups: ADMIN_ROLES.filter((r) => r !== "super") });
});

// ---------- vacancies ----------
const list = (v: unknown, max = 30, len = 300) => Array.isArray(v) ? v.map((x) => text(x, len)).filter(Boolean).slice(0, max) : [];
const isoOrNull = (ch: Checker, v: unknown, label: string) => { if (v === null || v === undefined || v === "") return null; const t = Date.parse(String(v)); if (Number.isNaN(t)) { ch.errors.push(`${label} is not a valid date.`); return null; } return new Date(t).toISOString(); };
async function vacancyFields(c: Ctx, b: Record<string, unknown>) {
  const ch = new Checker();
  const f = {
    title: ch.req(b.title, "Job title", 120), kind: ch.oneOf(b.kind, ["instructor", "staff"] as const, "a vacancy type"),
    category: b.category === undefined ? "general" : ch.oneOf(b.category, CATEGORIES, "a job category"),
    employment_type: ch.oneOf(b.employmentType, ["full_time", "part_time", "contract", "internship", "volunteer"] as const, "an employment type"),
    work_arrangement: ch.oneOf(b.workArrangement, ["remote", "hybrid", "on_site"] as const, "a work arrangement"), location: ch.opt(b.location, 120),
    experience_level: ch.oneOf(b.experienceLevel, ["entry", "mid", "senior", "lead"] as const, "an experience level"), summary: ch.req(b.summary, "Short description", 400),
    description: ch.opt(b.description, 6000), responsibilities_json: JSON.stringify(list(b.responsibilities)), education_json: JSON.stringify(list(b.education)),
    skills_required_json: JSON.stringify(list(b.skillsRequired, 30, 80)), skills_desirable_json: JSON.stringify(list(b.skillsDesirable, 30, 80)), interview_stages_json: JSON.stringify(list(b.interviewStages, 10, 120)),
    positions: ch.int(b.positions ?? 1, 1, 500, "Number of positions"), opens_at: isoOrNull(ch, b.opensAt, "Opening date"), closes_at: isoOrNull(ch, b.closesAt, "Closing date"),
    compensation_text: ch.opt(b.compensationText, 400), department_slug: b.departmentSlug ? String(b.departmentSlug) : null,
    // Sent only by screens that know these fields; left unchanged otherwise (undefined is not written).
    school_slug: b.schoolSlug === undefined ? undefined : text(b.schoolSlug, 60) || null,
    planned_programme: b.plannedProgramme === undefined ? undefined : text(b.plannedProgramme, 120) || null,
  };
  if (f.opens_at && f.closes_at && f.closes_at <= f.opens_at) ch.errors.push("The closing date must be after the opening date.");
  ch.done();
  if (f.department_slug && !(await departmentExists(c.db, f.department_slug))) throw new ApiError(400, "invalid", "Choose an active department.");
  let programmes: { slug: string; name: string }[] | null = null;
  if (Array.isArray(b.programmes)) {
    const opts = new Map((await teachingOptions(c.db)).map((p) => [p.slug, p.name]));
    programmes = b.programmes.slice(0, 40).map((s) => String(s)).filter((s) => opts.has(s)).map((s) => ({ slug: s, name: opts.get(s)! }));
  }
  return { f, programmes };
}
const slugify = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "vacancy";
const vacancyView = (v: VacancyRow) => ({ ...v, responsibilities: parseJsonCol<string[]>(v.responsibilities_json, []), education: parseJsonCol<string[]>(v.education_json, []),
  skillsRequired: parseJsonCol<string[]>(v.skills_required_json, []), skillsDesirable: parseJsonCol<string[]>(v.skills_desirable_json, []), interviewStages: parseJsonCol<string[]>(v.interview_stages_json, []) });

route("GET", "/api/app/recruitment/vacancies", [...A], async (c) => {
  const a = await need(c, "manager", "reviewer");
  const ids = await scopeOf(c, a);
  return ok({ vacancies: (await listVacancies(c.db, c.url.searchParams.get("archived") === "1")).filter((v) => !ids || ids.includes(v.id)).map(vacancyView) });
});
route("POST", "/api/app/recruitment/vacancies", [...A], async (c) => {
  await need(c, "manager");
  const b = await c.body();
  const { f, programmes } = await vacancyFields(c, b);
  const at = nowIso();
  let slug = slugify(f.title);
  if (await vacancyBySlug(c.db, slug)) slug = `${slug}-${b64u(4).toLowerCase().replace(/[^a-z0-9]/g, "x")}`;
  const v: Vacancy = { id: crypto.randomUUID(), slug, ...f, compensation_approved: 0, status: "draft", version: 1, created_by: c.user.id, created_at: at, updated_by: c.user.id, updated_at: at, published_at: null, duplicated_from: null };
  await createVacancy(c.db, v);
  await addTeam(c.db, v.id, c.user.id, c.user.id, at);
  if (programmes) await setVacancyProgrammes(c.db, v.id, programmes);
  await c.audit("recruitment.vacancy_created", "vacancy", v.id, { title: v.title, kind: v.kind });
  return ok({ vacancy: vacancyView((await getVacancy(c.db, v.id))!) }, 201);
});
route("GET", "/api/app/recruitment/vacancies/:id", [...A], async (c) => {
  const a = await need(c, "manager", "reviewer");
  const v = await vacancyFor(c, c.params.id, a);
  const versions = await assessmentsFor(c.db, v.id);
  return ok({ vacancy: vacancyView(v), team: await teamOf(c.db, v.id), programmes: await vacancyProgrammes(c.db, v.id),
    assessments: await Promise.all(versions.map(async (x) => ({ ...x, rubric: parseJsonCol<Competency[]>(x.rubric_json, []), items: await itemsOf(c.db, x.id) }))) });
});
route("PATCH", "/api/app/recruitment/vacancies/:id", [...A], async (c) => {
  const a = await need(c, "manager");
  const v = await vacancyFor(c, c.params.id, a);
  if (v.status === "closed" || v.status === "archived") throw new ApiError(409, "closed", "Reopen the vacancy before editing it.");
  const b = await c.body();
  const { f, programmes } = await vacancyFields(c, b);
  // Approving pay wording for public display is the Owner's decision (D-R9); any change to it withdraws the approval.
  const approved = c.isOwner && b.compensationApproved === true ? 1 : f.compensation_text === v.compensation_text ? v.compensation_approved : 0;
  await updateVacancy(c.db, v.id, { ...f, compensation_approved: approved, version: v.version + 1, updated_by: c.user.id, updated_at: nowIso() });
  if (programmes) await setVacancyProgrammes(c.db, v.id, programmes);
  await c.audit("recruitment.vacancy_updated", "vacancy", v.id, { version: v.version + 1, compensationApproved: !!approved });
  return ok({ vacancy: vacancyView((await getVacancy(c.db, v.id))!) });
});
route("POST", "/api/app/recruitment/vacancies/:id/status", [...A], async (c) => {
  const a = await need(c, "manager");
  const v = await vacancyFor(c, c.params.id, a);
  const b = await c.body();
  const action = String(b.action ?? "") as keyof typeof VACANCY_ACTIONS;
  if (!(action in VACANCY_ACTIONS)) throw new ApiError(400, "invalid", "Unknown action.");
  const reason = text(b.reason, 500) || null;
  if (action === "publish") {
    // Publishing makes a vacancy public (D-R6): the authenticator code, a department, an active role assessment, and
    // for teaching roles at least one programme.
    await requireStrongAuth(c, "recruitment.vacancy_publish", v.id);
    const problems: string[] = [];
    // Careers go-live: a catalogue school stands in for a department, and a planned specialisation for a programme.
    if (!v.department_slug && !v.school_slug) problems.push("choose a department");
    if (!(await activeAssessment(c.db, v.id))) problems.push("activate a role assessment");
    if (v.kind === "instructor" && !(await vacancyProgrammes(c.db, v.id)).length && !v.planned_programme) problems.push("choose the programmes this teaching role covers");
    if (v.closes_at && Date.parse(v.closes_at) <= Date.now()) problems.push("set a closing date in the future");
    if (problems.length) throw new ApiError(400, "not_ready", `Before publishing, ${problems.join(", ")}.`);
  } else if (!reason) throw new ApiError(400, "invalid", "Reason is required.");
  if (!(await moveVacancy(c.db, v.id, VACANCY_ACTIONS[action], VACANCY_TARGET[action], c.user.id, nowIso()))) throw new ApiError(409, "changed", `A ${v.status} vacancy cannot be ${action === "reopen" ? "reopened" : action === "archive" ? "archived" : `${action}d`}.`);
  await c.audit(`recruitment.vacancy_${action}`, "vacancy", v.id, { from: v.status, to: VACANCY_TARGET[action], reason });
  return ok({ vacancy: vacancyView((await getVacancy(c.db, v.id))!) });
});
route("PUT", "/api/app/recruitment/vacancies/:id/team", [...A], async (c) => {
  const a = await need(c, "manager");
  const v = await vacancyFor(c, c.params.id, a);
  const b = await c.body();
  const uid = String(b.userId ?? "");
  const at = nowIso();
  if (b.member === false) { await endTeam(c.db, v.id, uid, c.user.id, at); await c.audit("recruitment.team_removed", "vacancy", v.id, { user: uid }); return ok({ team: await teamOf(c.db, v.id) }); }
  if (!(await getAccess(c.db, uid))) throw new ApiError(400, "invalid", "Only people with a recruitment role (granted by the Owner) can join a vacancy team.");
  await addTeam(c.db, v.id, uid, c.user.id, at);
  await c.audit("recruitment.team_added", "vacancy", v.id, { user: uid });
  return ok({ team: await teamOf(c.db, v.id) });
});

// A new DRAFT copied from an earlier vacancy (any status, archived included): its details, programmes and its latest
// assessment as a draft version 1. Nothing is published; dates and pay approval are not copied.
route("POST", "/api/app/recruitment/vacancies/:id/duplicate", [...A], async (c) => {
  const a = await need(c, "manager");
  const src = await vacancyFor(c, c.params.id, a);
  const at = nowIso();
  const title = `${src.title} (copy)`.slice(0, 120);
  let slug = slugify(title);
  if (await vacancyBySlug(c.db, slug)) slug = `${slug}-${b64u(4).toLowerCase().replace(/[^a-z0-9]/g, "x")}`;
  // school_name is joined for display (not a column); seed_key identifies the seeded original, so a copy has none.
  const { department_name: _d, applications: _n, school_name: _s, ...base } = src; void _d; void _n; void _s;
  const v: Vacancy = { ...base, seed_key: null, id: crypto.randomUUID(), slug, title, opens_at: null, closes_at: null, compensation_approved: 0, status: "draft", version: 1, created_by: c.user.id, created_at: at,
    updated_by: c.user.id, updated_at: at, published_at: null, duplicated_from: src.id };
  await createVacancy(c.db, v);
  await addTeam(c.db, v.id, c.user.id, c.user.id, at);
  const progs = await vacancyProgrammes(c.db, src.id);
  if (progs.length) await setVacancyProgrammes(c.db, v.id, progs.map((p) => ({ slug: p.programme_slug, name: p.name_snapshot })));
  const from = (await activeAssessment(c.db, src.id)) ?? (await assessmentsFor(c.db, src.id))[0] ?? null;
  if (from) {
    const id = crypto.randomUUID();
    await createAssessment(c.db, { id, vacancy_id: v.id, version: 1, status: "draft", objectives: from.objectives, time_limit_min: from.time_limit_min, pass_mark: from.pass_mark, opens_at: null, closes_at: null,
      rubric_json: from.rubric_json, rubric_version: 1, created_by: c.user.id, created_at: at, updated_at: at, activated_at: null, activated_by: null });
    await saveDraft(c.db, { id, objectives: from.objectives, time_limit_min: from.time_limit_min, pass_mark: from.pass_mark, opens_at: null, closes_at: null, rubric_json: from.rubric_json, updated_at: at,
      objective_time_limit_min: from.objective_time_limit_min ?? null },
      (await itemsOf(c.db, from.id)).map((i) => ({ ...i, id: crypto.randomUUID(), assessment_id: id })));
  }
  await c.audit("recruitment.vacancy_duplicated", "vacancy", v.id, { from: src.id, assessmentCopied: !!from });
  return ok({ vacancy: vacancyView((await getVacancy(c.db, v.id))!) }, 201);
});
// The vacancy's audit history (who created, changed, published, paused, closed, archived or duplicated it, and when).
route("GET", "/api/app/recruitment/vacancies/:id/history", [...A], async (c) => {
  const a = await need(c, "manager", "reviewer");
  const v = await vacancyFor(c, c.params.id, a);
  return ok({ history: (await vacancyAudit(c.db, v.id)).map((h) => ({ ...h, detail: parseJsonCol(h.detail, {}) })) });
});

// ---------- assessments (versioned per vacancy; an active version never changes) ----------
route("POST", "/api/app/recruitment/vacancies/:id/assessments", [...A], async (c) => {
  const a = await need(c, "manager");
  const v = await vacancyFor(c, c.params.id, a);
  const from = (await c.body()).copyFrom ? await getAssessment(c.db, String((await c.body()).copyFrom)) : null;
  if (from && from.vacancy_id !== v.id) throw notFound("That assessment");
  const at = nowIso();
  const id = crypto.randomUUID();
  const version = await nextAssessmentVersion(c.db, v.id);
  await createAssessment(c.db, { id, vacancy_id: v.id, version, status: "draft", objectives: from?.objectives ?? null, time_limit_min: from?.time_limit_min ?? null, pass_mark: from?.pass_mark ?? 60,
    opens_at: null, closes_at: null, rubric_json: from?.rubric_json ?? "[]", rubric_version: version, created_by: c.user.id, created_at: at, updated_at: at, activated_at: null, activated_by: null,
    objective_time_limit_min: from?.objective_time_limit_min ?? null });
  if (from) await saveDraft(c.db, { id, objectives: from.objectives, time_limit_min: from.time_limit_min, pass_mark: from.pass_mark, opens_at: null, closes_at: null, rubric_json: from.rubric_json, updated_at: at,
    objective_time_limit_min: from.objective_time_limit_min ?? null },
    (await itemsOf(c.db, from.id)).map((i) => ({ ...i, id: crypto.randomUUID(), assessment_id: id })));
  await c.audit("recruitment.assessment_created", "assessment", id, { vacancy: v.id, version, copiedFrom: from?.id ?? null });
  return ok({ assessment: await getAssessment(c.db, id) }, 201);
});
async function assessmentFor(c: Ctx, id: string, a: Access) {
  const x = await getAssessment(c.db, id);
  if (!x) throw notFound("That assessment");
  await vacancyFor(c, x.vacancy_id, a);
  return x;
}
route("PUT", "/api/app/recruitment/assessments/:id", [...A], async (c) => {
  const a = await need(c, "manager");
  const x = await assessmentFor(c, c.params.id, a);
  if (x.status !== "draft") throw new ApiError(409, "locked", "Only a draft version can be edited. Create a new version instead.");
  const b = await c.body();
  const ch = new Checker();
  const rubric: Competency[] = (Array.isArray(b.rubric) ? b.rubric : []).slice(0, 12).map((r: Record<string, unknown>) => ({ key: slugify(text(r.key || r.label, 40)), label: ch.req(r.label, "Competency name", 80), weight: Number(r.weight) }));
  const items: Item[] = (Array.isArray(b.items) ? b.items : []).slice(0, 40).map((i: Record<string, unknown>, n: number) => {
    const kind = ch.oneOf(i.kind, ["mcq", "short", "written", "scenario", "practical"] as const, "a question type");
    const options = kind === "mcq" ? list(i.options, 8, 300) : [];
    return { id: crypto.randomUUID(), assessment_id: x.id, position: n + 1, kind, competency: slugify(text(i.competency, 40)), prompt: ch.req(i.prompt, "Question", 3000),
      options_json: kind === "mcq" ? JSON.stringify(options) : null, answer_key: kind === "mcq" || kind === "short" ? text(i.answerKey, 300) || null : null,
      max_points: ch.int(i.maxPoints ?? 10, 1, 100, "Points"), guide: text(i.guide, 2000) || null,
      // Careers go-live: the section (written, objective, essay) and an optional word limit; kept when a version is copied.
      section: kind === "mcq" ? "objective" : i.section === "essay" ? "essay" : "written",
      word_limit: i.wordLimit === undefined || i.wordLimit === null || i.wordLimit === "" ? null : ch.int(i.wordLimit, 20, 3000, "Word limit") };
  });
  const time = b.timeLimitMin === null || b.timeLimitMin === "" || b.timeLimitMin === undefined ? null : ch.int(b.timeLimitMin, 5, 240, "Time limit (minutes)");
  // The multiple-choice section's own limit; when the screen does not send it, the draft keeps its current value.
  const objectiveMin = b.objectiveTimeLimitMin === undefined ? x.objective_time_limit_min ?? null : b.objectiveTimeLimitMin === null || b.objectiveTimeLimitMin === "" ? null : ch.int(b.objectiveTimeLimitMin, 5, 120, "Objective test time limit (minutes)");
  const pass = ch.int(b.passMark ?? 60, 0, 100, "Minimum passing score");
  const opens = isoOrNull(ch, b.opensAt, "Assessment opening"), closes = isoOrNull(ch, b.closesAt, "Assessment closing");
  ch.done();
  if (!(await saveDraft(c.db, { id: x.id, objectives: text(b.objectives, 2000) || null, time_limit_min: time, pass_mark: pass, opens_at: opens, closes_at: closes, rubric_json: JSON.stringify(rubric), updated_at: nowIso(), objective_time_limit_min: objectiveMin }, items)))
    throw new ApiError(409, "locked", "This version is no longer a draft.");
  await c.audit("recruitment.assessment_saved", "assessment", x.id, { items: items.length, competencies: rubric.map((r) => `${r.key}:${r.weight}`) });
  return ok({ problems: rubricProblems(rubric, items) });
});
route("POST", "/api/app/recruitment/assessments/:id/activate", [...A], async (c) => {
  const a = await need(c, "manager");
  const x = await assessmentFor(c, c.params.id, a);
  const problems = rubricProblems(parseJsonCol<Competency[]>(x.rubric_json, []), await itemsOf(c.db, x.id));
  if (problems.length) throw new ApiError(400, "not_ready", problems.join(" "));
  if (!(await activate(c.db, x.id, x.vacancy_id, c.user.id, nowIso()))) throw new ApiError(409, "changed", "Only a draft version can be activated.");
  await c.audit("recruitment.assessment_activated", "assessment", x.id, { vacancy: x.vacancy_id, version: x.version });
  return ok({});
});

// AI-drafted questions for a DRAFT assessment, from the vacancy's own description, skills and rubric. The suggestions
// are returned to the manager to edit, keep or discard; nothing is saved and nothing reaches applicants until a person
// saves and activates the version. Counts against the daily AI cap.
const DRAFT_RULES = `You draft assessment questions for ONE job vacancy at Skill Mountain Academy, an online skills institution.
Use only the vacancy details given as data. Questions must test job-relevant knowledge and practical judgement for this role, never personal characteristics, and must be answerable in writing.
Reply with ONE JSON object and nothing else: {"items": [{"kind": "written" | "scenario" | "practical" | "short", "competency": "<one of the given competency keys>", "prompt": "<the question>", "guide": "<what a strong answer shows>", "maxPoints": <integer 5 to 20>}]} with 3 to 6 items.`;
route("POST", "/api/app/recruitment/assessments/:id/draft-questions", [...A], async (c) => {
  const a = await need(c, "manager");
  const x = await assessmentFor(c, c.params.id, a);
  if (x.status !== "draft") throw new ApiError(409, "locked", "Questions can be drafted only for a draft version.");
  if (!c.env.AI) throw new ApiError(503, "ai_unavailable", "AI drafting is not available. Write the questions yourself or start from a template.");
  const policy = await recruitmentPolicy(c.db);
  if (!policy.aiDailyCap || !(await new Repo(c.db).hit(`recruit-ai:${nowIso().slice(0, 10)}`, policy.aiDailyCap, 86400))) throw new ApiError(429, "ai_cap", "Today's AI allowance for recruitment is used up. Try again tomorrow.");
  const v = (await getVacancy(c.db, x.vacancy_id))!;
  const rubric = parseJsonCol<Competency[]>(x.rubric_json, []);
  if (!rubric.length) throw new ApiError(400, "no_rubric", "Add the competencies and their weights first, so questions can be drafted for each.");
  const data = { title: v.title, kind: v.kind, level: v.experience_level, summary: v.summary, description: (v.description ?? "").slice(0, 2000), responsibilities: parseJsonCol(v.responsibilities_json, []),
    skillsRequired: parseJsonCol(v.skills_required_json, []), programmes: (await vacancyProgrammes(c.db, v.id)).map((p) => p.name_snapshot), competencies: rubric.map((r) => ({ key: r.key, label: r.label, weight: r.weight })) };
  const reply = await runModel(c.env, [{ role: "system", content: DRAFT_RULES }, { role: "user", content: JSON.stringify(data) }], 1200).catch(() => null);
  const j = reply ? parseJson(reply) : null;
  const keys = new Set(rubric.map((r) => r.key));
  const items = (Array.isArray(j?.items) ? (j!.items as Record<string, unknown>[]) : []).slice(0, 8).map((i) => ({
    kind: ["written", "scenario", "practical", "short"].includes(String(i.kind)) ? String(i.kind) : "written", competency: keys.has(String(i.competency)) ? String(i.competency) : rubric[0].key,
    prompt: text(i.prompt, 1500), guide: text(i.guide, 1000), maxPoints: Math.max(5, Math.min(20, Math.round(Number(i.maxPoints) || 10))) })).filter((i) => i.prompt.length >= 15);
  await c.audit("recruitment.questions_drafted", "assessment", x.id, { suggestions: items.length });
  if (!items.length) throw new ApiError(502, "ai_unreadable", "The AI could not draft usable questions this time. Try again, or write them yourself.");
  return ok({ items, note: "AI-drafted suggestions. Review and edit every question before saving; nothing is used until you save and activate this version." });
});

// Ranking: ONE vacancy and ONE assessment version at a time (never across roles). Decision support only.
route("GET", "/api/app/recruitment/vacancies/:id/rankings", [...A], async (c) => {
  const a = await need(c, "manager", "reviewer");
  const v = await vacancyFor(c, c.params.id, a);
  const chosen = c.url.searchParams.get("assessment");
  const x = chosen ? await getAssessment(c.db, chosen) : (await activeAssessment(c.db, v.id)) ?? (await assessmentsFor(c.db, v.id))[0] ?? null;
  if (!x || x.vacancy_id !== v.id) return ok({ assessment: null, rows: [] });
  // Uncertain evaluations (flagged, or incomplete) are listed for human review and ranked only once a person has
  // reviewed them (a human score row clears the flag). Filters narrow what is SHOWN; ranks stay those of the full
  // ranking, so a filtered view never renumbers candidates.
  const { rubric, rows, awaitingReview } = await computeRanking(c.db, v.id, x);
  const q = c.url.searchParams;
  const minYears = q.get("minYears") ? Number(q.get("minYears")) : null;
  const shown = rows.filter((r) => (!q.get("stage") || r.status === q.get("stage")) && (!q.get("programme") || r.programmes.includes(q.get("programme")!))
    && (minYears === null || (r.years ?? 0) >= minYears) && (!q.get("interview") || (q.get("interview") === "none" ? !r.interview : r.interview === q.get("interview")))
    && (!q.get("from") || (r.appliedAt ?? "") >= q.get("from")!) && (!q.get("to") || (r.appliedAt ?? "") < q.get("to")!));
  const sort = q.get("sort");
  if (sort === "lowest") shown.reverse();
  else if (sort === "experience") shown.sort((a, b) => (b.years ?? -1) - (a.years ?? -1));
  else if (sort === "applied") shown.sort((a, b) => (a.appliedAt ?? "").localeCompare(b.appliedAt ?? ""));
  return ok({ assessment: { id: x.id, version: x.version, rubric, passMark: x.pass_mark }, rows: shown, total: rows.length, awaitingReview,
    method: "Overall score, then each competency from the highest weight down; candidates equal on every figure share a rank (tied). Flagged evaluations are ranked after human review." });
});

// Earlier rankings for this vacancy and version (append-only snapshots, newest first) for audit.
route("GET", "/api/app/recruitment/vacancies/:id/rankings/history", [...A], async (c) => {
  const a = await need(c, "manager", "reviewer");
  const v = await vacancyFor(c, c.params.id, a);
  const chosen = c.url.searchParams.get("assessment");
  const x = chosen ? await getAssessment(c.db, chosen) : (await activeAssessment(c.db, v.id)) ?? (await assessmentsFor(c.db, v.id))[0] ?? null;
  if (!x || x.vacancy_id !== v.id) return ok({ snapshots: [] });
  return ok({ snapshots: (await rankingHistory(c.db, v.id, x.id)).map((r) => ({ ...r, rows: parseJsonCol(r.rows_json, {}) })) });
});

// ---------- applications ----------
route("GET", "/api/app/recruitment/applications", [...A], async (c) => {
  const a = await need(c, "manager", "reviewer");
  const q = c.url.searchParams;
  const ids = await scopeOf(c, a);
  const { limit, offset } = page(c.url, 100);
  const vacancy = q.get("vacancy");
  if (vacancy === "general" && !a.owner && a.role !== "manager") throw forbidden();
  const r = await listApplications(c.db, { vacancyIds: vacancy === "general" ? null : ids, vacancy, status: q.get("status"), q: text(q.get("q"), 80) || null, country: q.get("country"),
    programme: q.get("programme"), assessment: q.get("assessment"), sort: q.get("sort"), limit, offset });
  return ok({ applications: r.rows, total: r.total, limit, offset });
});
route("GET", "/api/app/recruitment/applications/:id", [...A], async (c) => {
  const a = await need(c, "manager", "reviewer");
  const app = await applicationFor(c, c.params.id, a);
  const [p, v, t] = await Promise.all([getApplicant(c.db, app.applicant_id), app.vacancy_id ? getVacancy(c.db, app.vacancy_id) : null, attemptFor(c.db, app.id)]);
  const asm = t ? await getAssessment(c.db, t.assessment_id) : null;
  const ivs = await interviewsOf(c.db, app.id);
  return ok({
    application: { ...app, skills: parseJsonCol<string[]>(app.skills_json, []), consent: parseJsonCol(app.consent_json, null) },
    applicant: p && { id: p.id, fullName: p.full_name, email: p.email, phone: p.phone, country: p.country, city: p.city, links: parseJsonCol(p.links_json, {}), anonymised: !!p.anonymised_at },
    vacancy: v && { id: v.id, title: v.title, kind: v.kind, slug: v.slug },
    stageLabels: STAFF_LABEL,
    programmes: await programmesOf(c.db, app.id), documents: (await documentsOf(c.db, app.id)).map((d) => ({ id: d.id, kind: d.kind, name: d.file_name, size: d.size, uploadedAt: d.uploaded_at })),
    attempt: t, assessment: asm && { id: asm.id, version: asm.version, rubric: parseJsonCol<Competency[]>(asm.rubric_json, []), passMark: asm.pass_mark, items: (await itemsOf(c.db, asm.id)).map((i) => ({ id: i.id, kind: i.kind, competency: i.competency, prompt: i.prompt, maxPoints: i.max_points })) },
    responses: t ? Object.fromEntries((await responsesOf(c.db, t.id)).map((r) => [r.item_id, r.answer])) : {},
    scores: t ? (await scoresOf(c.db, t.id)).map((s) => ({ ...s, competencies: parseJsonCol(s.competencies_json, {}), items: parseJsonCol(s.items_json, []), strengths: parseJsonCol(s.strengths_json, []), gaps: parseJsonCol(s.gaps_json, []),
      interviewQuestions: parseJsonCol(s.interview_questions_json, []), reviewReasons: parseJsonCol(s.review_reasons_json, []) })) : [],
    history: await stageHistory(c.db, app.id), notes: await notesOf(c.db, app.id), reviews: await reviewsOf(c.db, app.id),
    interviews: await Promise.all(ivs.map(async (i) => ({ ...i, proposedSlots: parseJsonCol(i.proposed_slots_json, []), questions: parseJsonCol(i.questions_json, []), panel: await panelOf(c.db, i.id),
      documents: (await interviewDocuments(c.db, i.id)).map((d) => ({ id: d.id, name: d.file_name, size: d.size, uploadedAt: d.uploaded_at })),
      evaluations: (await evaluationsOf(c.db, i.id)).map((e) => ({ ...e, scores: parseJsonCol(e.scores_json, {}) })) }))),
    decision: await decisionFor(c.db, app.id), access: a,
  });
});
route("GET", "/api/app/recruitment/applications/:id/documents/:docId", [...A], async (c) => {
  const a = await need(c, "manager", "reviewer");
  const app = await applicationFor(c, c.params.id, a);
  const d = await getDocument(c.db, c.params.docId);
  if (!d || d.application_id !== app.id) throw notFound("That document");
  await c.audit("recruitment.document_viewed", "application", app.id, { document: d.id, kind: d.kind });
  return sendFile(c, d.file_key, d.file_name);
});
// Plain, score-free messages to the applicant for the stages they should hear about.
async function tellStage(c: Ctx, app: Application, to: string) {
  const p = await getApplicant(c.db, app.applicant_id);
  if (!p || p.anonymised_at) return;
  const greet = `Dear ${esc((p.full_name ?? "").split(" ")[0] || "applicant")}`;
  const why = (await stageHistory(c.db, app.id)).filter((h) => h.to_status === to).pop()?.reason ?? "";
  const msg: Record<string, [string, string]> = {
    shortlisted: ["You have been shortlisted", `<p>Good news: application <b>${esc(app.ref)}</b> has been shortlisted. We will contact you about the next step shortly.</p>`],
    info_requested: ["More information needed", `<p>To continue reviewing application <b>${esc(app.ref)}</b>, we need some more information from you:</p><p>${esc(why)}</p><p>Open your application from the careers page, add the information and press "Send the information".</p>`],
    not_selected: ["Update on your application", `<p>Thank you for your interest in Skill Mountain Academy. After careful review by our team, we will not be progressing application <b>${esc(app.ref)}</b> further. We appreciate the time you gave us.</p>`],
    closed: ["Application closed", `<p>Application <b>${esc(app.ref)}</b> has been closed. Thank you for your interest in Skill Mountain Academy.</p>`],
    offer_accepted: ["Welcome to Skill Mountain Academy", `<p>Thank you for accepting. Your onboarding continues through the staff invitation you received.</p>`],
  };
  const m = msg[to];
  // The kind matches the Owner's per-message switches (NOTIFICATION_KINDS).
  if (m) c.exec.waitUntil(tellApplicant(c, p.email, app.id, to, m[0], letter(m[0], greet, m[1], "notification")));
}
route("POST", "/api/app/recruitment/applications/:id/stage", [...A], async (c) => {
  const a = await need(c, "manager", "reviewer");
  const app = await applicationFor(c, c.params.id, a);
  const b = await c.body();
  const to = String(b.to ?? "") as AppStatus;
  if (!STATUSES.includes(to)) throw new ApiError(400, "invalid", "Unknown stage.");
  const why = stageRefusal(a, app.status as AppStatus, to);
  if (why) throw new ApiError(403, "stage_refused", why);
  if (["offer_accepted", "hired"].includes(to) && (await decisionFor(c.db, app.id))?.status !== "approved") throw new ApiError(409, "no_decision", "This stage needs a hiring decision approved by the Owner.");
  const reason = text(b.reason, 1000) || null;
  if (NEEDS_REASON.includes(to) && !reason) throw new ApiError(400, "invalid", "A reason is required for this stage.");
  if (!(await moveApplication(c.db, app.id, app.status, to, c.user.id, reason, nowIso()))) throw new ApiError(409, "changed", "This application changed. Reload and try again.");
  await c.audit("recruitment.stage_changed", "application", app.id, { from: app.status, to, reason });
  await tellStage(c, app, to);
  return ok({});
});
route("POST", "/api/app/recruitment/applications/:id/notes", [...A], async (c) => {
  const a = await need(c, "manager", "reviewer");
  const app = await applicationFor(c, c.params.id, a);
  const body = text((await c.body()).body, 4000);
  if (!body) throw new ApiError(400, "invalid", "Write a note.");
  await addNote(c.db, app.id, c.user.id, body, nowIso());
  await c.audit("recruitment.note_added", "application", app.id);
  return ok({}, 201);
});
// A human correction never replaces the AI evaluation: it is a NEW score row with a reason; both are kept.
route("POST", "/api/app/recruitment/applications/:id/override", [...A], async (c) => {
  const a = await need(c, "manager", "reviewer");
  const app = await applicationFor(c, c.params.id, a);
  const t = await attemptFor(c.db, app.id);
  const prev = t ? await latestScore(c.db, t.id) : null;
  const asm = t ? await getAssessment(c.db, t.assessment_id) : null;
  if (!t || !asm || !prev) throw new ApiError(409, "no_score", "There is no assessment score to review yet.");
  const b = await c.body();
  const reason = text(b.reason, 1000);
  if (reason.length < 10) throw new ApiError(400, "invalid", "Explain the change (at least 10 characters).");
  const rubric = parseJsonCol<Competency[]>(asm.rubric_json, []);
  const given = (b.competencies ?? {}) as Record<string, unknown>;
  const competencies: Record<string, number | null> = { ...parseJsonCol<Record<string, number | null>>(prev.competencies_json, {}) };
  for (const r of rubric) if (given[r.key] !== undefined) {
    const n = Number(given[r.key]);
    if (!Number.isFinite(n) || n < 0 || n > 100) throw new ApiError(400, "invalid", "Competency scores must be between 0 and 100.");
    competencies[r.key] = Math.round(n * 10) / 10;
  }
  const { overall } = combine(rubric, rubric.map((r) => ({ itemId: r.key, competency: r.key, points: competencies[r.key] ?? null, max: 100, evidence: [], note: "" })));
  const at = nowIso();
  const id = crypto.randomUUID();
  await addScore(c.db, { ...prev, id, source: "human", model: null, prompt_version: null, overall, competencies_json: JSON.stringify(competencies), needs_review: overall === null ? 1 : 0,
    review_reasons_json: overall === null ? JSON.stringify(["incomplete_score"]) : "[]", supersedes_id: prev.id, override_reason: reason, created_by: c.user.id, created_at: at });
  await setScoreStatus(c.db, t.id, overall === null ? "needs_review" : "scored");
  await snapshotRanking(c.db, app.id, asm.id, `Score corrected for ${app.ref}: ${reason}`.slice(0, 500), c.user.id).catch(() => undefined);
  await c.audit("recruitment.score_overridden", "application", app.id, { from: { overall: prev.overall, competencies: parseJsonCol(prev.competencies_json, {}), score: prev.id }, to: { overall, competencies, score: id }, reason });
  return ok({ overall });
});
// Reasonable accommodation: extra assessment time for this applicant, granted by a person before the attempt starts.
route("POST", "/api/app/recruitment/applications/:id/accommodation", [...A], async (c) => {
  const a = await need(c, "manager", "reviewer");
  const app = await applicationFor(c, c.params.id, a);
  const b = await c.body();
  const ch = new Checker();
  const minutes = ch.int(b.extraMinutes, 0, 240, "Extra minutes");
  const reason = ch.req(b.reason, "Reason", 500);
  ch.done();
  if (await attemptFor(c.db, app.id)) throw new ApiError(409, "started", "The assessment has already started; extra time can be granted only before it starts.");
  await updateApplication(c.db, app.id, { extra_minutes: minutes, updated_at: nowIso() });
  await c.audit("recruitment.accommodation_granted", "application", app.id, { extraMinutes: minutes, reason });
  return ok({ extraMinutes: minutes });
});
route("POST", "/api/app/recruitment/applications/:id/rescore", [...A], async (c) => {
  const a = await need(c, "manager");
  const app = await applicationFor(c, c.params.id, a);
  const t = await attemptFor(c.db, app.id);
  if (!t || t.status === "in_progress") throw new ApiError(409, "not_submitted", "The assessment has not been submitted.");
  await setScoreStatus(c.db, t.id, "pending");
  await c.audit("recruitment.rescore_requested", "application", app.id, { reason: text((await c.body()).reason, 500) || null });
  return ok({ result: await scoreAttempt(c.env, c.db, t.id) });
});
route("POST", "/api/app/recruitment/reviews/:id/resolve", [...A], async (c) => {
  const a = await need(c, "manager", "reviewer");
  const b = await c.body();
  const app = await applicationFor(c, String(b.applicationId ?? ""), a);
  const resolution = text(b.resolution, 2000);
  if (resolution.length < 5) throw new ApiError(400, "invalid", "Describe the outcome of the review.");
  if (!(await resolveReview(c.db, c.params.id, app.id, c.user.id, resolution, nowIso()))) throw notFound("That open review request");
  await c.audit("recruitment.review_resolved", "application", app.id, { request: c.params.id });
  return ok({});
});

// ---------- interviews ----------
async function panelIds(c: Ctx, raw: unknown) {
  const staff = new Set((await activeStaff(c.db)).map((s) => s.id));
  const ids = [...new Set((Array.isArray(raw) ? raw : []).map(String))].slice(0, 8);
  if (ids.some((id) => !staff.has(id))) throw new ApiError(400, "invalid", "Interviewers must be active staff.");
  return ids;
}
route("POST", "/api/app/recruitment/applications/:id/interviews", [...A], async (c) => {
  const a = await need(c, "manager", "reviewer");
  const app = await applicationFor(c, c.params.id, a);
  if (!["shortlisted", "interview_invited", "interview_scheduled", "interview_completed", "practical_evaluation"].includes(app.status)) throw new ApiError(409, "not_shortlisted", "Shortlist the candidate before inviting them to an interview.");
  const b = await c.body();
  const ch = new Checker();
  const round = ch.req(b.round, "Interview round", 80);
  const slots = (Array.isArray(b.proposedSlots) ? b.proposedSlots : []).slice(0, 6).map((s) => isoOrNull(ch, s, "Proposed time")).filter(Boolean) as string[];
  const scheduled = isoOrNull(ch, b.scheduledAt, "Interview time");
  const duration = ch.int(b.durationMin ?? 45, 15, 240, "Duration");
  ch.done();
  const panel = await panelIds(c, b.panel);
  const at = nowIso();
  const id = crypto.randomUUID();
  await createInterview(c.db, { id, application_id: app.id, round, status: scheduled ? "scheduled" : "proposed", proposed_slots_json: JSON.stringify(slots), scheduled_at: scheduled, duration_min: duration,
    location: text(b.location, 300) || null, outcome: null, questions_json: JSON.stringify(list(b.questions, 20, 600)), created_by: c.user.id, created_at: at, updated_at: at }, panel);
  const to = scheduled ? "interview_scheduled" : "interview_invited";
  if (app.status !== to && ["shortlisted", "interview_invited"].includes(app.status)) await moveApplication(c.db, app.id, app.status, to, c.user.id, `Interview: ${round}`, at);
  await c.audit("recruitment.interview_created", "application", app.id, { interview: id, round, scheduled, panel });
  const p = await getApplicant(c.db, app.applicant_id);
  const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" }) + " (Lagos time)";
  if (p && !p.anonymised_at) c.exec.waitUntil(tellApplicant(c, p.email, app.id, "interview_invitation", "Interview invitation", letter("Interview invitation", `Dear ${esc((p.full_name ?? "").split(" ")[0] || "applicant")}`,
    `<p>We would like to invite you to an interview (${esc(round)}) for application <b>${esc(app.ref)}</b>.</p>${scheduled ? `<p><b>${esc(when(scheduled))}</b>, about ${duration} minutes.</p>` : slots.length ? `<p>Proposed times:</p><ul>${slots.map((s) => `<li>${esc(when(s))}</li>`).join("")}</ul><p>Please reply to this email with the time that suits you.</p>` : ""}${b.location ? `<p>Where: ${esc(text(b.location, 300))}</p>` : ""}`, "notification")));
  return ok({ interview: await getInterview(c.db, id) }, 201);
});
async function interviewAccess(c: Ctx, id: string) {
  const i = await getInterview(c.db, id);
  if (!i) throw notFound("That interview");
  const a = await accessOf(c);
  const app = (await getApplication(c.db, i.application_id))!;
  const team = a.owner || (app.vacancy_id ? await onTeam(c.db, app.vacancy_id, c.user.id) : a.role === "manager");
  const panel = await onPanel(c.db, i.id, c.user.id);
  if (!team && !panel) throw new ApiError(403, "recruitment_forbidden", "You are not on this interview's panel.");
  return { i, app, team: !!team, panel };
}
route("PATCH", "/api/app/recruitment/interviews/:id", [...A], async (c) => {
  const { i, app, team } = await interviewAccess(c, c.params.id);
  if (!team) throw new ApiError(403, "recruitment_forbidden", "Only the recruitment team can change an interview.");
  const b = await c.body();
  const ch = new Checker();
  const scheduled = b.scheduledAt === undefined ? i.scheduled_at : isoOrNull(ch, b.scheduledAt, "Interview time");
  const status = b.status === undefined ? (scheduled ? "scheduled" : i.status) : ch.oneOf(b.status, ["proposed", "scheduled", "completed", "cancelled"] as const, "an interview status");
  ch.done();
  if (b.panel !== undefined) await setPanel(c.db, i.id, await panelIds(c, b.panel));
  await updateInterview(c.db, i.id, { scheduled_at: scheduled, status, location: b.location === undefined ? i.location : text(b.location, 300) || null, outcome: b.outcome === undefined ? i.outcome : text(b.outcome, 2000) || null,
    questions_json: b.questions === undefined ? i.questions_json : JSON.stringify(list(b.questions, 20, 600)), updated_at: nowIso() });
  const at = nowIso();
  if (status === "scheduled" && ["shortlisted", "interview_invited"].includes(app.status)) await moveApplication(c.db, app.id, app.status, "interview_scheduled", c.user.id, `Interview scheduled: ${i.round}`, at);
  if (status === "completed" && app.status === "interview_scheduled") await moveApplication(c.db, app.id, app.status, "interview_completed", c.user.id, `Interview completed: ${i.round}`, at);
  await c.audit("recruitment.interview_updated", "application", app.id, { interview: i.id, status, scheduled });
  const p = await getApplicant(c.db, app.applicant_id);
  if (p && !p.anonymised_at && scheduled && scheduled !== i.scheduled_at && status === "scheduled")
    c.exec.waitUntil(tellApplicant(c, p.email, app.id, i.scheduled_at ? "interview_rescheduled" : "interview_invitation", i.scheduled_at ? "Interview rescheduled" : "Interview scheduled", letter(i.scheduled_at ? "Interview rescheduled" : "Interview scheduled",
      `Dear ${esc((p.full_name ?? "").split(" ")[0] || "applicant")}`, `<p>Your interview (${esc(i.round)}) for application <b>${esc(app.ref)}</b> is now on <b>${esc(new Date(scheduled).toLocaleString("en-GB", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" }))} (Lagos time)</b>.</p>`, "notification")));
  return ok({ interview: await getInterview(c.db, i.id) });
});
route("GET", "/api/app/recruitment/my-interviews", ["admin", "instructor"], async (c) => ok({ interviews: await myInterviews(c.db, c.user.id) }));
// What an interviewer sees: the application and the latest assessment summary, never rankings or internal notes.
route("GET", "/api/app/recruitment/interviews/:id", ["admin", "instructor"], async (c) => {
  const { i, app, team } = await interviewAccess(c, c.params.id);
  const [p, v, t] = await Promise.all([getApplicant(c.db, app.applicant_id), app.vacancy_id ? getVacancy(c.db, app.vacancy_id) : null, attemptFor(c.db, app.id)]);
  const s = t ? await latestScore(c.db, t.id) : null;
  const evals = await evaluationsOf(c.db, i.id);
  return ok({ interview: { ...i, proposedSlots: parseJsonCol(i.proposed_slots_json, []), questions: parseJsonCol(i.questions_json, []), panel: await panelOf(c.db, i.id),
      documents: (await interviewDocuments(c.db, i.id)).map((d) => ({ id: d.id, name: d.file_name, size: d.size, uploadedAt: d.uploaded_at })) },
    candidate: { name: p?.full_name ?? null, ref: app.ref, vacancy: v?.title ?? "General application", experience: app.experience, education: app.education, skills: parseJsonCol(app.skills_json, []), motivation: app.motivation,
      programmes: await programmesOf(c.db, app.id) },
    assessment: s && { overall: s.overall, competencies: parseJsonCol(s.competencies_json, {}), summary: s.summary, strengths: parseJsonCol(s.strengths_json, []), gaps: parseJsonCol(s.gaps_json, []),
      interviewQuestions: parseJsonCol(s.interview_questions_json, []), source: s.source },
    myEvaluation: evals.find((e) => e.evaluator_id === c.user.id) ?? null, evaluations: team ? evals : undefined, criteria: CRITERIA });
});
// Interview evaluation documents (for example a scored rubric or a demonstration record), uploaded by the team or a
// panel member. Private storage; served only to the team and the panel, every download audited.
route("PUT", "/api/app/recruitment/interviews/:id/documents", ["admin", "instructor"], async (c) => {
  const { i, app } = await interviewAccess(c, c.params.id);
  if (!c.env.BUCKET) throw new ApiError(503, "not_configured", "Document storage is not available yet.");
  if ((await interviewDocuments(c.db, i.id)).length >= 10) throw new ApiError(409, "too_many", "An interview can have up to 10 documents.");
  const chk = checkUpload(c.url.searchParams.get("name") || "", Number(c.req.headers.get("content-length") || 0), RECRUIT_TYPES, RECRUIT_MAX_MB);
  if (!chk.ok) { await c.req.body?.cancel().catch(() => undefined); throw new ApiError(chk.status, chk.code, chk.message); }
  if (!c.req.body) throw new ApiError(400, "empty", "The file is empty.");
  const bytes = await readCapped(c.req.body, chk.maxBytes);
  if (!bytes) throw new ApiError(413, "too_large", tooLarge(chk.ext, chk.maxBytes));
  const content = checkContent(chk.ext, bytes);
  if (!content.ok) throw new ApiError(400, "file_content", content.message);
  const id = crypto.randomUUID();
  const key = `recruitment/${app.id}/interviews/${i.id}/${id}`;
  await c.env.BUCKET.put(key, bytes, { httpMetadata: { contentType: chk.type }, customMetadata: { name: chk.name } });
  await addDocument(c.db, { id, application_id: app.id, interview_id: i.id, kind: "interview_evaluation", file_key: key, file_name: chk.name, content_type: chk.type, size: bytes.byteLength, uploaded_by: c.user.id, uploaded_at: nowIso() });
  await c.audit("recruitment.interview_document_added", "application", app.id, { interview: i.id, document: id });
  return ok({ document: { id, name: chk.name, size: bytes.byteLength } }, 201);
});
route("GET", "/api/app/recruitment/interviews/:id/documents/:docId", ["admin", "instructor"], async (c) => {
  const { i, app } = await interviewAccess(c, c.params.id);
  const d = await getDocument(c.db, c.params.docId);
  if (!d || d.interview_id !== i.id) throw notFound("That document");
  await c.audit("recruitment.document_viewed", "application", app.id, { document: d.id, kind: d.kind, interview: i.id });
  return sendFile(c, d.file_key, d.file_name);
});
export const CRITERIA = ["Role knowledge", "Practical problem-solving", "Communication", "Professional judgement", "Fit with the role's responsibilities"];
route("POST", "/api/app/recruitment/interviews/:id/evaluation", ["admin", "instructor"], async (c) => {
  const { i, app, panel } = await interviewAccess(c, c.params.id);
  if (!panel) throw new ApiError(403, "recruitment_forbidden", "Only members of this interview's panel can record an evaluation.");
  const b = await c.body();
  const ch = new Checker();
  const scores: Record<string, number> = {};
  for (const k of CRITERIA) scores[k] = ch.int((b.scores as Record<string, unknown> | undefined)?.[k], 1, 5, k);
  const recommendation = ch.oneOf(b.recommendation, ["progress", "hold", "not_progress"] as const, "a recommendation");
  ch.done();
  await addEvaluation(c.db, { id: crypto.randomUUID(), interview_id: i.id, evaluator_id: c.user.id, scores_json: JSON.stringify(scores), recommendation, notes: text(b.notes, 4000) || null, created_at: nowIso() });
  await c.audit("recruitment.interview_evaluated", "application", app.id, { interview: i.id, recommendation });
  return ok({}, 201);
});

// ---------- hiring: recommendation -> Owner approval -> existing staff invitation (no account until accepted) ----------
route("POST", "/api/app/recruitment/applications/:id/hire", [...A], async (c) => {
  const a = await need(c, "manager");
  const app = await applicationFor(c, c.params.id, a);
  if (!["interview_completed", "practical_evaluation", "reference_check", "final_review"].includes(app.status)) throw new ApiError(409, "too_early", "A hiring recommendation follows the interview stages.");
  const b = await c.body();
  const ch = new Checker();
  const accountRole = ch.oneOf(b.accountRole, ["instructor", "admin"] as const, "the account type");
  const adminRole = accountRole === "admin" ? ch.oneOf(b.adminRole, ADMIN_ROLES.filter((r) => r !== "super"), "an administrator group") : null;
  const d = { id: crypto.randomUUID(), application_id: app.id, job_title: ch.req(b.jobTitle, "Job title", 120), department_slug: b.departmentSlug ? String(b.departmentSlug) : null,
    employment_arrangement: ch.req(b.arrangement, "Employment arrangement", 200), start_date: ch.req(b.startDate, "Start date", 10), account_role: accountRole, admin_role: adminRole,
    reason: ch.req(b.reason, "Reason", 1000), status: "pending_approval" as const, recommended_by: c.user.id, recommended_at: nowIso(), decided_by: null, decided_at: null, decision_comment: null, invitation_id: null };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.start_date)) ch.errors.push("Start date must be a date (YYYY-MM-DD).");
  ch.done();
  if (d.department_slug && !(await departmentExists(c.db, d.department_slug))) throw new ApiError(400, "invalid", "Choose an active department.");
  const existing = await decisionFor(c.db, app.id);
  if (existing && existing.status !== "rejected") throw new ApiError(409, "exists", "A hiring decision already exists for this application.");
  if (existing) throw new ApiError(409, "exists", "A hiring decision was already made for this application.");
  await createDecision(c.db, d);
  // "Offer prepared": the candidate waits for the Owner's decision (the stage remembers where they were).
  await moveApplication(c.db, app.id, app.status, "offer_prepared", c.user.id, `Recommended for hire: ${d.job_title}`, d.recommended_at);
  await c.audit("recruitment.hire_recommended", "application", app.id, { decision: d.id, jobTitle: d.job_title, accountRole, adminRole, department: d.department_slug, startDate: d.start_date });
  return ok({ decision: d }, 201);
});
route("GET", "/api/app/recruitment/decisions", [...A], async (c) => { ownerOnly(c); return ok({ decisions: await pendingDecisions(c.db) }); });
route("POST", "/api/app/recruitment/decisions/:id/decide", [...A], async (c) => {
  ownerOnly(c);
  const b = await c.body();
  const comment = text(b.comment, 1000) || null;
  await requireStrongAuth(c, "recruitment.hire_decision", c.params.id);
  const pend = (await pendingDecisions(c.db)).find((d) => d.id === c.params.id);
  if (!pend) throw notFound("That pending hiring decision");
  const at = nowIso();
  if (b.approve !== true) {
    await rejectDecision(c.db, pend.id, c.user.id, comment, at);
    await moveApplication(c.db, pend.application_id, "offer_prepared", "final_review", c.user.id, `Hiring decision not approved${comment ? `: ${comment}` : ""}`, at);
    await c.audit("recruitment.hire_rejected", "application", pend.application_id, { decision: pend.id, comment });
    return ok({ status: "rejected" });
  }
  const app = (await getApplication(c.db, pend.application_id))!;
  const p = (await getApplicant(c.db, app.applicant_id))!;
  if (p.anonymised_at) throw new ApiError(409, "anonymised", "This applicant's details were anonymised.");
  if ((ownerEmail(c.env) && p.email === ownerEmail(c.env)) || (await getUserByEmail(c.db, p.email))) throw new ApiError(409, "exists", "An account already exists for this email address. Change their access from Users instead.");
  if (await pendingInvitationFor(c.db, p.email)) throw new ApiError(409, "pending_exists", "There is already a pending staff invitation for this email.");
  const token = b64u(32);
  const invite = { id: crypto.randomUUID(), email: p.email, full_name: p.full_name ?? p.email, token_hash: await sha256(`i|${token}`), expires_at: new Date(Date.now() + INVITE_HOURS * 3600_000).toISOString() };
  if (!(await approveDecision(c.db, pend, c.user.id, comment, at, invite, app.status))) throw new ApiError(409, "changed", "This decision changed. Reload and try again.");
  await c.audit("recruitment.hire_approved", "application", app.id, { decision: pend.id, invitation: invite.id, role: pend.account_role, adminRole: pend.admin_role });
  await c.audit("invite.created", "staff_invitation", invite.id, { email: p.email, role: pend.account_role, adminRole: pend.admin_role, department: pend.department_slug, via: "recruitment", decision: pend.id });
  // The existing staff invitation: one email to this person; the account exists only once they accept it. For an
  // instructor, verification and programme eligibility are then decided separately by the Faculty group.
  c.exec.waitUntil(sendStaffInvitation(c.env, { email: p.email, fullName: invite.full_name }, token, pend.account_role === "instructor" ? "Instructor (faculty)" : `Administrator (${pend.admin_role})`, invite.expires_at).catch(() => false));
  c.exec.waitUntil(tellApplicant(c, p.email, app.id, "offer_issued", `Offer: ${pend.job_title}`, letter("Offer from Skill Mountain Academy", `Dear ${esc((p.full_name ?? "").split(" ")[0] || "applicant")}`,
    `<p>We are pleased to offer you the role of <b>${esc(pend.job_title)}</b> (${esc(pend.employment_arrangement)}), starting ${esc(pend.start_date)}. A separate email contains your personal staff invitation to accept and set up your access.</p>`, "notification")));
  return ok({ status: "approved" });
});

// ---------- reports, export, outbox ----------
route("GET", "/api/app/recruitment/reports", [...A], async (c) => {
  const a = await need(c, "manager", "reviewer");
  const q = c.url.searchParams;
  const ids = await scopeOf(c, a);
  const f = { vacancyIds: ids, vacancy: q.get("vacancy"), department: q.get("department"), from: q.get("from"), to: q.get("to"), status: q.get("status"), country: q.get("country"), assessment: q.get("assessment") };
  const r = await report(c.db, f);
  const t = r.totals ?? {};
  const rate = (x: number | null | undefined, y: number | null | undefined) => (y ? Math.round(((x ?? 0) / y) * 1000) / 10 : null);
  return ok({ ...r, activeVacancies: a.owner ? await activeVacancyCount(c.db, nowIso()) : null,
    rates: { assessmentCompletion: rate(t.assessments_completed as number, t.with_assessment as number), shortlist: rate(t.ever_shortlisted as number, t.applications as number),
      interviewConversion: rate(t.interviewed as number, t.ever_shortlisted as number), offer: rate(t.offers as number, t.applications as number),
      offerAcceptance: rate(t.offers_accepted as number, ((t.offers_accepted as number) ?? 0) + ((t.offers_declined as number) ?? 0)), hire: rate(t.hires as number, t.applications as number) },
    bottlenecks: await stuck(c.db, ids, new Date(Date.now() - 7 * 86400_000).toISOString()) });
});
route("GET", "/api/app/recruitment/reports/export", [...A], async (c) => {
  const a = await need(c, "manager");
  await requireStrongAuth(c, "recruitment.export");
  const q = c.url.searchParams;
  const r = await listApplications(c.db, { vacancyIds: await scopeOf(c, a), vacancy: q.get("vacancy"), status: q.get("status"), country: q.get("country"), q: null, limit: 5000, offset: 0 });
  const cell = (v: unknown) => { const s = String(v ?? ""); return /^[=+\-@]/.test(s) ? `"'${s.replace(/"/g, '""')}"` : `"${s.replace(/"/g, '""')}"`; };
  const csv = ["Reference,Name,Country,Vacancy,Stage,Submitted,Overall score,Score status", ...r.rows.map((x) => [x.ref, x.full_name, x.country, x.title ?? "General", STAFF_LABEL[x.status as AppStatus] ?? x.status, x.submitted_at, x.overall, x.score_status].map(cell).join(","))].join("\r\n");
  await c.audit("recruitment.exported", "report", "applications", { rows: r.rows.length });
  return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="sma-recruitment-${nowIso().slice(0, 10)}.csv"`, "cache-control": "no-store" } });
});
route("GET", "/api/app/recruitment/outbox", [...A], async (c) => { ownerOnly(c); return ok({ messages: await listOutbox(c.db, 100) }); });
route("POST", "/api/app/recruitment/applicants/:id/anonymise", [...A], async (c) => {
  ownerOnly(c);
  const reason = text((await c.body()).reason, 500);
  if (!reason) throw new ApiError(400, "invalid", "Reason is required.");
  await requireStrongAuth(c, "recruitment.anonymise", c.params.id);
  const p = await getApplicant(c.db, c.params.id);
  if (!p || p.anonymised_at) throw notFound("That applicant");
  if ((await applicationsOf(c.db, p.id)).some((x) => !["withdrawn", "not_selected", "closed", "hired"].includes(x.status))) throw new ApiError(409, "open", "Close or decide every open application before anonymising.");
  const keys = await anonymise(c.db, p.id, nowIso());
  for (const k of keys) await c.env.BUCKET?.delete(k).catch(() => undefined);
  await c.audit("recruitment.applicant_anonymised", "applicant", p.id, { reason, documents: keys.length });
  return ok({ documents: keys.length });
});

// ---------- schedule (every 5 minutes, from cron.ts): expire overdue attempts, score waiting ones, reminders ----------
export async function recruitmentTick(env: AppEnv, morning: boolean) {
  if (!env.DB) return null;
  const db = env.DB;
  const out = { expired: 0, scored: 0, reminders: 0 };
  try {
    const at = nowIso();
    for (const t of await dueAttempts(db, at, 3)) if (await closeAttempt(db, t.id, "expired", at)) {
      out.expired++;
      await moveApplication(db, t.application_id, "assessment_in_progress", "assessment_completed", "system", "Time limit reached; saved answers submitted", at);
    }
    for (const t of await pendingAttempts(db, 1, new Date(Date.now() - 600_000).toISOString())) if ((await scoreAttempt(env, db, t.id)) !== "skipped") out.scored++;
    // Assessment reminders: individual, one per application, and only when the Owner has switched them on.
    if (morning && (await recruitmentPolicy(db)).assessmentReminders) {
      for (const r of await awaitingReminder(db, new Date(Date.now() - 48 * 3600_000).toISOString(), 10)) {
        await tellApplicant({ env, db }, r.email, r.id, "assessment_reminder", "Reminder: your assessment", letter("Your assessment is waiting", `Dear ${esc((r.full_name ?? "").split(" ")[0] || "applicant")}`,
          `<p>Your application <b>${esc(r.ref)}</b>${r.title ? ` for ${esc(r.title)}` : ""} includes an online assessment that has not been started yet. Open your application from the careers page when you are ready.</p>`, "notification"));
        await updateApplication(db, r.id, { reminder_sent_at: at });
        out.reminders++;
      }
    }
  } catch (e) { console.error("recruitment schedule", e); }
  return out;
}
