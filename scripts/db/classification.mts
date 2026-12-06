// Backup classification of every table in the Academy database (Stage 3A).
//
// Every table is backed up in full; the class says how its loss would hurt and how it must be treated. Financial,
// academic, identity and security records are NEVER disposable, even where the application could regenerate something
// similar. A test fails when a migration adds a table that is not classified here.
//
//   identity        who people are: accounts, applicants, staff/registration numbers
//   academic        teaching records: enrolments, timetables, classes and attendance, work, grades, progress, content
//   financial       money: orders, instalments, payments, payment events, price holds
//   admissions      applications, admission periods, enquiries, call bookings
//   communications  messages, notifications, assistant conversations, contact history
//   security        audit log, owner record, two-step sign-in, removal requests, platform settings
//   reference       data the migrations themselves create (programme catalogue, migration history)
//   disposable      short-lived operational rows that are safe to lose: sign-in links, sessions, rate-limit counters,
//                   technical error records (still backed up; after a restore, sessions are cleared, see the runbook)
export type DataClass = "identity" | "academic" | "financial" | "admissions" | "communications" | "security" | "reference" | "disposable";
export type TableClass = { class: DataClass; seeded?: boolean; note?: string };

export const CLASSIFICATION: Record<string, TableClass> = {
  users: { class: "identity", note: "students, instructors, administrators; removed staff stay as records" },
  registrations: { class: "identity", note: "applicants and learners as registered" },
  id_sequences: { class: "identity", seeded: true, note: "last issued registration/staff numbers: losing it could reissue numbers" },
  instructor_programmes: { class: "identity", note: "which programmes each instructor may teach" },
  enrolments: { class: "academic" },
  timetables: { class: "academic" },
  class_sessions: { class: "academic", note: "classes and ATTENDANCE (status completed/missed)" },
  session_notes: { class: "academic", note: "instructor notes per class; the summary a student may read" },
  academy_holidays: { class: "academic", note: "dates on which no class runs" },
  assignments: { class: "academic" },
  submissions: { class: "academic", note: "student work and GRADES (score, graded_at)" },
  quizzes: { class: "academic" },
  quiz_attempts: { class: "academic", note: "assessment history" },
  assessment_sets: { class: "academic", note: "Prompt 12: work and exams created once for a programme or group and issued to each student" },
  question_bank: { class: "academic", note: "Prompt 12: questions per programme (teaching content; answers included)" },
  grade_corrections: { class: "academic", note: "Prompt 13: every mark changed after it was given, with the reason (append-only)" },
  lesson_progress: { class: "academic" },
  weekly_items: { class: "academic" },
  courses: { class: "academic" },
  lessons: { class: "academic" },
  resources: { class: "academic" },
  resource_chunks: { class: "academic", note: "full-text search index of resources (FTS5)" },
  instructor_ratings: { class: "academic" },
  orders: { class: "financial" },
  payment_attempts: { class: "financial", note: "Paystack checkout attempts per instalment (no card data)" },
  departments: { class: "reference", note: "organisational units (owner-defined)" },
  staff_assignments: { class: "identity", note: "department membership and heads" },
  staff_invitations: { class: "identity", note: "invitation records; token stored as a hash" },
  approval_requests: { class: "identity", note: "administrative requests and decisions" },
  execution_fences: { class: "security", note: "proof that an approved action committed, one row per committed run (Stage E.2)" },
  instalments: { class: "financial" },
  payments: { class: "financial" },
  payment_exceptions: { class: "financial" },
  webhook_events: { class: "financial", note: "payment-provider events already processed (prevents double crediting)" },
  holds: { class: "financial", note: "timed price holds" },
  programme_admissions: { class: "admissions", seeded: true },
  admission_periods: { class: "admissions" },
  call_bookings: { class: "admissions" },
  assistant_enquiries: { class: "admissions" },
  children_enquiries: { class: "admissions" },
  messages: { class: "communications" },
  notifications: { class: "communications" },
  ai_messages: { class: "communications" },
  contact_log: { class: "communications" },
  audit_log: { class: "security" },
  owner_record: { class: "security" },
  mfa_factors: { class: "security", note: "secrets encrypted with MFA_ENCRYPTION_KEY (not in the backup): restore needs the same key" },
  mfa_recovery_codes: { class: "security", note: "hashed recovery codes" },
  staff_removal_requests: { class: "security" },
  app_settings: { class: "security", note: "platform settings incl. owner policy, retention, used recovery tokens" },
  programmes: { class: "reference", seeded: true },
  schools: { class: "reference", seeded: true },
  programme_drafts: { class: "reference", seeded: true, note: "unpublished catalogue edits; never public" },
  d1_migrations: { class: "reference", note: "migration history: required to know the schema version" },
  auth_tokens: { class: "disposable" },
  auth_sessions: { class: "disposable" },
  rate_limits: { class: "disposable" },
  // Recruitment (0019): applicants and their applications are admissions-type records; scores, stage history and
  // hiring decisions are kept for accountability. Applicant links and sessions are short-lived.
  recruitment_access: { class: "security", note: "Owner grants of recruitment roles (with revocation history)" },
  vacancies: { class: "admissions" }, vacancy_team: { class: "admissions" }, vacancy_programmes: { class: "admissions" },
  assessments: { class: "admissions", note: "versioned role assessments and rubrics" }, assessment_items: { class: "admissions" },
  applicants: { class: "identity", note: "careers applicants (no account; email-link access)" },
  applications: { class: "admissions" }, application_programmes: { class: "admissions" }, application_documents: { class: "admissions", note: "metadata; files are in R2" },
  assessment_attempts: { class: "admissions" }, assessment_responses: { class: "admissions" },
  assessment_scores: { class: "admissions", note: "append-only AI and human evaluations" }, review_requests: { class: "admissions" },
  recruitment_stage_history: { class: "admissions", note: "append-only" }, recruitment_notes: { class: "admissions" },
  interviews: { class: "admissions" }, interview_panel: { class: "admissions" }, interview_evaluations: { class: "admissions" },
  hiring_decisions: { class: "admissions", note: "Owner approvals linked to staff invitations" },
  recruitment_rankings: { class: "admissions", note: "append-only ranking snapshots (audit)" },
  recruitment_outbox: { class: "communications", note: "record of every email to an applicant (links redacted)" },
  applicant_tokens: { class: "disposable" },
  applicant_sessions: { class: "disposable" },
  error_log: { class: "disposable" },
  // Operations (0020): the record of daily backups and of operations alert emails.
  backup_runs: { class: "security", note: "daily in-Worker D1 backup runs (progress, result); rows are not copied into the backup itself" },
  ops_alerts: { class: "communications", note: "operations alert emails (address and reasons, no personal data)" },
};

// Rows that are genuinely the Academy's records (not created by migrations, not disposable).
export const isInstitutional = (table: string) => {
  const c = CLASSIFICATION[table];
  return !!c && c.class !== "reference" && c.class !== "disposable" && !c.seeded;
};
