"use client";
// The public vacancy catalogue: only published vacancies inside their dates (the server decides), with search and filters.
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

export type Card = { slug: string; title: string; department: string | null; kind: string; category: string; employmentType: string; workArrangement: string; location: string | null; experienceLevel: string;
  summary: string; opensAt: string | null; closesAt: string | null; positions: number; availability: "open" | "closing_soon" | "closed" };
export const LABELS: Record<string, string> = { full_time: "Full-time", part_time: "Part-time", contract: "Contract", internship: "Internship", volunteer: "Volunteer",
  remote: "Remote", hybrid: "Hybrid", on_site: "On site", entry: "Entry level", mid: "Mid level", senior: "Senior", lead: "Lead", instructor: "Teaching", staff: "Staff",
  academic: "Academic and instructional", institutional: "Institutional and administrative", technology: "Technology and engineering", general: "General" };
export const dateOf = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Lagos" }) : null);
const sel = "w-full rounded-lg border border-ink/20 bg-white px-3 py-2.5 text-[0.95rem] text-ink";

export function VacancyCatalogue() {
  const [all, setAll] = useState<Card[] | null>(null);
  const [departments, setDepartments] = useState<{ slug: string; name: string }[]>([]);
  const [error, setError] = useState("");
  const [f, setF] = useState({ q: "", department: "", type: "", arrangement: "", level: "", kind: "", category: "" });
  useEffect(() => {
    const kind = new URLSearchParams(window.location.search).get("kind");
    if (kind === "instructor" || kind === "staff") setTimeout(() => setF((x) => ({ ...x, kind })), 0);
    fetch("/api/careers/vacancies", { headers: { accept: "application/json" } }).then((r) => r.json()).then((j) => { setAll(j.vacancies ?? []); setDepartments(j.departments ?? []); })
      .catch(() => setError("Vacancies could not be loaded. Please try again shortly."));
  }, []);
  const list = useMemo(() => (all ?? []).filter((v) => (!f.q || v.title.toLowerCase().includes(f.q.toLowerCase())) && (!f.department || v.department === departments.find((d) => d.slug === f.department)?.name)
    && (!f.type || v.employmentType === f.type) && (!f.arrangement || v.workArrangement === f.arrangement) && (!f.level || v.experienceLevel === f.level) && (!f.kind || v.kind === f.kind) && (!f.category || v.category === f.category)), [all, f, departments]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <div className="mt-8">
      <div className="grid gap-3 rounded-md border border-ink/[0.07] bg-ink/[0.03] p-4 sm:grid-cols-2 lg:grid-cols-7">
        <label className="lg:col-span-2"><span className="sr-only">Search by job title</span><input value={f.q} onChange={set("q")} placeholder="Search by job title" className={sel} /></label>
        <label><span className="sr-only">Job category</span><select value={f.category} onChange={set("category")} className={sel}><option value="">All categories</option>{["academic", "institutional", "technology", "general"].map((x) => <option key={x} value={x}>{LABELS[x]}</option>)}</select></label>
        <label><span className="sr-only">Department</span><select value={f.department} onChange={set("department")} className={sel}><option value="">All departments</option>{departments.map((d) => <option key={d.slug} value={d.slug}>{d.name}</option>)}</select></label>
        <label><span className="sr-only">Employment type</span><select value={f.type} onChange={set("type")} className={sel}><option value="">All types</option>{["full_time", "part_time", "contract", "internship", "volunteer"].map((x) => <option key={x} value={x}>{LABELS[x]}</option>)}</select></label>
        <label><span className="sr-only">Work arrangement</span><select value={f.arrangement} onChange={set("arrangement")} className={sel}><option value="">Any arrangement</option>{["remote", "hybrid", "on_site"].map((x) => <option key={x} value={x}>{LABELS[x]}</option>)}</select></label>
        <label><span className="sr-only">Experience level</span><select value={f.level} onChange={set("level")} className={sel}><option value="">Any experience</option>{["entry", "mid", "senior", "lead"].map((x) => <option key={x} value={x}>{LABELS[x]}</option>)}</select></label>
      </div>
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Role type">
        {[["", "All roles"], ["instructor", "Teaching roles"], ["staff", "Staff roles"]].map(([k, l]) => <button key={k} onClick={() => setF({ ...f, kind: k })} aria-pressed={f.kind === k}
          className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${f.kind === k ? "border-brand-orange bg-brand-orange/[0.12] text-ink" : "border-ink/15 text-ink/70 hover:border-brand-orange"}`}>{l}</button>)}
      </div>
      {error && <p role="alert" className="mt-6 text-brand-red">{error}</p>}
      {all && <p className="mt-5 text-sm text-ink/65" role="status">{list.length} of {all.length} open {all.length === 1 ? "vacancy" : "vacancies"}</p>}
      <ul className="mt-4 grid gap-4 md:grid-cols-2">
        {list.map((v) => (
          <li key={v.slug} className="flex flex-col rounded-lg border border-ink/[0.07] bg-white p-5 shadow-sm shadow-ink/[0.03] transition hover:border-brand-orange/50 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div><h3 className="font-display text-lg font-semibold text-ink">{v.title}</h3><p className="text-sm text-ink/65">{v.department ?? "Skill Mountain Academy"}</p></div>
              <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${v.availability === "closing_soon" ? "bg-brand-orange/20 text-ink" : "bg-indigo/10 text-indigo"}`}>{v.availability === "closing_soon" ? "Closing soon" : "Open"}</span>
            </div>
            <p className="mt-3 flex-1 text-[0.95rem] text-ink/75">{v.summary}</p>
            <ul className="mt-4 flex flex-wrap gap-2 text-xs font-semibold text-ink/75">{[LABELS[v.kind], LABELS[v.employmentType], LABELS[v.workArrangement] + (v.location ? ` · ${v.location}` : ""), LABELS[v.experienceLevel]].map((t) => <li key={t} className="rounded-md bg-ink/[0.04] px-2 py-1">{t}</li>)}</ul>
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-ink/[0.06] pt-4">
              <span className="text-sm text-ink/65">{v.closesAt ? <>Apply by <b className="text-ink">{dateOf(v.closesAt)}</b></> : "Open until filled"}</span>
              <Link href={`/career/apply/?v=${v.slug}`} className="inline-flex items-center gap-2 rounded-full bg-indigo px-4 py-2 font-display text-sm font-semibold text-white hover:bg-navy">Apply Now</Link>
            </div>
          </li>
        ))}
      </ul>
      {all && !list.length && <p className="mt-6 rounded-lg border border-dashed border-ink/20 bg-white p-6 text-ink/70">{all.length ? "No vacancy matches these filters." : "There are no open vacancies at the moment. You can still send a general expression of interest below."}</p>}
    </div>
  );
}
