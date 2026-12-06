// Migration 0026 (recruitment schema repair) on a database shaped like production on 5 Dec 2026: the FIRST 0019
// (3 Dec), then 0020 to 0024 with the Owner's hand-made 0023_zz_vacancy_columns.sql, and 0025 — with live applicant
// records in every recruitment table. Behaviour only: the real migration files applied by the test D1 (Miniflare).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyMigrations, execLocal, localTarget, query } from "../scripts/db/d1.mts";
import { readSchema } from "../scripts/db/dump.mts";
import { startWorker, SECRETS } from "./worker-harness.ts";

type W = Awaited<ReturnType<typeof startWorker>>;
const workers: W[] = [];
after(async () => { for (const w of workers) await w.dispose(); });
const T = "2026-12-05T08:00:00.000Z";

async function production() {
  const w = await startWorker({ env: { ...SECRETS }, migrationsUpTo: "0025_teaching_sessions.sql" });
  workers.push(w);
  const db = await w.db();
  const vac = (await db.prepare("SELECT id FROM vacancies WHERE seed_key = 'instructor-2026-12-01'").first<{ id: string }>())!.id;
  const asm = (await db.prepare("SELECT id FROM assessments WHERE vacancy_id = ?1").bind(vac).first<{ id: string }>())!.id;
  const item = (await db.prepare("SELECT id FROM assessment_items WHERE assessment_id = ?1 ORDER BY position LIMIT 1").bind(asm).first<{ id: string }>())!.id;
  await db.batch([
    db.prepare("INSERT INTO applicants (id, email, full_name, created_at, updated_at) VALUES ('ap1', 'chidi@example.com', 'Chidi Okafor', ?1, ?1)").bind(T),
    db.prepare("INSERT INTO applicants (id, email, full_name, created_at, updated_at) VALUES ('ap2', 'ngozi@example.com', 'Ngozi Eze', ?1, ?1)").bind(T),
    db.prepare("INSERT INTO applications (id, ref, applicant_id, vacancy_id, kind, status, experience, skills_json, motivation, accommodation_request, consent_json, assessment_id, submitted_at, created_at, updated_at) VALUES ('a1', 'SMA-R-0001', 'ap1', ?1, 'vacancy', 'awaiting_review', '6 years', '[\"Teaching\"]', 'I teach.', 'Screen reader', '{\"privacy\":true}', ?2, ?3, ?3, ?3)").bind(vac, asm, T),
    db.prepare("INSERT INTO applications (id, ref, applicant_id, kind, status, created_at, updated_at) VALUES ('a2', 'SMA-R-0002', 'ap2', 'general', 'started', ?1, ?1)").bind(T),
    db.prepare("INSERT INTO application_programmes (application_id, programme_slug, name_snapshot, lifecycle_snapshot, years) VALUES ('a1', 'webdev', 'Web Development', 'active', 6)"),
    db.prepare("INSERT INTO application_documents (id, application_id, kind, file_key, file_name, content_type, size, uploaded_by, uploaded_at) VALUES ('d1', 'a1', 'cv', 'careers/a1/cv.pdf', 'CV.pdf', 'application/pdf', 1200, 'ap1', ?1)").bind(T),
    db.prepare("INSERT INTO assessment_attempts (id, application_id, assessment_id, status, started_at, submitted_at, score_status) VALUES ('t1', 'a1', ?1, 'submitted', ?2, ?2, 'scored')").bind(asm, T),
    db.prepare("INSERT INTO assessment_responses (attempt_id, item_id, answer, answered_at) VALUES ('t1', ?1, 'My answer', ?2)").bind(item, T),
    db.prepare("INSERT INTO assessment_scores (id, attempt_id, source, rubric_version, overall, competencies_json, items_json, created_by, created_at) VALUES ('s1', 't1', 'ai', 1, 71.5, '{}', '[]', 'system', ?1)").bind(T),
    db.prepare("INSERT INTO recruitment_stage_history (id, application_id, from_status, to_status, actor_id, at) VALUES ('h1', 'a1', 'submitted', 'awaiting_review', 'system', ?1)").bind(T),
    db.prepare("INSERT INTO recruitment_notes (id, application_id, author_id, body, created_at) VALUES ('n1', 'a1', 'owner', 'Strong teaching sample.', ?1)").bind(T),
    db.prepare("INSERT INTO review_requests (id, application_id, reason, created_at) VALUES ('r1', 'a1', 'Please re-check question 3', ?1)").bind(T),
    db.prepare("INSERT INTO interviews (id, application_id, round, status, created_by, created_at, updated_at) VALUES ('i1', 'a1', 'Panel', 'proposed', 'owner', ?1, ?1)").bind(T),
    db.prepare("INSERT INTO recruitment_outbox (id, application_id, kind, to_email, subject, body_html, status, created_at) VALUES ('o1', 'a1', 'application_received', 'chidi@example.com', 'Received', '<p>Hi</p>', 'sent', ?1)").bind(T),
  ]);
  return { w, db, vac };
}
const dump = async (db: D1Database, t: string, order: string) => JSON.stringify((await db.prepare(`SELECT * FROM ${t} ORDER BY ${order}`).all()).results);

test("RR.1 0026 keeps every row and value, every reference still resolves, and the missing columns and statuses now exist", async () => {
  const { w, db, vac } = await production();
  // The production shape really lacks them: these are what failed on the live site.
  await assert.rejects(db.prepare("UPDATE vacancies SET status = 'archived' WHERE id = ?1").bind(vac).run(), /CHECK constraint/);
  await assert.rejects(db.prepare("SELECT years_experience FROM applications").all(), /no such column/);
  await assert.rejects(db.prepare("SELECT score_tries FROM assessment_attempts").all(), /no such column/);
  await assert.rejects(db.prepare("SELECT 1 FROM recruitment_rankings").all(), /no such table/);
  const tables = ["vacancies:id", "vacancy_programmes:vacancy_id, programme_slug", "assessments:id", "assessment_items:id", "applicants:id", "applications:id", "application_programmes:application_id",
    "application_documents:id", "assessment_attempts:id", "assessment_responses:attempt_id", "assessment_scores:id", "recruitment_stage_history:id", "recruitment_notes:id", "review_requests:id", "interviews:id", "recruitment_outbox:id", "audit_log:id"];
  const before: Record<string, string> = {};
  for (const x of tables) { const [t, o] = x.split(":"); before[t] = await dump(db, t, o); }

  assert.deepEqual(await w.applyPending(), ["0026_recruitment_schema_repair.sql", "0027_assessment_model.sql", "0028_grades_records.sql"]);

  // Rebuilt tables: same rows, same values (new columns at their defaults).
  const strip = (json: string, cols: string[]) => JSON.stringify((JSON.parse(json) as Record<string, unknown>[]).map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !cols.includes(k)).sort(([a], [b]) => a.localeCompare(b)))));
  const NEW: Record<string, string[]> = { applications: ["years_experience", "certifications", "employment_history", "competencies", "source", "extra_minutes"], application_programmes: ["methodology", "outcomes", "preferred_arrangement"],
    application_documents: ["interview_id"], assessment_attempts: ["score_tries"], review_requests: ["kind"], interviews: ["questions_json"] };
  for (const x of tables) {
    const [t, o] = x.split(":");
    assert.equal(strip(await dump(db, t, o), NEW[t] ?? []), strip(before[t], NEW[t] ?? []), `${t}: rows and values unchanged`);
  }
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM vacancies WHERE status = 'published'").first<{ n: number }>())!.n, 21);
  const a1 = (await db.prepare("SELECT extra_minutes, years_experience FROM applications WHERE id = 'a1'").first<{ extra_minutes: number; years_experience: number | null }>())!;
  assert.deepEqual([a1.extra_minutes, a1.years_experience], [0, null]);
  assert.deepEqual((await db.prepare("SELECT kind FROM review_requests").first()), { kind: "review" });
  assert.deepEqual((await db.prepare("SELECT score_tries FROM assessment_attempts").first()), { score_tries: 0 });
  assert.deepEqual((await db.prepare("PRAGMA foreign_key_check").all()).results, [], "no broken references");
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE '%_hold'").first<{ n: number }>())!.n, 0, "holding tables removed");

  // What the live screens need now works.
  await db.prepare("UPDATE vacancies SET status = 'archived' WHERE id = ?1").bind(vac).run();
  await db.prepare("UPDATE applications SET status = 'info_requested', years_experience = 6, extra_minutes = 30 WHERE id = 'a1'").run();
  for (const s of ["offer_prepared", "offer_declined"]) await db.prepare("UPDATE applications SET status = ?1 WHERE id = 'a2'").bind(s).run();
  await db.prepare("INSERT INTO recruitment_outbox (id, kind, to_email, subject, body_html, status, created_at) VALUES ('o2', 'note', 'x@example.com', 'S', 'B', 'held', ?1)").bind(T).run();
  await db.prepare("INSERT INTO recruitment_rankings (id, vacancy_id, assessment_id, reason, actor_id, rows_json, computed_at) SELECT 'rk1', id, (SELECT id FROM assessments WHERE vacancy_id = ?1), 'score', 'system', '[]', ?2 FROM vacancies WHERE id = ?1").bind(vac, T).run();
  // Constraints still hold after the rebuild.
  await assert.rejects(db.prepare("UPDATE applications SET status = 'promoted' WHERE id = 'a1'").run(), /CHECK constraint/);
  await assert.rejects(db.prepare("INSERT INTO applications (id, ref, applicant_id, kind, status, created_at, updated_at) VALUES ('a3', 'SMA-R-0001', 'ap2', 'general', 'started', 'x', 'x')").run(), /UNIQUE/);
  await assert.rejects(db.prepare("INSERT INTO applications (id, ref, applicant_id, kind, created_at, updated_at) VALUES ('a4', 'SMA-R-0004', 'nobody', 'general', 'x', 'x')").run(), /FOREIGN KEY/);
  await assert.rejects(db.prepare("DELETE FROM vacancies WHERE id = ?1").bind(vac).run(), /FOREIGN KEY/, "vacancies are still referenced");
  await assert.rejects(db.prepare("DELETE FROM recruitment_rankings").run(), /append_only/);
  await assert.rejects(db.prepare("DELETE FROM assessment_scores").run(), /append_only/);
});

test("RR.2 applied the way production applies it (wrangler d1 migrations apply): data kept, and the result equals the expected schema", () => {
  const root = mkdtempSync(join(tmpdir(), "sma-rr-"));
  const mig = join(root, "migrations"); mkdirSync(mig);
  const all = readdirSync("migrations").filter((f) => f.endsWith(".sql")).sort();
  for (const f of all.filter((x) => x <= "0025_teaching_sessions.sql")) copyFileSync(join("migrations", f), join(mig, f));
  const t = localTarget(join(root, "d1"), { migrationsDir: mig });
  try {
    applyMigrations(t);
    execLocal(t, `INSERT INTO applicants (id, email, created_at, updated_at) VALUES ('ap1', 'chidi@example.com', '${T}', '${T}');
      INSERT INTO applications (id, ref, applicant_id, vacancy_id, kind, status, created_at, updated_at) SELECT 'a1', 'SMA-R-0001', 'ap1', id, 'vacancy', 'submitted', '${T}', '${T}' FROM vacancies WHERE seed_key = 'instructor-2026-12-01';
      INSERT INTO application_documents (id, application_id, kind, file_key, file_name, content_type, size, uploaded_by, uploaded_at) VALUES ('d1', 'a1', 'cv', 'k', 'CV.pdf', 'application/pdf', 10, 'ap1', '${T}');
      INSERT INTO recruitment_outbox (id, application_id, kind, to_email, subject, body_html, status, created_at) VALUES ('o1', 'a1', 'application_received', 'chidi@example.com', 'S', 'B', 'sent', '${T}');`);
    for (const f of all.filter((x) => x > "0025_teaching_sessions.sql")) copyFileSync(join("migrations", f), join(mig, f)); // 0026 and anything after it
    applyMigrations(t);
    const applied = query(t, "SELECT name FROM d1_migrations ORDER BY id")[0].map((r) => String(r.name));
    assert.deepEqual(applied.slice(applied.indexOf("0023_recruitment_live.sql"), applied.indexOf("0026_recruitment_schema_repair.sql") + 1), ["0023_recruitment_live.sql", "0023_zz_vacancy_columns.sql", "0024_instructor_vacancies.sql", "0025_teaching_sessions.sql", "0026_recruitment_schema_repair.sql"]);
    assert.deepEqual(query(t, "SELECT a.ref, a.status, d.file_name, o.status AS mail, (SELECT COUNT(*) FROM vacancies) AS vacancies FROM applications a JOIN application_documents d ON d.application_id = a.id JOIN recruitment_outbox o ON o.application_id = a.id")[0].map((r) => ({ ...r })),
      [{ ref: "SMA-R-0001", status: "submitted", file_name: "CV.pdf", mail: "sent", vacancies: 21 }]);
    const norm = (e: { type: string; name: string; sql: string | null }) => `${e.type}:${e.name}:${(e.sql ?? "").replace(/\s+/g, " ").trim()}`;
    const skip = (n: string) => n.startsWith("sqlite_") || n.startsWith("_cf_") || n === "d1_migrations";
    const expected = (JSON.parse(readFileSync("db/schema.expected.json", "utf8")).schema as { type: string; name: string; sql: string }[]).filter((e) => !skip(e.name)).map(norm).sort();
    assert.deepEqual(readSchema(t).filter((e) => !skip(e.name)).map(norm).sort(), expected, "the repaired database matches the schema this Worker expects");
  } finally { rmSync(root, { recursive: true, force: true }); }
});
