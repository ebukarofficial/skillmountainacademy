import type { Metadata } from "next";
import Link from "next/link";
import { Arrow, SERIF, btnOutline, btnPrimary } from "../brand";
import { SiteFooter, SiteHeader } from "../site-parts";
import { VacancyCatalogue } from "./careers-client";

export const metadata: Metadata = {
  title: "Careers | Skill Mountain Academy",
  description: "Build your career with Skill Mountain Academy: instructor, academic, technical and operational roles. Browse open vacancies, apply online and track your application.",
  alternates: { canonical: "/careers/" },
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

export default function CareersPage() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="overflow-x-clip bg-paper">
        <section className="border-b border-ink/[0.06]">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-16 sm:py-24 lg:grid-cols-[1.4fr_1fr] lg:items-center">
            <div>
              <p className="flex items-center gap-2 font-display text-sm font-semibold text-indigo"><span className="h-2 w-2 rounded-full bg-brand-orange" aria-hidden="true" />Careers at Skill Mountain Academy</p>
              <h1 className={`${SERIF} mt-4 text-4xl leading-[1.08] text-ink sm:text-[3.4rem]`}>Build the Future of Learning. <span className="text-indigo">Build Your Career With Skill Mountain Academy.</span></h1>
              <p className="mt-6 max-w-2xl text-lg leading-relaxed text-ink/75">Skill Mountain Academy is building an institution dedicated to helping individuals master the digital and professional skills shaping the future. We welcome exceptional educators, professionals, innovators and operational leaders who want to contribute to meaningful education and institutional excellence.</p>
              <div className="mt-8 flex flex-wrap gap-3">
                <a href="#vacancies" className={btnPrimary}>Explore Opportunities <Arrow /></a>
                <Link href="/careers/?kind=instructor#vacancies" className={btnOutline}>Become an Instructor</Link>
              </div>
            </div>
            <div className="rounded-2xl border border-ink/[0.07] bg-white p-6 shadow-sm shadow-ink/[0.03] sm:p-8">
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
            <div key={t} className="rounded-2xl border border-ink/[0.07] bg-white p-5 shadow-sm shadow-ink/[0.03]">
              <span className="block h-1 w-8 rounded-full bg-indigo" aria-hidden="true" />
              <h3 className="mt-4 font-display font-semibold text-ink">{t}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink/70">{d}</p>
            </div>
          ))}</div>
        </section>

        <section id="vacancies" aria-labelledby="open-roles" className="border-y border-ink/[0.06] bg-white">
          <div className="mx-auto max-w-6xl px-5 py-16">
            <h2 id="open-roles" className={`${SERIF} text-3xl text-ink sm:text-4xl`}>Open vacancies</h2>
            <p className="mt-2 max-w-2xl text-ink/70">Search and filter the roles open now. Each vacancy shows its deadline; closed roles are not listed.</p>
            <VacancyCatalogue />
          </div>
        </section>

        <section className="mx-auto grid max-w-6xl gap-6 px-5 py-16 md:grid-cols-2">
          <div className="rounded-2xl border border-ink/[0.07] bg-white p-6 shadow-sm shadow-ink/[0.03] sm:p-8">
            <h2 className="font-display text-xl font-semibold text-ink">No suitable vacancy?</h2>
            <p className="mt-2 text-ink/70">Send a general expression of interest. We keep it on file and contact you if a suitable role opens. It is not an application to any specific vacancy.</p>
            <Link href="/careers/apply/?general=1" className={`${btnOutline} mt-5`}>Express interest <Arrow /></Link>
          </div>
          <div className="rounded-2xl border border-ink/[0.07] bg-white p-6 shadow-sm shadow-ink/[0.03] sm:p-8">
            <h2 className="font-display text-xl font-semibold text-ink">Already applied?</h2>
            <p className="mt-2 text-ink/70">Check your application status securely. We email you a one-time link; you see only your own applications.</p>
            <Link href="/careers/apply/" className={`${btnOutline} mt-5`}>Check my application <Arrow /></Link>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
