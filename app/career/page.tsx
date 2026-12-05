import type { Metadata } from "next";
import Link from "next/link";
import { Arrow, SERIF, btnOutline, btnPrimary } from "../brand";
import { CareerFooter, CareerHeader } from "./career-chrome";
import { VacancyCatalogue } from "./careers-client";

// Reached by its direct address only: it is not linked from the site's navigation, footer or sitemap, and asks search
// engines not to index it. Being unlisted is NOT a security control: everything behind it (applications, documents,
// assessments, staff tools) is protected on the server.
export const metadata: Metadata = {
  title: "Careers | Skill Mountain Academy",
  description: "Recruitment portal of Skill Mountain Academy: instructor, academic, institutional and technology roles. Browse open vacancies, apply online and track your application.",
  alternates: { canonical: "/career/" },
  robots: { index: false, follow: false },
};

// Institutional values only. No salaries, benefits or conditions appear here unless the Owner approves them for a
// specific vacancy (shown on that vacancy).
const VALUES: [string, string][] = [
  ["Excellence in education", "We hold our teaching, our materials and our operations to a high standard, and we keep improving them."],
  ["Practical, industry-relevant learning", "Our programmes are built around real tools, real projects and the skills employers ask for."],
  ["Innovation and intelligent technology", "We use modern technology, including AI, thoughtfully, to support people rather than replace them."],
  ["Individualised student development", "Every student learns one-on-one with an assigned instructor and a plan built around them."],
  ["Professional growth", "We value people who keep learning, share what they know and grow with the institution."],
  ["Accountability and integrity", "We are honest with students and with each other, and we take responsibility for our work."],
  ["Collaborative institutional culture", "Faculty, administration and technical teams work together towards the same outcomes."],
  ["Global outlook", "We serve learners across countries and welcome professionals from different backgrounds."],
];
const STEPS: [string, string][] = [
  ["Apply", "Choose a vacancy, complete the form and upload your CV."],
  ["Role assessment", "A short assessment designed for the role you chose."],
  ["Human review", "Our recruitment team reviews every application. AI-assisted scoring supports them; it never decides alone."],
  ["Interview", "Shortlisted candidates meet the team. Teaching roles include a short teaching demonstration."],
  ["Decision and onboarding", "Successful candidates receive an offer and a personal staff invitation."],
];
const EXPECT: [string, string][] = [
  ["Mastery of your field", "We expect real, current expertise, demonstrated in your work and able to stand up to practical questions."],
  ["Teaching that leads to practice", "Whatever your role, our purpose is learners who can do the work, not only describe it."],
  ["Care for each learner", "Our model is individual: people here take responsibility for the progress of the person in front of them."],
  ["Integrity and confidentiality", "We handle student, colleague and institutional information carefully, and we are honest about what we know."],
  ["Reliability", "We keep commitments, meet deadlines and communicate early when something changes."],
  ["Continuous improvement", "We ask for feedback, measure what matters and improve our programmes and our own practice."],
];
// How assessment works: shown before anyone applies, so the role of AI is clear.
const ASSESS: [string, string][] = [
  ["Scored automatically", "Multiple-choice and exact-answer questions are marked against the correct answer."],
  ["AI-assisted review", "Written, scenario and practical answers are reviewed with AI assistance against the role's published criteria. Every AI score must point to evidence in your answer."],
  ["Reviewed by people", "Our recruitment team reviews every result, can correct a score with a recorded reason, and makes every interview and hiring decision."],
  ["Your statements", "Experience and qualifications you describe are treated as your own statements until they are verified; nothing is assumed."],
];

export default function CareersPage() {
  return (
    <>
      <CareerHeader />
      <main id="main" className="overflow-x-clip bg-paper">
        <section className="border-b border-ink/[0.06]">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-16 sm:py-24 lg:grid-cols-[1.4fr_1fr] lg:items-center">
            <div>
              <p className="flex items-center gap-2 font-display text-sm font-semibold text-indigo"><span className="h-2 w-2 rounded-full bg-brand-orange" aria-hidden="true" />Careers at Skill Mountain Academy</p>
              <h1 className={`${SERIF} mt-4 text-4xl leading-[1.08] text-ink sm:text-[3.4rem]`}>Build the Future of Skills Education <span className="text-indigo">with Skill Mountain Academy.</span></h1>
              <p className="mt-6 max-w-2xl text-lg leading-relaxed text-ink/75">Join a team committed to developing exceptional skills, expanding access to professional education and preparing individuals for the opportunities shaping the future.</p>
              <div className="mt-8 flex flex-wrap gap-3">
                <a href="#vacancies" className={btnPrimary}>Explore Opportunities <Arrow /></a>
                <Link href="/career/?kind=instructor#vacancies" className={btnOutline}>Become an Instructor</Link>
              </div>
            </div>
            <div className="rounded-lg border border-ink/[0.07] bg-white p-6 shadow-sm shadow-ink/[0.03] sm:p-8">
              <p className="font-display text-sm font-semibold text-ink">How hiring works</p>
              <ol className="mt-4 space-y-4">{STEPS.map(([t, d], i) => (
                <li key={t} className="flex gap-3"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-orange/15 font-display text-sm font-semibold text-ink">{i + 1}</span>
                  <span><b className="block font-display text-[0.95rem] text-ink">{t}</b><span className="text-sm text-ink/70">{d}</span></span></li>
              ))}</ol>
            </div>
          </div>
        </section>

        <section aria-labelledby="why" className="mx-auto max-w-6xl px-5 py-16">
          <h2 id="why" className={`${SERIF} text-3xl text-ink sm:text-4xl`}>Why work with SMA?</h2>
          <span className="mt-3 block h-1 w-12 rounded-full bg-brand-orange" aria-hidden="true" />
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{VALUES.map(([t, d]) => (
            <div key={t} className="rounded-lg border border-ink/[0.07] bg-white p-5 shadow-sm shadow-ink/[0.03]">
              <span className="block h-1 w-8 rounded-full bg-indigo" aria-hidden="true" />
              <h3 className="mt-4 font-display font-semibold text-ink">{t}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink/70">{d}</p>
            </div>
          ))}</div>
        </section>

        <section aria-labelledby="philosophy" className="border-t border-ink/[0.06] bg-white">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-16 lg:grid-cols-[1fr_1.4fr]">
            <div>
              <h2 id="philosophy" className={`${SERIF} text-3xl text-ink sm:text-4xl`}>Our educational philosophy</h2>
              <span className="mt-3 block h-1 w-12 rounded-full bg-brand-orange" aria-hidden="true" />
              <p className="mt-5 leading-relaxed text-ink/75">Skills are learned by doing. Every SMA learner works with an assigned instructor on a plan built around them, on real tools and real projects. Intelligent technology supports that relationship; it does not replace it.</p>
              <p className="mt-3 leading-relaxed text-ink/75">The people we hire make that model work, in the classroom and behind it.</p>
            </div>
            <div>
              <h3 className="font-display text-lg font-semibold text-ink">What we expect of everyone who works here</h3>
              <ul className="mt-4 grid gap-4 sm:grid-cols-2">{EXPECT.map(([t, d]) => (
                <li key={t} className="rounded-md border border-ink/[0.07] bg-ink/[0.02] p-4"><b className="block font-display text-[0.95rem] text-ink">{t}</b><span className="mt-1 block text-sm leading-relaxed text-ink/70">{d}</span></li>
              ))}</ul>
            </div>
          </div>
        </section>

        <section aria-labelledby="assessment" className="mx-auto max-w-6xl px-5 py-16">
          <h2 id="assessment" className={`${SERIF} text-3xl text-ink sm:text-4xl`}>How we assess applications</h2>
          <span className="mt-3 block h-1 w-12 rounded-full bg-brand-orange" aria-hidden="true" />
          <p className="mt-4 max-w-3xl text-ink/75">Every vacancy has its own assessment, built from the skills that role needs and weighted for it. You will see the assessment&apos;s length and time limit (if it has one) before you start. If you need an adjustment, such as extra time, tell us in your application.</p>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{ASSESS.map(([t, d]) => (
            <div key={t} className="rounded-lg border border-ink/[0.07] bg-white p-5 shadow-sm shadow-ink/[0.03]"><h3 className="font-display font-semibold text-ink">{t}</h3><p className="mt-2 text-sm leading-relaxed text-ink/70">{d}</p></div>
          ))}</div>
          <p className="mt-5 max-w-3xl text-sm text-ink/65">An assessment score is one piece of evidence about how you approached these tasks. It is not a measure of your intelligence or your worth as a professional, and no one is rejected on a score alone.</p>
        </section>

        <section id="vacancies" aria-labelledby="open-roles" className="border-y border-ink/[0.06] bg-white">
          <div className="mx-auto max-w-6xl px-5 py-16">
            <h2 id="open-roles" className={`${SERIF} text-3xl text-ink sm:text-4xl`}>Open vacancies</h2>
            <p className="mt-2 max-w-2xl text-ink/70">Search and filter the roles open now. Each vacancy shows its deadline; closed roles are not listed.</p>
            <VacancyCatalogue />
          </div>
        </section>

        <section className="mx-auto grid max-w-6xl gap-6 px-5 py-16 md:grid-cols-2">
          <div className="rounded-lg border border-ink/[0.07] bg-white p-6 shadow-sm shadow-ink/[0.03] sm:p-8">
            <h2 className="font-display text-xl font-semibold text-ink">No suitable vacancy?</h2>
            <p className="mt-2 text-ink/70">Send a general expression of interest. We keep it on file and contact you if a suitable role opens. It is not an application to any specific vacancy.</p>
            <Link href="/career/apply/?general=1" className={`${btnOutline} mt-5`}>Express interest <Arrow /></Link>
          </div>
          <div className="rounded-lg border border-ink/[0.07] bg-white p-6 shadow-sm shadow-ink/[0.03] sm:p-8">
            <h2 className="font-display text-xl font-semibold text-ink">Already applied?</h2>
            <p className="mt-2 text-ink/70">Check your application status securely. We email you a one-time link; you see only your own applications.</p>
            <Link href="/career/apply/" className={`${btnOutline} mt-5`}>Check my application <Arrow /></Link>
          </div>
        </section>
      </main>
      <CareerFooter />
    </>
  );
}
