import type { Metadata } from "next";
import { RECRUITMENT_PRIVACY as SECTIONS } from "@/lib/legal";
import { CareerFooter, CareerHeader, RECRUITMENT_EMAIL } from "../career-chrome";

// The recruitment privacy notice applicants confirm before submitting (consent record "recruitment-privacy-2026-12").
// It describes what the recruitment system actually does. Like every careers page it is not indexed or in the sitemap.
export const metadata: Metadata = {
  title: "Recruitment privacy notice | Careers | Skill Mountain Academy",
  description: "How Skill Mountain Academy uses, protects and keeps the information you give when you apply for a job.",
  alternates: { canonical: "/career/privacy/" },
  robots: { index: false, follow: false },
};

export default function RecruitmentPrivacyPage() {
  return (
    <>
      <CareerHeader />
      <main id="main" className="min-h-[70vh] bg-paper px-5 py-14 sm:py-20">
        <article className="mx-auto max-w-3xl">
          <p className="font-display text-sm font-semibold text-indigo">Careers at Skill Mountain Academy</p>
          <h1 className="mt-3 font-(family-name:--font-serif) text-4xl font-medium leading-tight sm:text-5xl">Recruitment privacy notice</h1>
          <p className="mt-2 text-sm text-ink/70">Last updated: 5 December 2026</p>
          <p className="mt-4 text-ink/80">This notice explains how we use the information you give us when you apply for a job or send an expression of interest.</p>
          <div className="mt-6 space-y-6">
            {SECTIONS.map(([t, ps]) => (
              <section key={t} className="border-t border-ink/10 pt-5">
                <h2 className="font-display text-lg font-semibold">{t}</h2>
                {ps.map((p) => <p key={p.slice(0, 40)} className="mt-1.5 leading-relaxed text-ink/80">{p}</p>)}
              </section>
            ))}
            <section className="border-t border-ink/10 pt-5">
              <h2 className="font-display text-lg font-semibold">Contact</h2>
              <p className="mt-1.5 leading-relaxed text-ink/80">Recruitment team, Skill Mountain Academy: <a href={`mailto:${RECRUITMENT_EMAIL}`} className="font-semibold text-indigo underline">{RECRUITMENT_EMAIL}</a></p>
            </section>
          </div>
        </article>
      </main>
      <CareerFooter />
    </>
  );
}
