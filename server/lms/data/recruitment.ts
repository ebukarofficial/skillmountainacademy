// Careers and recruitment data (migration 0019). SQL only; rules are in src/server/lms/recruitment.ts.
import { all, batch, insert, insertStmt, one, run, stmt, update, type DB } from "./base";
import { rank, type Competency } from "../recruitment";

export type Vacancy = { id: string; slug: string; title: string; department_slug: string | null; kind: "instructor" | "staff"; category: string; employment_type: string; work_arrangement: string;
  location: string | null; experience_level: string; summary: string; description: string | null; responsibilities_json: string; education_json: string; skills_required_json: string;
  skills_desirable_json: string; interview_stages_json: string; positions: number; opens_at: string | null; closes_at: string | null; compensation_text: string | null;
  compensation_approved: number; status: "draft" | "published" | "paused" | "closed" | "archived"; version: number; created_by: string; created_at: string; updated_by: string; updated_at: string;
  published_at: string | null; duplicated_from: string | null;
  // Careers go-live (migration 0023): the catalogue school, the specialisation for roles without a programme, the seed key.
  school_slug?: string | null; planned_programme?: string | null; seed_key?: string | null };
export type Assessment = { id: string; vacancy_id: string; version: number; status: "draft" | "active" | "retired"; objectives: string | null; time_limit_min: number | null; pass_mark: number;
  opens_at: string | null; closes_at: string | null; rubric_json: string; rubric_version: number; created_by: string; created_at: string; updated_at: string; activated_at: string | null; activated_by: string | null;
  objective_time_limit_min?: number | null; approval_note?: string | null };
export type Item = { id: string; assessment_id: string; position: number; kind: "mcq" | "short" | "written" | "scenario" | "practical"; competency: string; prompt: string;
  options_json: string | null; answer_key: string | null; max_points: number; guide: string | null;
  section?: string | null; word_limit?: number | null };
export type Applicant = { id: string; email: string; full_name: string | null; phone: string | null; country: string | null; city: string | null; links_json: string; created_at: string;
  updated_at: string; anonymised_at: string | null };
export type Application = { id: string; ref: string; applicant_id: string; vacancy_id: string | null; kind: "vacancy" | "general"; status: string; experience: string | null; education: string | null;
  skills_json: string; motivation: string | null; years_experience: number | null; certifications: string | null; employment_history: string | null; competencies: string | null;
  source: string | null; accommodation_request: string | null; extra_minutes: number; consent_json: string | null; assessment_id: string | null; submitted_at: string | null;
  reminder_sent_at: string | null; withdrawn_at: string | null; created_at: string; updated_at: string };
export type AppProgramme = { application_id: string; programme_slug: string; name_snapshot: string; lifecycle_snapshot: string; teaching_experience: string | null; professional_experience: string | null;
  years: number | null; qualifications: string | null; tools: string | null; availability: string | null; portfolio_url: string | null; projects: string | null; industry_experience: string | null;
  methodology: string | null; outcomes: string | null; preferred_arrangement: string | null };
export type Doc = { id: string; application_id: string; kind: string; file_key: string; file_name: string; content_type: string; size: number; interview_id: string | null; uploaded_by: string; uploaded_at: string; deleted_at: string | null };
export type Attempt = { id: string; application_id: string; assessment_id: string; status: "in_progress" | "submitted" | "expired"; started_at: string; deadline_at: string | null; submitted_at: string | null;
  score_status: "pending" | "scoring" | "scored" | "needs_review"; scoring_at: string | null; score_tries: number;
  objective_started_at?: string | null; objective_deadline_at?: string | null };
export type Score = { id: string; attempt_id: string; source: "ai" | "human"; rubric_version: number; model: string | null; prompt_version: string | null; overall: number | null; competencies_json: string;
  items_json: string; summary: string | null; strengths_json: string; gaps_json: string; interview_questions_json: string; needs_review: number; review_reasons_json: string;
  supersedes_id: string | null; override_reason: string | null; created_by: string; created_at: string };
export type Interview = { id: string; application_id: string; round: string; status: "proposed" | "scheduled" | "completed" | "cancelled"; proposed_slots_json: string; scheduled_at: string | null;
  duration_min: number; location: string | null; outcome: string | null; questions_json: string; created_by: string; created_at: string; updated_at: string };
export type Decision = { id: string; application_id: string; job_title: string; department_slug: string | null; employment_arrangement: string; start_date: string; account_role: "instructor" | "admin";
  admin_role: string | null; reason: string; status: "pending_approval" | "approved" | "rejected"; recommended_by: string; recommended_at: string; decided_by: string | null; decided_at: string | null;
  decision_comment: string | null; invitation_id: string | null };

// ---------- access ----------
export const getAccess = (db: DB, userId: string) => one<{ id: string; role: "manager" | "reviewer" }>(db, "SELECT id, role FROM recruitment_access WHERE user_id = ?1 AND revoked_at IS NULL", userId);
export const listAccess = (db: DB) => all<{ id: string; user_id: string; role: string; reason: string; granted_by: string; granted_at: string; full_name: string; email: string; admin_role: string | null; user_role: string }>(db,
  "SELECT a.*, u.full_name, u.email, u.admin_role, u.role AS user_role FROM recruitment_access a JOIN users u ON u.id = a.user_id WHERE a.revoked_at IS NULL ORDER BY a.granted_at");
export const grantAccess = (db: DB, r: { id: string; user_id: string; role: string; reason: string; granted_by: string; granted_at: string }) => insert(db, "recruitment_access", r);
export const revokeAccess = (db: DB, id: string, by: string, at: string) => run(db, "UPDATE recruitment_access SET revoked_at = ?3, revoked_by = ?2 WHERE id = ?1 AND revoked_at IS NULL", id, by, at);
export const teamOf = (db: DB, vacancyId: string) => all<{ id: string; user_id: string; full_name: string; email: string; role: string | null }>(db,
  "SELECT t.id, t.user_id, u.full_name, u.email, (SELECT role FROM recruitment_access r WHERE r.user_id = t.user_id AND r.revoked_at IS NULL) AS role FROM vacancy_team t JOIN users u ON u.id = t.user_id WHERE t.vacancy_id = ?1 AND t.ended_at IS NULL ORDER BY u.full_name", vacancyId);
export const onTeam = async (db: DB, vacancyId: string, userId: string) => !!(await one(db, "SELECT 1 AS x FROM vacancy_team WHERE vacancy_id = ?1 AND user_id = ?2 AND ended_at IS NULL", vacancyId, userId));
export const myVacancyIds = async (db: DB, userId: string) => (await all<{ vacancy_id: string }>(db, "SELECT vacancy_id FROM vacancy_team WHERE user_id = ?1 AND ended_at IS NULL", userId)).map((r) => r.vacancy_id);
export const addTeam = (db: DB, vacancyId: string, userId: string, by: string, at: string) =>
  run(db, "INSERT INTO vacancy_team (id, vacancy_id, user_id, assigned_by, assigned_at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT DO NOTHING", crypto.randomUUID(), vacancyId, userId, by, at);
export const endTeam = (db: DB, vacancyId: string, userId: string, by: string, at: string) =>
  run(db, "UPDATE vacancy_team SET ended_at = ?4, ended_by = ?3 WHERE vacancy_id = ?1 AND user_id = ?2 AND ended_at IS NULL", vacancyId, userId, by, at);

// ---------- vacancies ----------
const VAC_LIST = "SELECT v.*, d.name AS department_name, s.name AS school_name, (SELECT COUNT(*) FROM applications a WHERE a.vacancy_id = v.id AND a.status <> 'started') AS applications FROM vacancies v LEFT JOIN departments d ON d.slug = v.department_slug LEFT JOIN schools s ON s.slug = v.school_slug";
export type VacancyRow = Vacancy & { department_name: string | null; school_name: string | null; applications: number };
export const publicVacancies = (db: DB, now: string) => all<VacancyRow>(db, `${VAC_LIST} WHERE v.status = 'published' AND (v.opens_at IS NULL OR v.opens_at <= ?1) AND (v.closes_at IS NULL OR v.closes_at > ?1) ORDER BY v.published_at DESC, v.title`, now);
export const listVacancies = (db: DB, archived = false) => all<VacancyRow>(db, `${VAC_LIST} WHERE ${archived ? "v.status = 'archived'" : "v.status <> 'archived'"} ORDER BY CASE v.status WHEN 'published' THEN 0 WHEN 'draft' THEN 1 WHEN 'paused' THEN 2 ELSE 3 END, v.updated_at DESC LIMIT 500`);
export const getVacancy = (db: DB, id: string) => one<VacancyRow>(db, `${VAC_LIST} WHERE v.id = ?1`, id);
export const vacancyBySlug = (db: DB, slug: string) => one<VacancyRow>(db, `${VAC_LIST} WHERE v.slug = ?1`, slug);
export const createVacancy = (db: DB, v: Vacancy) => insert(db, "vacancies", v);
export const updateVacancy = (db: DB, id: string, patch: Partial<Vacancy>) => update(db, "vacancies", id, patch);
export const moveVacancy = (db: DB, id: string, from: readonly string[], to: string, by: string, at: string) =>
  run(db, "UPDATE vacancies SET status = ?2, updated_by = ?3, updated_at = ?4, published_at = CASE WHEN ?2 = 'published' THEN COALESCE(published_at, ?4) ELSE published_at END WHERE id = ?1 AND status IN (SELECT value FROM json_each(?5))", id, to, by, at, JSON.stringify(from));
export const vacancyProgrammes = (db: DB, id: string) => all<{ programme_slug: string; name_snapshot: string }>(db, "SELECT programme_slug, name_snapshot FROM vacancy_programmes WHERE vacancy_id = ?1 ORDER BY name_snapshot", id);
export const setVacancyProgrammes = (db: DB, id: string, list: { slug: string; name: string }[]) =>
  batch(db, [stmt(db, "DELETE FROM vacancy_programmes WHERE vacancy_id = ?1", id), ...list.map((p) => stmt(db, "INSERT INTO vacancy_programmes (vacancy_id, programme_slug, name_snapshot) VALUES (?1, ?2, ?3)", id, p.slug, p.name))]);
export const departmentExists = async (db: DB, slug: string) => !!(await one(db, "SELECT 1 AS x FROM departments WHERE slug = ?1 AND status = 'active'", slug));

// ---------- programme options (the authoritative catalogue: live programmes, plus drafts when allowed) ----------
export const catalogueOptions = (db: DB) => all<{ slug: string; name: string; status: string }>(db,
  "SELECT slug, name, COALESCE(status, 'published') AS status FROM programmes UNION ALL SELECT d.slug, d.name, 'draft' FROM programme_drafts d WHERE NOT EXISTS (SELECT 1 FROM programmes p WHERE p.slug = d.slug) ORDER BY name");

// ---------- assessments ----------
export const assessmentsFor = (db: DB, vacancyId: string) => all<Assessment>(db, "SELECT * FROM assessments WHERE vacancy_id = ?1 ORDER BY version DESC", vacancyId);
export const getAssessment = (db: DB, id: string) => one<Assessment>(db, "SELECT * FROM assessments WHERE id = ?1", id);
export const activeAssessment = (db: DB, vacancyId: string) => one<Assessment>(db, "SELECT * FROM assessments WHERE vacancy_id = ?1 AND status = 'active'", vacancyId);
export const itemsOf = (db: DB, assessmentId: string) => all<Item>(db, "SELECT * FROM assessment_items WHERE assessment_id = ?1 ORDER BY position", assessmentId);
export const nextAssessmentVersion = async (db: DB, vacancyId: string) => ((await one<{ v: number | null }>(db, "SELECT MAX(version) AS v FROM assessments WHERE vacancy_id = ?1", vacancyId))?.v ?? 0) + 1;
export const createAssessment = (db: DB, a: Assessment) => insert(db, "assessments", a);
// A draft is replaced as a whole (settings and questions) in one transaction; an active or retired version never changes.
export async function saveDraft(db: DB, a: Pick<Assessment, "id" | "objectives" | "time_limit_min" | "pass_mark" | "opens_at" | "closes_at" | "rubric_json" | "updated_at" | "objective_time_limit_min">, items: Item[]) {
  const guard = "EXISTS (SELECT 1 FROM assessments WHERE id = ?1 AND status = 'draft')";
  const r = await batch(db, [
    stmt(db, "UPDATE assessments SET objectives = ?2, time_limit_min = ?3, pass_mark = ?4, opens_at = ?5, closes_at = ?6, rubric_json = ?7, updated_at = ?8, objective_time_limit_min = ?9 WHERE id = ?1 AND status = 'draft'",
      a.id, a.objectives, a.time_limit_min, a.pass_mark, a.opens_at, a.closes_at, a.rubric_json, a.updated_at, a.objective_time_limit_min ?? null),
    stmt(db, `DELETE FROM assessment_items WHERE assessment_id = ?1 AND ${guard}`, a.id),
    ...items.map((i) => stmt(db, `INSERT INTO assessment_items (id, assessment_id, position, kind, competency, prompt, options_json, answer_key, max_points, guide, section, word_limit) SELECT ?2, ?1, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12 WHERE ${guard}`,
      a.id, i.id, i.position, i.kind, i.competency, i.prompt, i.options_json, i.answer_key, i.max_points, i.guide, i.section ?? null, i.word_limit ?? null)),
  ]);
  return (r[0]?.meta?.changes ?? 0) === 1;
}
export async function activate(db: DB, id: string, vacancyId: string, by: string, at: string) {
  const r = await batch(db, [
    stmt(db, "UPDATE assessments SET status = 'retired' WHERE vacancy_id = ?1 AND status = 'active' AND EXISTS (SELECT 1 FROM assessments WHERE id = ?2 AND status = 'draft')", vacancyId, id),
    stmt(db, "UPDATE assessments SET status = 'active', activated_at = ?2, activated_by = ?3 WHERE id = ?1 AND status = 'draft'", id, at, by),
  ]);
  return (r[1]?.meta?.changes ?? 0) === 1;
}

// ---------- applicants and their access links ----------
export const applicantByEmail = (db: DB, email: string) => one<Applicant>(db, "SELECT * FROM applicants WHERE email = ?1", email);
export const getApplicant = (db: DB, id: string) => one<Applicant>(db, "SELECT * FROM applicants WHERE id = ?1", id);
export const createApplicant = (db: DB, id: string, email: string, at: string) => run(db, "INSERT INTO applicants (id, email, created_at, updated_at) VALUES (?1, ?2, ?3, ?3) ON CONFLICT(email) DO NOTHING", id, email, at);
export const updateApplicant = (db: DB, id: string, patch: Partial<Applicant>) => update(db, "applicants", id, patch);
export const addToken = (db: DB, hash: string, applicantId: string, at: string, expires: string) => run(db, "INSERT INTO applicant_tokens (token_hash, applicant_id, created_at, expires_at) VALUES (?1, ?2, ?3, ?4)", hash, applicantId, at, expires);
export const consumeToken = (db: DB, hash: string, at: string) => one<{ applicant_id: string }>(db, "UPDATE applicant_tokens SET used_at = ?2 WHERE token_hash = ?1 AND used_at IS NULL AND expires_at > ?2 RETURNING applicant_id", hash, at);
export const addSession = (db: DB, hash: string, applicantId: string, at: string, expires: string) => run(db, "INSERT INTO applicant_sessions (token_hash, applicant_id, created_at, expires_at) VALUES (?1, ?2, ?3, ?4)", hash, applicantId, at, expires);
export const sessionApplicant = (db: DB, hash: string, at: string) => one<Applicant>(db, "SELECT a.* FROM applicant_sessions s JOIN applicants a ON a.id = s.applicant_id WHERE s.token_hash = ?1 AND s.expires_at > ?2 AND a.anonymised_at IS NULL", hash, at);
export const endSession = (db: DB, hash: string) => run(db, "DELETE FROM applicant_sessions WHERE token_hash = ?1", hash);

// ---------- applications ----------
export const createApplication = (db: DB, a: Application) => insert(db, "applications", a);
export const getApplication = (db: DB, id: string) => one<Application>(db, "SELECT * FROM applications WHERE id = ?1", id);
export const ownApplication = (db: DB, id: string, applicantId: string) => one<Application>(db, "SELECT * FROM applications WHERE id = ?1 AND applicant_id = ?2", id, applicantId);
export const findApplication = (db: DB, applicantId: string, vacancyId: string | null) =>
  vacancyId ? one<Application>(db, "SELECT * FROM applications WHERE applicant_id = ?1 AND vacancy_id = ?2", applicantId, vacancyId)
    : one<Application>(db, "SELECT * FROM applications WHERE applicant_id = ?1 AND kind = 'general' AND status NOT IN ('withdrawn', 'closed', 'not_selected', 'hired')", applicantId);
export const applicationsOf = (db: DB, applicantId: string) => all<Application & { title: string | null; vacancy_slug: string | null }>(db,
  "SELECT a.*, v.title, v.slug AS vacancy_slug FROM applications a LEFT JOIN vacancies v ON v.id = a.vacancy_id WHERE a.applicant_id = ?1 ORDER BY a.created_at DESC", applicantId);
export const updateApplication = (db: DB, id: string, patch: Partial<Application>) => update(db, "applications", id, patch);
// A stage change and its history row, in one transaction; the history row is written only if THIS change happened.
export async function moveApplication(db: DB, id: string, from: string, to: string, actor: string, reason: string | null, at: string, extra: Partial<Application> = {}) {
  const cols = Object.keys(extra);
  const r = await batch(db, [
    stmt(db, `UPDATE applications SET status = ?2, updated_at = ?3${cols.map((c, i) => `, ${c} = ?${i + 5}`).join("")} WHERE id = ?1 AND status = ?4`, id, to, at, from, ...cols.map((c) => extra[c as keyof Application] as string | null)),
    stmt(db, "INSERT INTO recruitment_stage_history (id, application_id, from_status, to_status, actor_id, reason, at) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7 WHERE changes() = 1", crypto.randomUUID(), id, from, to, actor, reason, at),
  ]);
  return (r[0]?.meta?.changes ?? 0) === 1;
}
export const stageHistory = (db: DB, id: string) => all<{ from_status: string | null; to_status: string; actor_id: string; actor_name: string | null; reason: string | null; at: string }>(db,
  "SELECT h.from_status, h.to_status, h.actor_id, u.full_name AS actor_name, h.reason, h.at FROM recruitment_stage_history h LEFT JOIN users u ON u.id = h.actor_id WHERE h.application_id = ?1 ORDER BY h.at, h.rowid", id);
export const programmesOf = (db: DB, appId: string) => all<AppProgramme>(db, "SELECT * FROM application_programmes WHERE application_id = ?1 ORDER BY name_snapshot", appId);
export const setProgrammes = (db: DB, appId: string, list: AppProgramme[]) =>
  batch(db, [stmt(db, "DELETE FROM application_programmes WHERE application_id = ?1", appId), ...list.map((p) => insertStmt(db, "application_programmes", p))]);
// Applicant documents only (interview evaluation documents are staff records, listed with their interview).
export const documentsOf = (db: DB, appId: string) => all<Doc>(db, "SELECT * FROM application_documents WHERE application_id = ?1 AND deleted_at IS NULL AND interview_id IS NULL ORDER BY uploaded_at", appId);
export const interviewDocuments = (db: DB, interviewId: string) => all<Doc>(db, "SELECT * FROM application_documents WHERE interview_id = ?1 AND deleted_at IS NULL ORDER BY uploaded_at", interviewId);
// The stage an application was at before the request for more information (to return it there on resubmission).
export const statusBefore = async (db: DB, appId: string, status: string) =>
  (await one<{ from_status: string | null }>(db, "SELECT from_status FROM recruitment_stage_history WHERE application_id = ?1 AND to_status = ?2 ORDER BY at DESC, rowid DESC LIMIT 1", appId, status))?.from_status ?? null;
export const getDocument = (db: DB, id: string) => one<Doc>(db, "SELECT * FROM application_documents WHERE id = ?1 AND deleted_at IS NULL", id);
export const addDocument = (db: DB, d: Omit<Doc, "deleted_at">) => insert(db, "application_documents", d);
export const deleteDocument = (db: DB, id: string, at: string) => run(db, "UPDATE application_documents SET deleted_at = ?2 WHERE id = ?1 AND deleted_at IS NULL", id, at);

export type AppFilter = { vacancyIds: string[] | null; vacancy?: string | null; status?: string | null; q?: string | null; country?: string | null; programme?: string | null; assessment?: string | null;
  sort?: string | null; limit: number; offset: number };
function appWhere(f: Omit<AppFilter, "limit" | "offset" | "sort">): [string, (string | null)[]] {
  const w = ["a.status <> 'started'"], v: (string | null)[] = [];
  const p = (x: string | null) => { v.push(x); return `?${v.length}`; };
  if (f.vacancyIds) w.push(`a.vacancy_id IN (SELECT value FROM json_each(${p(JSON.stringify(f.vacancyIds))}))`);
  if (f.vacancy === "general") w.push("a.kind = 'general'"); else if (f.vacancy) w.push(`a.vacancy_id = ${p(f.vacancy)}`);
  if (f.status) w.push(`a.status = ${p(f.status)}`);
  if (f.country) w.push(`p.country = ${p(f.country)}`);
  if (f.programme) w.push(`EXISTS (SELECT 1 FROM application_programmes ap WHERE ap.application_id = a.id AND ap.programme_slug = ${p(f.programme)})`);
  if (f.assessment === "completed") w.push("EXISTS (SELECT 1 FROM assessment_attempts x WHERE x.application_id = a.id AND x.status IN ('submitted', 'expired'))");
  else if (f.assessment === "incomplete") w.push("a.assessment_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM assessment_attempts x WHERE x.application_id = a.id AND x.status IN ('submitted', 'expired'))");
  if (f.q) { const q = p(`%${f.q.toLowerCase()}%`); w.push(`(lower(p.full_name) LIKE ${q} OR lower(p.email) LIKE ${q} OR lower(a.ref) LIKE ${q})`); }
  return [w.join(" AND "), v];
}
export async function listApplications(db: DB, f: AppFilter) {
  const [w, v] = appWhere(f);
  const from = `FROM applications a JOIN applicants p ON p.id = a.applicant_id LEFT JOIN vacancies vc ON vc.id = a.vacancy_id WHERE ${w}`;
  const rows = await all<{ id: string; ref: string; status: string; kind: string; submitted_at: string | null; full_name: string | null; email: string; country: string | null; vacancy_id: string | null;
    title: string | null; overall: number | null; score_status: string | null }>(db,
    `SELECT a.id, a.ref, a.status, a.kind, a.submitted_at, p.full_name, p.email, p.country, a.vacancy_id, vc.title, t.score_status,
       (SELECT s.overall FROM assessment_scores s WHERE s.attempt_id = t.id ORDER BY s.created_at DESC, s.rowid DESC LIMIT 1) AS overall
     ${from.replace("WHERE", "LEFT JOIN assessment_attempts t ON t.application_id = a.id WHERE")} ORDER BY ${f.sort === "score_desc" ? "overall IS NULL, overall DESC," : f.sort === "score_asc" ? "overall IS NULL, overall ASC," : f.sort === "oldest" ? "" : ""} a.submitted_at ${f.sort === "oldest" ? "ASC" : "DESC"} LIMIT ${f.limit} OFFSET ${f.offset}`, ...v);
  const total = (await one<{ n: number }>(db, `SELECT COUNT(*) AS n ${from}`, ...v))?.n ?? 0;
  return { rows, total };
}

// ---------- assessment attempts and scores ----------
export const attemptFor = (db: DB, appId: string) => one<Attempt>(db, "SELECT * FROM assessment_attempts WHERE application_id = ?1", appId);
export const getAttempt = (db: DB, id: string) => one<Attempt>(db, "SELECT * FROM assessment_attempts WHERE id = ?1", id);
export const createAttempt = (db: DB, t: Omit<Attempt, "submitted_at" | "score_status" | "scoring_at" | "score_tries">) =>
  run(db, "INSERT INTO assessment_attempts (id, application_id, assessment_id, status, started_at, deadline_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(application_id) DO NOTHING", t.id, t.application_id, t.assessment_id, t.status, t.started_at, t.deadline_at);
export const responsesOf = (db: DB, attemptId: string) => all<{ item_id: string; answer: string }>(db, "SELECT item_id, answer FROM assessment_responses WHERE attempt_id = ?1", attemptId);
// Answers are saved only while the attempt is open and before its deadline (checked in the same statement).
export const saveAnswers = (db: DB, attemptId: string, answers: [string, string][], at: string) => batch(db, answers.map(([item, answer]) =>
  stmt(db, `INSERT INTO assessment_responses (attempt_id, item_id, answer, answered_at) SELECT ?1, ?2, ?3, ?4 WHERE EXISTS (SELECT 1 FROM assessment_attempts WHERE id = ?1 AND status = 'in_progress' AND (deadline_at IS NULL OR deadline_at > ?4))
    AND EXISTS (SELECT 1 FROM assessment_items i JOIN assessment_attempts t ON t.assessment_id = i.assessment_id WHERE t.id = ?1 AND i.id = ?2)
    ON CONFLICT(attempt_id, item_id) DO UPDATE SET answer = excluded.answer, answered_at = excluded.answered_at`, attemptId, item, answer, at)));
// The timed objective (multiple-choice) section starts once, when the applicant opens it.
export const startObjective = async (db: DB, attemptId: string, at: string, deadline: string) =>
  (await run(db, "UPDATE assessment_attempts SET objective_started_at = ?2, objective_deadline_at = ?3 WHERE id = ?1 AND status = 'in_progress' AND objective_started_at IS NULL", attemptId, at, deadline)) > 0;
export const closeAttempt = (db: DB, id: string, status: "submitted" | "expired", at: string) => run(db, "UPDATE assessment_attempts SET status = ?2, submitted_at = ?3 WHERE id = ?1 AND status = 'in_progress'", id, status, at);
// Waiting to be scored, or claimed by a run that stopped more than 10 minutes ago.
export const pendingAttempts = (db: DB, limit: number, staleBefore: string) => all<Attempt>(db, "SELECT * FROM assessment_attempts WHERE status IN ('submitted', 'expired') AND (score_status = 'pending' OR (score_status = 'scoring' AND scoring_at < ?2)) ORDER BY submitted_at LIMIT ?1", limit, staleBefore);
// One scorer at a time per attempt (compare-and-set), so two runs never write two AI evaluations.
export const claimScoring = (db: DB, id: string, at: string, staleBefore: string) =>
  run(db, "UPDATE assessment_attempts SET score_status = 'scoring', scoring_at = ?2 WHERE id = ?1 AND status IN ('submitted', 'expired') AND (score_status = 'pending' OR (score_status = 'scoring' AND scoring_at < ?3))", id, at, staleBefore);
export const dueAttempts = (db: DB, at: string, limit: number) => all<Attempt>(db, "SELECT * FROM assessment_attempts WHERE status = 'in_progress' AND deadline_at IS NOT NULL AND deadline_at <= ?1 LIMIT ?2", at, limit);
export const setScoreStatus = (db: DB, id: string, s: Attempt["score_status"]) => run(db, "UPDATE assessment_attempts SET score_status = ?2 WHERE id = ?1", id, s);
// After an AI failure: count the try and put the attempt back in the queue (the schedule retries it).
export const retryLater = (db: DB, id: string) => run(db, "UPDATE assessment_attempts SET score_status = 'pending', scoring_at = NULL, score_tries = score_tries + 1 WHERE id = ?1", id);
export const addScore = (db: DB, s: Score) => insert(db, "assessment_scores", s);
export const scoresOf = (db: DB, attemptId: string) => all<Score>(db, "SELECT * FROM assessment_scores WHERE attempt_id = ?1 ORDER BY created_at, rowid", attemptId);
export const latestScore = (db: DB, attemptId: string) => one<Score>(db, "SELECT * FROM assessment_scores WHERE attempt_id = ?1 ORDER BY created_at DESC, rowid DESC LIMIT 1", attemptId);
export const scoredFor = (db: DB, vacancyId: string, assessmentId: string) => all<{ id: string; ref: string; status: string; full_name: string | null; submitted_at: string | null; app_submitted_at: string | null;
  overall: number | null; competencies_json: string; needs_review: number; source: string; summary: string | null; years: number | null; programmes: string | null; interview: string | null }>(db,
  `SELECT a.id, a.ref, a.status, p.full_name, t.submitted_at, a.submitted_at AS app_submitted_at, s.overall, s.competencies_json, s.needs_review, s.source, s.summary,
     COALESCE(a.years_experience, (SELECT MAX(years) FROM application_programmes WHERE application_id = a.id)) AS years,
     (SELECT group_concat(programme_slug) FROM application_programmes WHERE application_id = a.id) AS programmes,
     (SELECT status FROM interviews WHERE application_id = a.id ORDER BY created_at DESC LIMIT 1) AS interview
   FROM applications a JOIN applicants p ON p.id = a.applicant_id
   JOIN assessment_attempts t ON t.application_id = a.id AND t.assessment_id = ?2
   JOIN assessment_scores s ON s.id = (SELECT id FROM assessment_scores WHERE attempt_id = t.id ORDER BY created_at DESC, rowid DESC LIMIT 1)
   WHERE a.vacancy_id = ?1 AND a.status NOT IN ('withdrawn')`, vacancyId, assessmentId);

// ---------- review requests, notes ----------
export const addReview = (db: DB, appId: string, reason: string, at: string, kind: "review" | "appeal" = "review") =>
  run(db, "INSERT INTO review_requests (id, application_id, reason, created_at, kind) VALUES (?1, ?2, ?3, ?4, ?5)", crypto.randomUUID(), appId, reason, at, kind);
export const reviewsOf = (db: DB, appId: string) => all<{ id: string; kind: string; reason: string; status: string; created_at: string; resolution: string | null; resolved_at: string | null }>(db, "SELECT * FROM review_requests WHERE application_id = ?1 ORDER BY created_at", appId);
export const resolveReview = (db: DB, id: string, appId: string, by: string, resolution: string, at: string) =>
  run(db, "UPDATE review_requests SET status = 'resolved', resolved_by = ?3, resolution = ?4, resolved_at = ?5 WHERE id = ?1 AND application_id = ?2 AND status = 'open'", id, appId, by, resolution, at);
export const addNote = (db: DB, appId: string, author: string, body: string, at: string) => run(db, "INSERT INTO recruitment_notes (id, application_id, author_id, body, created_at) VALUES (?1, ?2, ?3, ?4, ?5)", crypto.randomUUID(), appId, author, body, at);
export const notesOf = (db: DB, appId: string) => all<{ id: string; body: string; created_at: string; author_name: string | null }>(db,
  "SELECT n.id, n.body, n.created_at, u.full_name AS author_name FROM recruitment_notes n LEFT JOIN users u ON u.id = n.author_id WHERE n.application_id = ?1 ORDER BY n.created_at", appId);

// ---------- interviews ----------
export const createInterview = (db: DB, i: Interview, panel: string[]) => batch(db, [insertStmt(db, "interviews", i), ...panel.map((u) => stmt(db, "INSERT INTO interview_panel (interview_id, user_id) VALUES (?1, ?2)", i.id, u))]);
export const getInterview = (db: DB, id: string) => one<Interview>(db, "SELECT * FROM interviews WHERE id = ?1", id);
export const interviewsOf = (db: DB, appId: string) => all<Interview>(db, "SELECT * FROM interviews WHERE application_id = ?1 ORDER BY created_at", appId);
export const updateInterview = (db: DB, id: string, patch: Partial<Interview>) => update(db, "interviews", id, patch);
export const setPanel = (db: DB, id: string, panel: string[]) => batch(db, [stmt(db, "DELETE FROM interview_panel WHERE interview_id = ?1", id), ...panel.map((u) => stmt(db, "INSERT INTO interview_panel (interview_id, user_id) VALUES (?1, ?2)", id, u))]);
export const panelOf = (db: DB, id: string) => all<{ user_id: string; full_name: string; email: string }>(db, "SELECT p.user_id, u.full_name, u.email FROM interview_panel p JOIN users u ON u.id = p.user_id WHERE p.interview_id = ?1", id);
export const onPanel = async (db: DB, id: string, userId: string) => !!(await one(db, "SELECT 1 AS x FROM interview_panel WHERE interview_id = ?1 AND user_id = ?2", id, userId));
export const myInterviews = (db: DB, userId: string) => all<Interview & { ref: string; full_name: string | null; title: string | null; evaluated: number }>(db,
  `SELECT i.*, a.ref, p.full_name, v.title, EXISTS (SELECT 1 FROM interview_evaluations e WHERE e.interview_id = i.id AND e.evaluator_id = ?1) AS evaluated FROM interview_panel x
   JOIN interviews i ON i.id = x.interview_id JOIN applications a ON a.id = i.application_id JOIN applicants p ON p.id = a.applicant_id LEFT JOIN vacancies v ON v.id = a.vacancy_id
   WHERE x.user_id = ?1 AND i.status <> 'cancelled' ORDER BY COALESCE(i.scheduled_at, i.created_at) DESC LIMIT 100`, userId);
export const addEvaluation = (db: DB, e: { id: string; interview_id: string; evaluator_id: string; scores_json: string; recommendation: string; notes: string | null; created_at: string }) =>
  run(db, "INSERT INTO interview_evaluations (id, interview_id, evaluator_id, scores_json, recommendation, notes, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) ON CONFLICT(interview_id, evaluator_id) DO UPDATE SET scores_json = excluded.scores_json, recommendation = excluded.recommendation, notes = excluded.notes, created_at = excluded.created_at",
    e.id, e.interview_id, e.evaluator_id, e.scores_json, e.recommendation, e.notes, e.created_at);
export const evaluationsOf = (db: DB, interviewId: string) => all<{ evaluator_id: string; full_name: string; scores_json: string; recommendation: string; notes: string | null; created_at: string }>(db,
  "SELECT e.evaluator_id, u.full_name, e.scores_json, e.recommendation, e.notes, e.created_at FROM interview_evaluations e JOIN users u ON u.id = e.evaluator_id WHERE e.interview_id = ?1", interviewId);

// ---------- hiring decisions ----------
export const decisionFor = (db: DB, appId: string) => one<Decision>(db, "SELECT * FROM hiring_decisions WHERE application_id = ?1", appId);
export const createDecision = (db: DB, d: Decision) => insert(db, "hiring_decisions", d);
// Approval: the decision, the staff invitation and the application's stage, in ONE transaction, only from pending.
export async function approveDecision(db: DB, d: Decision, by: string, comment: string | null, at: string, invite: { id: string; email: string; full_name: string; token_hash: string; expires_at: string }, fromStatus: string) {
  const mine = "EXISTS (SELECT 1 FROM hiring_decisions WHERE id = ?1 AND status = 'approved' AND decided_at = ?2)";
  const r = await batch(db, [
    stmt(db, "UPDATE hiring_decisions SET status = 'approved', decided_by = ?3, decided_at = ?2, decision_comment = ?4 WHERE id = ?1 AND status = 'pending_approval'", d.id, at, by, comment),
    stmt(db, `INSERT INTO staff_invitations (id, email, full_name, role, admin_role, department_slug, position, token_hash, status, expires_at, created_at, created_by) SELECT ?3, ?4, ?5, ?6, ?7, ?8, CASE WHEN ?8 IS NULL THEN NULL ELSE 'staff' END, ?9, 'pending', ?10, ?2, ?11 WHERE ${mine}`,
      d.id, at, invite.id, invite.email, invite.full_name, d.account_role, d.admin_role, d.department_slug, invite.token_hash, invite.expires_at, by),
    stmt(db, `UPDATE hiring_decisions SET invitation_id = ?3 WHERE id = ?1 AND status = 'approved' AND decided_at = ?2`, d.id, at, invite.id),
    stmt(db, `UPDATE applications SET status = 'offer_issued', updated_at = ?2 WHERE id = ?3 AND status = ?4 AND ${mine}`, d.id, at, d.application_id, fromStatus),
    stmt(db, `INSERT INTO recruitment_stage_history (id, application_id, from_status, to_status, actor_id, reason, at) SELECT ?3, ?4, ?5, 'offer_issued', ?6, 'Hiring decision approved', ?2 WHERE changes() = 1 AND ${mine}`, d.id, at, crypto.randomUUID(), d.application_id, fromStatus, by),
  ]);
  return (r[0]?.meta?.changes ?? 0) === 1;
}
export const rejectDecision = (db: DB, id: string, by: string, comment: string | null, at: string) =>
  run(db, "UPDATE hiring_decisions SET status = 'rejected', decided_by = ?2, decided_at = ?4, decision_comment = ?3 WHERE id = ?1 AND status = 'pending_approval'", id, by, comment, at);
export const pendingDecisions = (db: DB) => all<Decision & { ref: string; full_name: string | null; title: string | null }>(db,
  "SELECT d.*, a.ref, p.full_name, v.title FROM hiring_decisions d JOIN applications a ON a.id = d.application_id JOIN applicants p ON p.id = a.applicant_id LEFT JOIN vacancies v ON v.id = a.vacancy_id WHERE d.status = 'pending_approval' ORDER BY d.recommended_at");

// ---------- outbox (every applicant message; previews where email is not configured) ----------
export const addOutbox = (db: DB, o: { id: string; application_id: string | null; kind: string; to_email: string; subject: string; body_html: string; status: string; created_at: string }) => insert(db, "recruitment_outbox", o);
export const listOutbox = (db: DB, limit: number) => all<{ id: string; application_id: string | null; kind: string; to_email: string; subject: string; body_html: string; status: string; created_at: string }>(db,
  "SELECT * FROM recruitment_outbox ORDER BY created_at DESC LIMIT ?1", limit);

// ---------- reports ----------
export type ReportFilter = { vacancyIds: string[] | null; vacancy?: string | null; department?: string | null; from?: string | null; to?: string | null; status?: string | null; country?: string | null; assessment?: string | null };
export async function report(db: DB, f: ReportFilter) {
  const w = ["a.status <> 'started'"], v: (string | null)[] = [];
  const p = (x: string | null) => { v.push(x); return `?${v.length}`; };
  if (f.vacancyIds) w.push(`a.vacancy_id IN (SELECT value FROM json_each(${p(JSON.stringify(f.vacancyIds))}))`);
  if (f.vacancy) w.push(`a.vacancy_id = ${p(f.vacancy)}`);
  if (f.department) w.push(`vc.department_slug = ${p(f.department)}`);
  if (f.from) w.push(`a.submitted_at >= ${p(f.from)}`);
  if (f.to) w.push(`a.submitted_at < ${p(f.to)}`);
  if (f.status) w.push(`a.status = ${p(f.status)}`);
  if (f.country) w.push(`pp.country = ${p(f.country)}`);
  if (f.assessment === "completed") w.push("t.status IN ('submitted', 'expired')"); else if (f.assessment === "not_started") w.push("t.id IS NULL AND a.assessment_id IS NOT NULL"); else if (f.assessment === "in_progress") w.push("t.status = 'in_progress'");
  const base = `FROM applications a JOIN applicants pp ON pp.id = a.applicant_id LEFT JOIN vacancies vc ON vc.id = a.vacancy_id LEFT JOIN assessment_attempts t ON t.application_id = a.id WHERE ${w.join(" AND ")}`;
  const latest = "(SELECT s.overall FROM assessment_scores s WHERE s.attempt_id = t.id ORDER BY s.created_at DESC, s.rowid DESC LIMIT 1)";
  // Days from submission to the first time a stage was reached (only applications that reached it).
  const days = (stage: string) => `SELECT AVG(julianday((SELECT MIN(h.at) FROM recruitment_stage_history h WHERE h.application_id = a.id AND h.to_status = '${stage}')) - julianday(a.submitted_at)) AS d ${base} AND EXISTS (SELECT 1 FROM recruitment_stage_history h WHERE h.application_id = a.id AND h.to_status = '${stage}')`;
  const [totals, byStatus, byVacancy, byDepartment, byCountry, distribution, byProgramme, bySource, toShortlist, toHire] = await Promise.all([
    one<Record<string, number | null>>(db, `SELECT COUNT(*) AS applications, SUM(a.assessment_id IS NOT NULL) AS with_assessment, SUM(t.status IN ('submitted', 'expired')) AS assessments_completed,
      AVG(${latest}) AS average_score, SUM(a.status = 'shortlisted') AS shortlisted, SUM(a.status = 'awaiting_review') AS awaiting_review,
      SUM(a.status IN ('offer_issued', 'offer_accepted', 'offer_declined', 'hired')) AS offers, SUM(a.status IN ('offer_accepted', 'hired')) AS offers_accepted, SUM(a.status = 'offer_declined') AS offers_declined, SUM(a.status = 'hired') AS hires,
      SUM(EXISTS (SELECT 1 FROM recruitment_stage_history h WHERE h.application_id = a.id AND h.to_status = 'shortlisted')) AS ever_shortlisted,
      SUM(EXISTS (SELECT 1 FROM interviews i WHERE i.application_id = a.id AND i.status <> 'cancelled')) AS interviewed,
      (SELECT COUNT(*) FROM interviews i WHERE i.status = 'scheduled' AND i.application_id IN (SELECT a.id ${base})) AS interviews_scheduled ${base}`, ...v),
    all<{ status: string; n: number }>(db, `SELECT a.status, COUNT(*) AS n ${base} GROUP BY a.status`, ...v),
    all<{ id: string | null; title: string | null; n: number; avg: number | null; hires: number }>(db, `SELECT a.vacancy_id AS id, COALESCE(vc.title, 'General applications') AS title, COUNT(*) AS n, AVG(${latest}) AS avg, SUM(a.status = 'hired') AS hires ${base} GROUP BY a.vacancy_id ORDER BY n DESC LIMIT 50`, ...v),
    all<{ department: string | null; n: number }>(db, `SELECT vc.department_slug AS department, COUNT(*) AS n ${base} GROUP BY vc.department_slug ORDER BY n DESC`, ...v),
    all<{ country: string | null; n: number }>(db, `SELECT pp.country, COUNT(*) AS n ${base} GROUP BY pp.country ORDER BY n DESC LIMIT 30`, ...v),
    // Latest overall score in bands of 10 (scored applications only).
    all<{ band: number; n: number }>(db, `SELECT MIN(9, CAST(${latest} / 10 AS INTEGER)) AS band, COUNT(*) AS n ${base} AND ${latest} IS NOT NULL GROUP BY band ORDER BY band`, ...v),
    all<{ programme: string; n: number }>(db, `SELECT ap.name_snapshot AS programme, COUNT(*) AS n FROM application_programmes ap WHERE ap.application_id IN (SELECT a.id ${base}) GROUP BY ap.programme_slug ORDER BY n DESC LIMIT 40`, ...v),
    all<{ source: string | null; n: number }>(db, `SELECT a.source, COUNT(*) AS n ${base} GROUP BY a.source ORDER BY n DESC LIMIT 20`, ...v),
    one<{ d: number | null }>(db, days("shortlisted"), ...v),
    one<{ d: number | null }>(db, days("hired"), ...v),
  ]);
  return { totals, byStatus, byVacancy, byDepartment, byCountry, distribution, byProgramme, bySource, daysToShortlist: toShortlist?.d ?? null, daysToHire: toHire?.d ?? null };
}
export const activeVacancyCount = async (db: DB, now: string) => (await one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM vacancies WHERE status = 'published' AND (closes_at IS NULL OR closes_at > ?1)", now))?.n ?? 0;
export const exportRows = (db: DB, f: AppFilter) => listApplications(db, f);

// ---------- anonymisation (retention procedure) ----------
export async function anonymise(db: DB, applicantId: string, at: string) {
  const docs = await all<{ file_key: string }>(db, "SELECT d.file_key FROM application_documents d JOIN applications a ON a.id = d.application_id WHERE a.applicant_id = ?1 AND d.deleted_at IS NULL", applicantId);
  const apps = "SELECT id FROM applications WHERE applicant_id = ?1";
  await batch(db, [
    stmt(db, "UPDATE applicants SET email = 'anonymised-' || id || '@invalid', full_name = NULL, phone = NULL, city = NULL, links_json = '{}', anonymised_at = ?2, updated_at = ?2 WHERE id = ?1", applicantId, at),
    stmt(db, `UPDATE applications SET experience = NULL, education = NULL, skills_json = '[]', motivation = NULL, certifications = NULL, employment_history = NULL, competencies = NULL, accommodation_request = NULL, updated_at = ?2 WHERE id IN (${apps})`, applicantId, at),
    stmt(db, `UPDATE application_programmes SET teaching_experience = NULL, professional_experience = NULL, qualifications = NULL, tools = NULL, availability = NULL, portfolio_url = NULL, projects = NULL, industry_experience = NULL, methodology = NULL, outcomes = NULL, preferred_arrangement = NULL WHERE application_id IN (${apps})`, applicantId),
    stmt(db, `UPDATE application_documents SET deleted_at = ?2, file_name = 'deleted' WHERE application_id IN (${apps}) AND deleted_at IS NULL`, applicantId, at),
    stmt(db, `DELETE FROM assessment_responses WHERE attempt_id IN (SELECT id FROM assessment_attempts WHERE application_id IN (${apps}))`, applicantId),
    stmt(db, `DELETE FROM recruitment_outbox WHERE application_id IN (${apps})`, applicantId),
    stmt(db, "DELETE FROM applicant_sessions WHERE applicant_id = ?1", applicantId),
    stmt(db, "DELETE FROM applicant_tokens WHERE applicant_id = ?1", applicantId),
  ]);
  return docs.map((d) => d.file_key);
}

// Active staff who can be given a recruitment grant (administrators) or sit on an interview panel (administrators and
// verified instructors).
export const activeStaff = (db: DB) => all<{ id: string; full_name: string; email: string; role: string; admin_role: string | null }>(db,
  "SELECT id, full_name, email, role, admin_role FROM users WHERE status = 'active' AND removed_at IS NULL AND (role = 'admin' OR (role = 'instructor' AND (verification IS NULL OR verification = 'approved'))) ORDER BY full_name LIMIT 500");
// Where the pipeline is stuck: open applications that have not moved for 7 days, by stage.
export const stuck = (db: DB, vacancyIds: string[] | null, before: string) => all<{ status: string; n: number }>(db,
  `SELECT status, COUNT(*) AS n FROM applications WHERE status NOT IN ('started', 'hired', 'not_selected', 'withdrawn', 'closed') AND updated_at < ?1 ${vacancyIds ? "AND vacancy_id IN (SELECT value FROM json_each(?2))" : ""} GROUP BY status ORDER BY n DESC`,
  before, ...(vacancyIds ? [JSON.stringify(vacancyIds)] : []));
export const pendingInvitationFor = async (db: DB, email: string) => !!(await one(db, "SELECT 1 AS x FROM staff_invitations WHERE email = ?1 AND status = 'pending'", email));
export const awaitingReminder = (db: DB, before: string, limit: number) => all<{ id: string; ref: string; email: string; full_name: string | null; title: string | null }>(db,
  "SELECT a.id, a.ref, p.email, p.full_name, v.title FROM applications a JOIN applicants p ON p.id = a.applicant_id LEFT JOIN vacancies v ON v.id = a.vacancy_id WHERE a.status = 'awaiting_assessment' AND a.reminder_sent_at IS NULL AND a.submitted_at < ?1 LIMIT ?2", before, limit);

// ---------- ranking history (append-only snapshots taken whenever a score is added) ----------
export const addRankingSnapshot = (db: DB, r: { id: string; vacancy_id: string; assessment_id: string; reason: string; actor_id: string; rows_json: string; computed_at: string }) => insert(db, "recruitment_rankings", r);
export const rankingHistory = (db: DB, vacancyId: string, assessmentId: string, limit = 30) => all<{ id: string; reason: string; actor_id: string; actor_name: string | null; rows_json: string; computed_at: string }>(db,
  "SELECT r.id, r.reason, r.actor_id, u.full_name AS actor_name, r.rows_json, r.computed_at FROM recruitment_rankings r LEFT JOIN users u ON u.id = r.actor_id WHERE r.vacancy_id = ?1 AND r.assessment_id = ?2 ORDER BY r.computed_at DESC, r.rowid DESC LIMIT ?3", vacancyId, assessmentId, limit);

// The ranking for ONE vacancy and ONE assessment version. Only completed, unflagged evaluations are ranked; flagged
// or incomplete ones are listed separately ("awaiting human review") until a person reviews them.
export async function computeRanking(db: DB, vacancyId: string, x: Assessment) {
  const rubric = JSON.parse(x.rubric_json || "[]") as Competency[];
  const all = await scoredFor(db, vacancyId, x.id);
  const comp = (j: string) => { try { return JSON.parse(j) as Record<string, number | null>; } catch { return {}; } };
  const rows = all.filter((r) => r.overall !== null && !r.needs_review).map((r) => ({ id: r.id, ref: r.ref, name: r.full_name, status: r.status, completedAt: r.submitted_at, appliedAt: r.app_submitted_at,
    overall: r.overall!, competencies: comp(r.competencies_json), source: r.source, summary: r.summary, years: r.years, programmes: r.programmes ? r.programmes.split(",") : [], interview: r.interview }));
  return { rubric, rows: rank(rows, rubric), awaitingReview: all.filter((r) => r.overall === null || r.needs_review).map((r) => ({ id: r.id, ref: r.ref, name: r.full_name, status: r.status, overall: r.overall, completedAt: r.submitted_at })) };
}
// Kept after every score added (AI or a person's correction): who was where, and why it was recalculated.
export async function snapshotRanking(db: DB, appId: string, assessmentId: string, reason: string, actor: string) {
  const app = await one<{ vacancy_id: string | null }>(db, "SELECT vacancy_id FROM applications WHERE id = ?1", appId);
  const x = await one<Assessment>(db, "SELECT * FROM assessments WHERE id = ?1", assessmentId);
  if (!app?.vacancy_id || !x) return;
  const r = await computeRanking(db, app.vacancy_id, x);
  const rows = r.rows.map((x) => ({ id: x.id, ref: x.ref, rank: x.rank, tied: x.tied, overall: x.overall, source: x.source }));
  await addRankingSnapshot(db, { id: crypto.randomUUID(), vacancy_id: app.vacancy_id, assessment_id: x.id, reason, actor_id: actor, rows_json: JSON.stringify({ ranked: rows, awaitingReview: r.awaitingReview.map((a) => a.ref) }), computed_at: new Date().toISOString() });
}
export const vacancyAudit = (db: DB, vacancyId: string) => all<{ at: string; action: string; actor_name: string | null; detail: string | null }>(db,
  "SELECT l.at, l.action, u.full_name AS actor_name, l.detail FROM audit_log l LEFT JOIN users u ON u.id = l.actor_id WHERE l.target_type = 'vacancy' AND l.target_id = ?1 ORDER BY l.at DESC LIMIT 200", vacancyId);
