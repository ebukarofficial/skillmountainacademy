// The 21 instructor vacancies of December 2026 (Owner approval, 5 Dec 2026). Content only: the migration
// (migrations/0023_instructor_vacancies.sql) is generated from these files by scripts/recruitment/build-seed.mts, and the
// tests check the generated file matches them. Each assessment has, in this order:
//   4 written knowledge questions (competency "applied"),
//   15 single-answer multiple-choice questions (competency "knowledge"; the correct option is marked by its index),
//   the 3 standard essays (STANDARD_ESSAYS, competencies "teaching" and "professional"),
//   2 role-specific essays (competency "teaching").
export type Written = [prompt: string, guide: string];
export type Mcq = [prompt: string, options: [string, string, string, string], correct: 0 | 1 | 2 | 3];
export type Essay = [prompt: string, guide: string];
export type RoleSeed = {
  n: number;                    // 1 to 21, the order in the recruitment brief
  slug: string;                 // the vacancy's public address: /career/apply/?vacancy=<slug>
  title: string;
  school: string;               // catalogue school slug (migration 0011)
  programmes: string[];         // existing programme slugs this role teaches (linked only if they exist)
  planned: string | null;       // the specialisation to teach when no existing programme matches (D: programmes are not created here)
  area: string;                 // short subject phrase used in the summary and rubric labels
  summary: string;
  duties: string[];             // role-specific responsibilities (common ones are added)
  skills: string[];             // role-specific required skills (common ones are added)
  desirable: string[];
  written: [Written, Written, Written, Written];
  mcq: Mcq[];                   // exactly 15
  essays: [Essay, Essay];
};
