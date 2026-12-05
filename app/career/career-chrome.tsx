// The careers portal's own header and footer (careers go-live, 5 Dec 2026). Applicants see only the jobs and their
// application: no main-site navigation, no Apply button, no menu drawer, no admissions assistant and no links to the
// main website. The logo keeps the main header's size and position but is not a link (not focusable, no pointer).
// Colours, fonts and spacing are the existing tokens; nothing here changes the main site's header or footer.
import Image from "next/image";
import Link from "next/link";
import logo from "@/assets/sma-logo.png";

export const RECRUITMENT_EMAIL = "admission@skillmountainacademy.com";

export function CareerHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-ink/10 bg-paper/95 backdrop-blur" data-careers-header>
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-6 px-5 py-3.5">
        <span className="shrink-0 cursor-default select-none"><Image src={logo} alt="Skill Mountain Academy" priority unoptimized draggable={false} className="h-10 w-auto sm:h-11" /></span>
        <Link href="/career/apply/" className="rounded-full border border-ink/15 px-4 py-2 font-display text-[0.8125rem] font-semibold text-ink transition hover:border-brand-orange">Track my application</Link>
      </div>
    </header>
  );
}

export function CareerFooter() {
  return (
    <footer className="border-t border-ink/10 bg-paper" data-careers-footer>
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-5 py-8 text-sm text-ink/70 sm:flex-row sm:items-center sm:justify-between">
        <p>© 2026 Skill Mountain Academy</p>
        <nav aria-label="Careers" className="flex flex-wrap gap-x-6 gap-y-2">
          <Link href="/career/privacy/" className="hover:text-ink hover:underline">Recruitment privacy notice</Link>
          <a href={`mailto:${RECRUITMENT_EMAIL}`} className="hover:text-ink hover:underline">{RECRUITMENT_EMAIL}</a>
        </nav>
      </div>
    </footer>
  );
}
