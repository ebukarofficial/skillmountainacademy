"use client";
// The applicant's side: email link sign-in (no account), the application in steps with save-and-resume, documents,
// consent, the role assessment with its timer, and status tracking. The server decides everything; this page only
// shows the applicant their own records, never scores, rankings or internal notes.
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Turnstile, turnstileAvailable } from "../../turnstile";
import { LABELS, dateOf } from "../careers-client";

type Fail = Error & { status?: number };
async function api<T = Record<string, unknown>>(path: string, o: { method?: string; body?: unknown; raw?: BodyInit; headers?: Record<string, string> } = {}): Promise<T> {
  const r = await fetch(path, { method: o.method ?? "GET", credentials: "same-origin", headers: { accept: "application/json", ...(o.body !== undefined ? { "content-type": "application/json" } : {}), ...(o.headers ?? {}) },
    body: o.raw ?? (o.body !== undefined ? JSON.stringify(o.body) : undefined) });
  const j = await r.json().catch(() => ({ message: "Something went wrong. Please try again." }));
  if (!r.ok || j.ok === false) { const e = new Error(j.message || "Something went wrong.") as Fail; e.status = r.status; throw e; }
  return j as T;
}
type App = { id: string; ref: string; kind: string; title: string | null; vacancySlug: string | null; status: string; statusLabel: string; submittedAt: string | null; needsAssessment: boolean; canWithdraw: boolean; infoRequested?: boolean };
type Profile = { email: string; fullName: string | null; phone: string | null; country: string | null; city: string | null; links: Record<string, string> };
type Vacancy = { slug: string; title: string; department: string | null; kind: string; employmentType: string; workArrangement: string; location: string | null; experienceLevel: string; summary: string;
  description: string | null; responsibilities: string[]; education: string[]; skillsRequired: string[]; skillsDesirable: string[]; interviewStages: string[]; compensation: string | null; closesAt: string | null;
  programmes: { programme_slug: string; name_snapshot: string }[]; assessment: { timeLimitMin: number | null; objectiveMinutes?: number | null; questions: number } | null };

const input = "mt-1.5 w-full rounded-lg border border-ink/25 bg-white px-3 py-2.5 text-[0.95rem] text-ink outline-none transition focus:border-indigo focus:ring-4 focus:ring-indigo/15";
const btn = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 font-display text-[0.95rem] font-semibold transition disabled:cursor-not-allowed disabled:opacity-50";
const primary = `${btn} bg-indigo text-white hover:bg-navy`;
const accent = `${btn} bg-brand-orange text-ink hover:brightness-95`;
const ghost = `${btn} border border-ink/20 bg-white text-ink hover:border-indigo hover:text-indigo`;
const Panel = ({ title, children, className = "" }: { title?: ReactNode; children: ReactNode; className?: string }) => (
  <section className={`rounded-lg border border-ink/[0.07] bg-white p-5 shadow-sm shadow-ink/[0.03] sm:p-7 ${className}`}>
    {title && <h2 className="mb-4 flex items-center gap-2.5 font-display text-lg font-semibold text-ink"><span className="h-5 w-1 rounded-full bg-brand-orange" aria-hidden="true" />{title}</h2>}{children}
  </section>
);
const Field = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => <label className="block text-sm font-semibold text-ink">{label}{hint && <span className="ml-1 font-normal text-ink/70">{hint}</span>}{children}</label>;
const Note = ({ text, kind = "error" }: { text: string; kind?: "error" | "ok" }) => text ? <p role={kind === "error" ? "alert" : "status"} className={`mt-3 text-sm font-medium ${kind === "error" ? "text-brand-red" : "text-indigo"}`}>{text}</p> : null;

function useRun() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; kind: "error" | "ok" }>({ text: "", kind: "ok" });
  const run = useCallback(async (fn: () => Promise<unknown>, ok = "") => {
    setBusy(true); setMsg({ text: "", kind: "ok" });
    try { await fn(); setMsg({ text: ok, kind: "ok" }); return true; } catch (e) { setMsg({ text: (e as Error).message, kind: "error" }); return false; } finally { setBusy(false); }
  }, []);
  return { busy, msg, run };
}

export function ApplyApp() {
  const [phase, setPhase] = useState<"loading" | "out" | "in">("loading");
  const [me, setMe] = useState<{ profile: Profile; applications: App[] } | null>(null);
  const [vacancy, setVacancy] = useState<Vacancy | null>(null);
  const [want, setWant] = useState<{ v: string | null; general: boolean }>({ v: null, general: false });
  const [open, setOpen] = useState<string | null>(null);
  const [linkError, setLinkError] = useState("");
  const load = useCallback(async () => {
    try { setMe(await api("/api/careers/me")); setPhase("in"); } catch { setPhase("out"); }
  }, []);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const v = q.get("v"), t = q.get("t");
    setTimeout(() => setWant({ v, general: q.get("general") === "1" }), 0);
    if (v) api<{ vacancy: Vacancy }>(`/api/careers/vacancies/${encodeURIComponent(v)}`).then((r) => setVacancy(r.vacancy)).catch(() => setVacancy(null));
    (async () => {
      if (t) {
        q.delete("t");
        window.history.replaceState(null, "", `${window.location.pathname}${q.toString() ? `?${q}` : ""}`);
        await api("/api/careers/verify", { method: "POST", body: { token: t } }).catch((e) => setLinkError((e as Error).message));
      }
      await load();
    })();
  }, [load]);
  const signOut = async () => { await api("/api/careers/logout", { method: "POST" }).catch(() => undefined); setMe(null); setOpen(null); setPhase("out"); };

  return (
    <div className="mx-auto max-w-4xl px-5 py-10 sm:py-14">
      <Link href="/career/" className="text-sm font-semibold text-indigo hover:underline">← All vacancies</Link>
      <h1 className="mt-3 font-(family-name:--font-serif) text-3xl font-medium tracking-tight text-ink sm:text-4xl">{want.general ? "General expression of interest" : vacancy ? vacancy.title : "Your applications"}</h1>
      <span className="mt-3 block h-1 w-12 rounded-full bg-brand-orange" aria-hidden="true" />
      {linkError && <Note text={linkError} />}
      <div className="mt-8 space-y-6">
        {vacancy && !open && <VacancyDetail v={vacancy} />}
        {phase === "loading" && <p role="status" className="text-ink/65">Loading…</p>}
        {phase === "out" && <EmailLink vacancy={want.v} />}
        {phase === "in" && me && (open
          ? <Editor id={open} onBack={() => { setOpen(null); load(); }} />
          : <Hub me={me} want={want} vacancy={vacancy} onOpen={setOpen} onSignOut={signOut} reload={load} />)}
      </div>
    </div>
  );
}

function VacancyDetail({ v }: { v: Vacancy }) {
  const list = (t: string, xs: string[]) => xs.length ? <div><h3 className="font-display font-semibold text-ink">{t}</h3><ul className="mt-2 list-disc space-y-1 pl-5 text-[0.95rem] text-ink/75">{xs.map((x) => <li key={x}>{x}</li>)}</ul></div> : null;
  return (
    <Panel>
      <ul className="flex flex-wrap gap-2 text-xs font-semibold text-ink/75">{[v.department ?? "Skill Mountain Academy", LABELS[v.kind], LABELS[v.employmentType], LABELS[v.workArrangement] + (v.location ? ` · ${v.location}` : ""), LABELS[v.experienceLevel]].map((t) => <li key={t} className="rounded-md bg-ink/[0.04] px-2 py-1">{t}</li>)}</ul>
      <p className="mt-4 text-[0.95rem] text-ink/80">{v.summary}</p>
      {v.description && <p className="mt-3 whitespace-pre-line text-[0.95rem] text-ink/75">{v.description}</p>}
      <div className="mt-5 grid gap-5 sm:grid-cols-2">{list("Responsibilities", v.responsibilities)}{list("Education and qualifications", v.education)}{list("Required skills", v.skillsRequired)}{list("Desirable skills", v.skillsDesirable)}{list("Selection stages", v.interviewStages)}
        {!!v.programmes.length && list("Programmes this role teaches", v.programmes.map((p) => p.name_snapshot))}</div>
      <dl className="mt-5 grid gap-3 border-t border-ink/[0.07] pt-4 text-sm sm:grid-cols-3">
        <div><dt className="text-ink/65">Apply by</dt><dd className="font-semibold">{dateOf(v.closesAt) ?? "Open until filled"}</dd></div>
        <div><dt className="text-ink/65">Assessment</dt><dd className="font-semibold">{v.assessment ? `${v.assessment.questions} questions${v.assessment.timeLimitMin ? `, up to ${v.assessment.timeLimitMin} minutes` : ""}${v.assessment.objectiveMinutes ? ` (objective test ${v.assessment.objectiveMinutes} minutes)` : ""}` : "None"}</dd></div>
        {v.compensation && <div><dt className="text-ink/65">Compensation</dt><dd className="font-semibold">{v.compensation}</dd></div>}
      </dl>
    </Panel>
  );
}

function EmailLink({ vacancy }: { vacancy: string | null }) {
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [sent, setSent] = useState(false);
  const { busy, msg, run } = useRun();
  if (sent) return <Panel title="Check your email"><p className="text-ink/75">If the address is valid, we have sent a secure link to <b>{email}</b>. It works once and expires in 30 minutes. Open it on this device to continue.</p></Panel>;
  return (
    <Panel title="Start or continue your application">
      <p className="text-[0.95rem] text-ink/75">Enter your email address. We will send you a one-time secure link. There is no password, and you will see only your own applications.</p>
      <form className="mt-4 space-y-4" onSubmit={(e) => { e.preventDefault(); run(async () => { await api("/api/careers/link", { method: "POST", body: { email, turnstileToken: token, vacancy } }); setSent(true); }); }}>
        <Field label="Email address"><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className={input} /></Field>
        {turnstileAvailable() && <Turnstile action="careers" onToken={setToken} />}
        <button type="submit" disabled={busy || !email} className={primary}>{busy ? "Sending…" : "Email me a secure link"}</button>
        <Note text={msg.text} kind={msg.kind} />
      </form>
    </Panel>
  );
}

function Hub({ me, want, vacancy, onOpen, onSignOut, reload }: { me: { profile: Profile; applications: App[] }; want: { v: string | null; general: boolean }; vacancy: Vacancy | null; onOpen: (id: string) => void; onSignOut: () => void; reload: () => void }) {
  const { busy, msg, run } = useRun();
  const existing = me.applications.find((a) => (want.v ? a.vacancySlug === want.v : want.general && a.kind === "general" && a.canWithdraw));
  const start = () => run(async () => { const r = await api<{ application: App }>("/api/careers/me/applications", { method: "POST", body: want.general ? { general: true } : { vacancy: want.v } }); onOpen(r.application.id); });
  return (
    <>
      {(want.v || want.general) && !existing && (vacancy || want.general) && <Panel className="border-brand-orange/30">
        <p className="text-[0.95rem] text-ink/75">{want.general ? "Tell us about yourself and the work you are interested in. This is not an application to a specific vacancy." : `Ready to apply for ${vacancy!.title}? Your progress is saved as you go.`}</p>
        <button onClick={start} disabled={busy} className={`${accent} mt-4`}>{want.general ? "Start my expression of interest" : "Start my application"}</button><Note text={msg.text} />
      </Panel>}
      {want.v && !vacancy && !existing && <Panel><p className="text-ink/75">This vacancy is not open for applications. <Link href="/career/" className="font-semibold text-indigo underline">See open vacancies</Link>.</p></Panel>}
      <Panel title="My applications">
        <p className="mb-4 text-sm text-ink/65">Signed in as <b className="text-ink">{me.profile.email}</b> · <button onClick={onSignOut} className="font-semibold text-indigo hover:underline">Sign out</button></p>
        {me.applications.length ? <ul className="divide-y divide-ink/[0.07]">{me.applications.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <span className="min-w-0"><b className="block font-display text-ink">{a.title ?? "Application"}</b><span className="text-sm text-ink/65">{a.ref}{a.submittedAt ? ` · submitted ${dateOf(a.submittedAt)}` : ""}</span></span>
            <span className="flex items-center gap-3"><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${a.needsAssessment ? "bg-brand-orange/20 text-ink" : a.status === "started" ? "bg-ink/[0.06] text-ink/80" : "bg-indigo/10 text-indigo"}`}>{a.statusLabel}</span>
              <button onClick={() => onOpen(a.id)} className={ghost}>{a.status === "started" ? "Continue" : a.needsAssessment ? "Take assessment" : "View"}</button></span>
          </li>))}</ul> : <p className="text-ink/70">You have no applications yet. <Link href="/career/#vacancies" className="font-semibold text-indigo underline">Browse vacancies</Link>.</p>}
        <button onClick={reload} className="mt-4 text-sm font-semibold text-indigo hover:underline">Refresh</button>
      </Panel>
    </>
  );
}

type AppFields = { experience: string | null; education: string | null; skills: string[]; motivation: string | null; yearsExperience: number | null; certifications: string | null;
  employmentHistory: string | null; capabilities: string | null; source: string | null; accommodation: string | null };
type Detail = { application: App & AppFields & { editable: boolean; infoRequest: string | null };
  vacancy: { slug: string; title: string; kind: string; open: boolean; programmes: { programme_slug: string; name_snapshot: string }[] } | null;
  programmes: Record<string, string | number | null>[]; documents: { id: string; kind: string; name: string; size: number }[]; reviews: { kind: string; reason: string; status: string; createdAt: string; resolution: string | null }[];
  storage: boolean; profile: Profile };
// The application in the order the brief sets: personal information, professional background, skills and experience,
// CV and portfolio, then review. Teaching roles add the programmes step. The role assessment follows submission.
const STEPS = ["Personal information", "Professional background", "Skills and experience", "Teaching", "CV and portfolio", "Review and submit"];
// Every save sends the whole application, so each step merges its own changes into what is already saved.
const fieldsOf = (a: AppFields) => ({ experience: a.experience ?? "", education: a.education ?? "", skills: a.skills, motivation: a.motivation ?? "", yearsExperience: a.yearsExperience ?? "",
  certifications: a.certifications ?? "", employmentHistory: a.employmentHistory ?? "", capabilities: a.capabilities ?? "", source: a.source ?? "", accommodation: a.accommodation ?? "" });

function Editor({ id, onBack }: { id: string; onBack: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [step, setStep] = useState(0);
  const load = useCallback(() => api<Detail>(`/api/careers/me/applications/${id}`).then(setD).catch(() => undefined), [id]);
  useEffect(() => { load(); }, [load]);
  if (!d) return <p role="status">Loading…</p>;
  const teaching = d.vacancy ? d.vacancy.kind === "instructor" : true;
  const steps = STEPS.filter((s) => s !== "Teaching" || teaching);
  if (!d.application.editable) return <><button onClick={onBack} className="text-sm font-semibold text-indigo hover:underline">← My applications</button><Journey d={d} /><StatusView d={d} reload={load} /><AssessmentPanel id={id} onDone={load} /></>;
  const cur = steps[step];
  const next = () => { setStep(Math.min(steps.length - 1, step + 1)); load(); window.scrollTo({ top: 0, behavior: "smooth" }); };
  return (
    <>
      <button onClick={onBack} className="text-sm font-semibold text-indigo hover:underline">← My applications</button>
      <nav aria-label="Application progress">
        <ol className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>{steps.map((s, i) => <li key={s}><button onClick={() => setStep(i)} aria-current={i === step ? "step" : undefined} className="w-full text-left">
          <span className={`block h-1.5 rounded-full ${i <= step ? "bg-brand-orange" : "bg-ink/10"}`} /><span className={`mt-1.5 hidden text-xs font-semibold sm:block ${i === step ? "text-ink" : "text-ink/70"}`}>{s}</span></button></li>)}</ol>
        <p className="mt-2 text-sm text-ink/65 sm:hidden">Step {step + 1} of {steps.length}: {cur}</p>
      </nav>
      {d.application.infoRequest !== null && d.application.status === "info_requested" && <Panel className="border-brand-orange/40" title="The recruitment team asked for more information">
        <p className="whitespace-pre-line text-[0.95rem] text-ink/80">{d.application.infoRequest}</p>
        <p className="mt-2 text-sm text-ink/65">Update the relevant steps below, then send the information from the last step.</p></Panel>}
      {cur === "Personal information" && <DetailsStep p={d.profile} onSaved={next} />}
      {cur === "Professional background" && <BackgroundStep id={id} a={d.application} onSaved={next} />}
      {cur === "Skills and experience" && <SkillsStep id={id} a={d.application} onSaved={next} />}
      {cur === "Teaching" && <TeachingStep id={id} d={d} onSaved={next} />}
      {cur === "CV and portfolio" && <DocumentsStep id={id} d={d} reload={load} onNext={next} />}
      {cur === "Review and submit" && (d.application.status === "info_requested" ? <ResubmitStep id={id} onDone={load} /> : <SubmitStep id={id} d={d} onDone={load} />)}
    </>
  );
}

function DetailsStep({ p, onSaved }: { p: Profile; onSaved: () => void }) {
  const [f, setF] = useState({ fullName: p.fullName ?? "", phone: p.phone ?? "", country: p.country ?? "", city: p.city ?? "", linkedin: p.links.linkedin ?? "", github: p.links.github ?? "", portfolio: p.links.portfolio ?? "", profile: p.links.profile ?? "" });
  const { busy, msg, run } = useRun();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Panel title="Personal information">
      <p className="mb-4 text-sm text-ink/65">We ask only for what recruitment needs. We do not ask for your photo, age, gender or other personal characteristics.</p>
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); run(async () => { await api("/api/careers/me/profile", { method: "PUT", body: { fullName: f.fullName, phone: f.phone, country: f.country, city: f.city, links: { linkedin: f.linkedin, github: f.github, portfolio: f.portfolio, profile: f.profile } } }); onSaved(); }); }}>
        <Field label="Full legal name"><input required value={f.fullName} onChange={set("fullName")} autoComplete="name" className={input} /></Field>
        <Field label="Phone number"><input required value={f.phone} onChange={set("phone")} autoComplete="tel" className={input} /></Field>
        <Field label="Current country"><input required value={f.country} onChange={set("country")} autoComplete="country-name" className={input} /></Field>
        <Field label="Current city"><input required value={f.city} onChange={set("city")} className={input} /></Field>
        <Field label="LinkedIn profile" hint="(optional)"><input type="url" placeholder="https://" value={f.linkedin} onChange={set("linkedin")} className={input} /></Field>
        <Field label="GitHub profile" hint="(optional; for technical roles)"><input type="url" placeholder="https://github.com/" value={f.github} onChange={set("github")} className={input} /></Field>
        <Field label="Portfolio" hint="(optional)"><input type="url" placeholder="https://" value={f.portfolio} onChange={set("portfolio")} className={input} /></Field>
        <Field label="Other professional profile" hint="(optional)"><input type="url" placeholder="https://" value={f.profile} onChange={set("profile")} className={input} /></Field>
        <div className="sm:col-span-2"><button type="submit" disabled={busy} className={primary}>Save and continue</button><Note text={msg.text} kind={msg.kind} /></div>
      </form>
    </Panel>
  );
}

function saveFields(id: string, a: AppFields, patch: Partial<ReturnType<typeof fieldsOf>>) {
  const f = { ...fieldsOf(a), ...patch };
  return api(`/api/careers/me/applications/${id}`, { method: "PATCH", body: { ...f, yearsExperience: f.yearsExperience === "" ? null : Number(f.yearsExperience) } });
}
function BackgroundStep({ id, a, onSaved }: { id: string; a: Detail["application"]; onSaved: () => void }) {
  const init = fieldsOf(a);
  const [f, setF] = useState({ experience: init.experience, employmentHistory: init.employmentHistory, education: init.education, certifications: init.certifications, yearsExperience: String(init.yearsExperience) });
  const { busy, msg, run } = useRun();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Panel title="Professional background">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run(async () => { await saveFields(id, a, f); onSaved(); }); }}>
        <Field label="Professional profile" hint="(a short summary of your relevant experience)"><textarea rows={4} maxLength={4000} value={f.experience} onChange={set("experience")} className={input} /></Field>
        <Field label="Employment history" hint="(roles, organisations and dates, most recent first)"><textarea rows={5} maxLength={4000} value={f.employmentHistory} onChange={set("employmentHistory")} className={input} /></Field>
        <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
          <Field label="Educational background"><textarea rows={3} maxLength={3000} value={f.education} onChange={set("education")} className={input} /></Field>
          <Field label="Years of relevant experience"><input inputMode="numeric" value={f.yearsExperience} onChange={set("yearsExperience")} className={input} /></Field>
        </div>
        <Field label="Relevant certifications" hint="(optional)"><textarea rows={2} maxLength={2000} value={f.certifications} onChange={set("certifications")} className={input} /></Field>
        <button type="submit" disabled={busy} className={primary}>Save and continue</button><Note text={msg.text} kind={msg.kind} />
      </form>
    </Panel>
  );
}
const SOURCES: [string, string][] = [["website", "SMA website"], ["linkedin", "LinkedIn"], ["referral", "Someone referred me"], ["social_media", "Social media"], ["job_board", "A job board"], ["event", "An event"], ["other", "Other"]];
function SkillsStep({ id, a, onSaved }: { id: string; a: Detail["application"]; onSaved: () => void }) {
  const init = fieldsOf(a);
  const [f, setF] = useState({ skills: init.skills.join(", "), capabilities: init.capabilities, motivation: init.motivation, accommodation: init.accommodation, source: init.source });
  const { busy, msg, run } = useRun();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Panel title="Skills and experience">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run(async () => { await saveFields(id, a, { ...f, skills: f.skills.split(",").map((x) => x.trim()).filter(Boolean) }); onSaved(); }); }}>
        <Field label="Technical skills" hint="(separate with commas)"><input value={f.skills} onChange={set("skills")} className={input} /></Field>
        <Field label="Professional competencies" hint="(for example leadership, communication, project delivery)"><textarea rows={2} maxLength={2000} value={f.capabilities} onChange={set("capabilities")} className={input} /></Field>
        <Field label="Motivation statement or cover letter"><textarea rows={5} maxLength={2000} value={f.motivation} onChange={set("motivation")} className={input} /></Field>
        <Field label="Adjustments you need for the assessment or interview" hint="(optional, for example extra time; read by people only)"><textarea rows={2} maxLength={1000} value={f.accommodation} onChange={set("accommodation")} className={input} /></Field>
        <Field label="How did you hear about this opportunity?" hint="(optional)"><select value={f.source} onChange={set("source")} className={input}><option value="">Prefer not to say</option>{SOURCES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <button type="submit" disabled={busy} className={primary}>Save and continue</button><Note text={msg.text} kind={msg.kind} />
      </form>
    </Panel>
  );
}

type Prog = { slug: string; teachingExperience: string; professionalExperience: string; years: string; qualifications: string; tools: string; availability: string; portfolioUrl: string; projects: string; industryExperience: string;
  methodology: string; outcomes: string; preferredArrangement: string };
function TeachingStep({ id, d, onSaved }: { id: string; d: Detail; onSaved: () => void }) {
  const [options, setOptions] = useState<{ slug: string; name: string }[]>(d.vacancy ? d.vacancy.programmes.map((p) => ({ slug: p.programme_slug, name: p.name_snapshot })) : []);
  useEffect(() => { if (!d.vacancy) api<{ programmes: { slug: string; name: string }[] }>("/api/careers/programmes").then((r) => setOptions(r.programmes)).catch(() => undefined); }, [d.vacancy]);
  const blank = (slug: string): Prog => ({ slug, teachingExperience: "", professionalExperience: "", years: "", qualifications: "", tools: "", availability: "", portfolioUrl: "", projects: "", industryExperience: "", methodology: "", outcomes: "", preferredArrangement: "" });
  const [sel, setSel] = useState<Prog[]>(d.programmes.map((p) => ({ slug: String(p.programme_slug), teachingExperience: String(p.teaching_experience ?? ""), professionalExperience: String(p.professional_experience ?? ""),
    years: p.years === null || p.years === undefined ? "" : String(p.years), qualifications: String(p.qualifications ?? ""), tools: String(p.tools ?? ""), availability: String(p.availability ?? ""), portfolioUrl: String(p.portfolio_url ?? ""),
    projects: String(p.projects ?? ""), industryExperience: String(p.industry_experience ?? ""), methodology: String(p.methodology ?? ""), outcomes: String(p.outcomes ?? ""), preferredArrangement: String(p.preferred_arrangement ?? "") })));
  const { busy, msg, run } = useRun();
  const toggle = (slug: string) => setSel(sel.some((s) => s.slug === slug) ? sel.filter((s) => s.slug !== slug) : [...sel, blank(slug)]);
  const upd = (slug: string, k: keyof Prog, v: string) => setSel(sel.map((s) => (s.slug === slug ? { ...s, [k]: v } : s)));
  const F: [keyof Prog, string, boolean][] = [["teachingExperience", "Relevant teaching experience", true], ["professionalExperience", "Professional experience", true], ["years", "Years of experience", false], ["qualifications", "Qualifications and certifications", true],
    ["tools", "Tools and technologies you can teach", false], ["projects", "Relevant projects", true], ["industryExperience", "Relevant industry experience", true], ["methodology", "Your teaching methodology", true], ["outcomes", "Previous student or professional outcomes you can evidence", true],
    ["availability", "Preferred teaching availability", false], ["preferredArrangement", "Preferred working arrangement (remote, hybrid, on site)", false], ["portfolioUrl", "Portfolio or work samples (https link)", false]];
  return (
    <Panel title="What you can teach">
      <p className="mb-4 text-sm text-ink/65">Choose every programme you are genuinely qualified to teach. Choosing a programme expresses your interest; the Academy reviews and approves teaching eligibility separately.</p>
      <div className="flex flex-wrap gap-2">{options.map((o) => <button key={o.slug} type="button" onClick={() => toggle(o.slug)} aria-pressed={sel.some((s) => s.slug === o.slug)}
        className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${sel.some((s) => s.slug === o.slug) ? "border-brand-orange bg-brand-orange/[0.12] text-ink" : "border-ink/15 text-ink/70 hover:border-brand-orange"}`}>{o.name}</button>)}</div>
      <div className="mt-5 space-y-5">{sel.map((s) => (
        <fieldset key={s.slug} className="rounded-md border border-ink/[0.08] bg-ink/[0.02] p-4">
          <legend className="px-1 font-display font-semibold text-ink">{options.find((o) => o.slug === s.slug)?.name ?? s.slug}</legend>
          <div className="grid gap-3 sm:grid-cols-2">{F.map(([k, l, long]) => <Field key={k} label={l}>{long ? <textarea rows={2} value={s[k]} onChange={(e) => upd(s.slug, k, e.target.value)} className={input} /> : <input value={s[k]} inputMode={k === "years" ? "numeric" : undefined} onChange={(e) => upd(s.slug, k, e.target.value)} className={input} />}</Field>)}</div>
        </fieldset>))}</div>
      <button disabled={busy} onClick={() => run(async () => { await api(`/api/careers/me/applications/${id}`, { method: "PATCH", body: { ...fieldsOf(d.application), yearsExperience: d.application.yearsExperience, programmes: sel } }); onSaved(); })} className={`${primary} mt-5`}>Save and continue</button>
      <Note text={msg.text} kind={msg.kind} />
    </Panel>
  );
}

const DOC_LABEL: Record<string, string> = { cv: "CV or résumé", certificate: "Certificate", portfolio: "Portfolio", reference: "Professional reference", work_sample: "Work sample or practical task" };
function DocumentsStep({ id, d, reload, onNext }: { id: string; d: Detail; reload: () => void; onNext: () => void }) {
  const [kind, setKind] = useState("cv");
  const file = useRef<HTMLInputElement>(null);
  const { busy, msg, run } = useRun();
  const [progress, setProgress] = useState<number | null>(null);
  // XMLHttpRequest rather than fetch, so the applicant sees upload progress for larger files.
  const send = (f: File) => new Promise<void>((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("PUT", `/api/careers/me/applications/${id}/documents?name=${encodeURIComponent(f.name)}&kind=${kind}`);
    x.setRequestHeader("content-type", f.type || "application/octet-stream");
    x.setRequestHeader("accept", "application/json");
    x.upload.onprogress = (e) => { if (e.lengthComputable) setProgress(Math.round((e.loaded / e.total) * 100)); };
    x.onload = () => { let j: { ok?: boolean; message?: string } = {}; try { j = JSON.parse(x.responseText); } catch { /* not JSON */ } if (x.status < 300 && j.ok !== false) resolve(); else reject(new Error(j.message || "The upload failed. Please try again.")); };
    x.onerror = () => reject(new Error("The upload failed. Check your connection and try again."));
    x.send(f);
  });
  const upload = (f: File) => run(async () => { setProgress(0); try { await send(f); } finally { setProgress(null); } reload(); if (file.current) file.current.value = ""; }, "Uploaded.");
  return (
    <Panel title="CV and portfolio">
      {d.storage ? <>
        <p className="text-sm text-ink/65">PDF, Word (DOC, DOCX) or images (PNG, JPG), up to 10 MB each, at most 8. A CV is required. Files are stored privately and seen only by the recruitment team.</p>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <Field label="Kind of document"><select value={kind} onChange={(e) => setKind(e.target.value)} className={input}>{Object.entries(DOC_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          <label className={`${ghost} cursor-pointer`}><input ref={file} type="file" accept=".pdf,.doc,.docx,.png,.jpg,.jpeg" className="sr-only" disabled={busy} onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />{busy ? "Uploading…" : "Choose a file"}</label>
        </div>
        {progress !== null && <div className="mt-3" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Upload progress"><div className="h-2 rounded-full bg-ink/[0.08]"><div className="h-2 rounded-full bg-brand-orange transition-all" style={{ width: `${progress}%` }} /></div><p className="mt-1 text-xs text-ink/65">{progress}%</p></div>}
      </> : <p className="text-sm text-ink/70">Document upload is not available yet. Add a link to your CV, LinkedIn or portfolio in your details instead.</p>}
      <Note text={msg.text} kind={msg.kind} />
      {!!d.documents.length && <ul className="mt-4 divide-y divide-ink/[0.07]">{d.documents.map((x) => (
        <li key={x.id} className="flex items-center justify-between gap-3 py-2.5 text-sm"><span><b className="text-ink">{x.name}</b> <span className="text-ink/65">· {DOC_LABEL[x.kind]} · {Math.max(1, Math.round(x.size / 1024))} KB</span></span>
          <button onClick={() => run(async () => { await api(`/api/careers/me/applications/${id}/documents/${x.id}`, { method: "DELETE" }); reload(); })} className="font-semibold text-brand-red hover:underline">Remove</button></li>))}</ul>}
      <button onClick={onNext} className={`${primary} mt-5`}>Continue</button>
    </Panel>
  );
}

const CONSENTS: [string, string][] = [["accuracy", "The information I have given is accurate and complete."], ["processing", "I consent to Skill Mountain Academy processing my information for recruitment."],
  ["privacy", "I have read the recruitment privacy notice."], ["ai", "I understand that an AI-assisted assessment is part of the recruitment process."],
  ["noGuarantee", "I understand that AI assessment supports human decisions and does not guarantee employment."]];
function SubmitStep({ id, d, onDone }: { id: string; d: Detail; onDone: () => void }) {
  const [c, setC] = useState<Record<string, boolean>>({});
  const [marketing, setMarketing] = useState(false);
  const { busy, msg, run } = useRun();
  const all = CONSENTS.every(([k]) => c[k]);
  return (
    <Panel title="Review and submit">
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div><dt className="text-ink/65">Applying for</dt><dd className="font-semibold">{d.vacancy?.title ?? "General expression of interest"}</dd></div>
        <div><dt className="text-ink/65">Name</dt><dd className="font-semibold">{d.profile.fullName ?? "Missing"}</dd></div>
        <div><dt className="text-ink/65">Programmes</dt><dd className="font-semibold">{d.programmes.map((p) => p.name_snapshot).join(", ") || "None"}</dd></div>
        <div><dt className="text-ink/65">Documents</dt><dd className="font-semibold">{d.documents.length ? d.documents.map((x) => x.name).join(", ") : "None"}</dd></div>
      </dl>
      <div className="mt-5 space-y-2.5 rounded-md border border-ink/[0.08] bg-ink/[0.02] p-4">
        {CONSENTS.map(([k, l]) => <label key={k} className="flex gap-3 text-[0.95rem] text-ink"><input type="checkbox" checked={!!c[k]} onChange={(e) => setC({ ...c, [k]: e.target.checked })} className="mt-1 h-4 w-4 accent-indigo" />{k === "privacy" ? <span>I have read the <Link href="/career/privacy/" target="_blank" className="font-semibold text-indigo underline">recruitment privacy notice</Link>, including how my data is used and kept.</span> : l}</label>)}
        <label className="flex gap-3 border-t border-ink/[0.07] pt-2.5 text-sm text-ink/75"><input type="checkbox" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} className="mt-1 h-4 w-4" />Optional: send me news about future vacancies. (Not required to apply.)</label>
      </div>
      <button disabled={!all || busy} onClick={() => run(async () => { await api(`/api/careers/me/applications/${id}/submit`, { method: "POST", body: { consent: c, marketing } }); onDone(); })} className={`${accent} mt-5`}>{busy ? "Submitting…" : "Submit application"}</button>
      <Note text={msg.text} kind={msg.kind} />
    </Panel>
  );
}

function ResubmitStep({ id, onDone }: { id: string; onDone: () => void }) {
  const [note, setNote] = useState("");
  const { busy, msg, run } = useRun();
  return (
    <Panel title="Send the information">
      <p className="text-[0.95rem] text-ink/75">When you have updated your application, send it back to the recruitment team. You can add a short note.</p>
      <textarea aria-label="Note to the recruitment team" rows={3} maxLength={1500} value={note} onChange={(e) => setNote(e.target.value)} className={input} />
      <button disabled={busy} onClick={() => run(async () => { await api(`/api/careers/me/applications/${id}/resubmit`, { method: "POST", body: { note } }); onDone(); })} className={`${accent} mt-4`}>{busy ? "Sending…" : "Send the information"}</button>
      <Note text={msg.text} kind={msg.kind} />
    </Panel>
  );
}
// Where the applicant is in the seven stages of applying (their own view; no scores).
const JOURNEY = ["Personal information", "Professional background", "Skills and experience", "CV and portfolio", "Role-specific assessment", "Application review", "Submission confirmation"];
function Journey({ d }: { d: Detail }) {
  const s = d.application.status;
  const assessed = !["submitted", "awaiting_assessment", "assessment_in_progress"].includes(s);
  const at = s === "awaiting_assessment" || s === "assessment_in_progress" ? 4 : assessed ? 6 : 5;
  return (
    <Panel>
      <p className="text-sm text-ink/65">Reference <b className="text-ink">{d.application.ref}</b>. Keep it for any question about your application.</p>
      <ol className="mt-4 grid gap-2 sm:grid-cols-7">{JOURNEY.map((j, i) => <li key={j} className="text-xs font-semibold"><span className={`block h-1.5 rounded-full ${i <= at ? "bg-brand-orange" : "bg-ink/10"}`} /><span className={`mt-1.5 block ${i === at ? "text-ink" : "text-ink/70"}`}>{j}</span></li>)}</ol>
    </Panel>
  );
}

function StatusView({ d, reload }: { d: Detail; reload: () => void }) {
  const a = d.application;
  const [reason, setReason] = useState("");
  const [kind, setKind] = useState<"review" | "appeal">("review");
  const { busy, msg, run } = useRun();
  const open = d.reviews.some((r) => r.status === "open");
  return (
    <Panel title={`Application ${a.ref}`}>
      <p className="text-[0.95rem] text-ink/75">{d.vacancy?.title ?? "General expression of interest"}</p>
      <p className="mt-4 flex items-center gap-3"><span className="text-sm text-ink/65">Status</span><span className="rounded-full bg-indigo/10 px-2.5 py-1 text-sm font-semibold text-indigo">{a.statusLabel}</span></p>
      <p className="mt-3 text-sm text-ink/65">Every application is reviewed by people. We will email you about each next step.</p>
      {a.status !== "started" && !open && (a.canWithdraw || a.status === "not_selected") && <details className="mt-5 rounded-md border border-ink/[0.08] p-4">
        <summary className="cursor-pointer font-semibold text-ink">Ask for a human review, or appeal a decision</summary>
        <div className="mt-3 flex flex-wrap gap-4 text-sm">{([["review", "A problem with my assessment (for example a technical fault)"], ["appeal", "I want to appeal an outcome"]] as const).map(([k, l]) =>
          <label key={k} className="flex items-center gap-2"><input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} className="accent-indigo" />{l}</label>)}</div>
        <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1500} placeholder="Describe the issue (for example a technical problem during the assessment)" className={input} />
        <button disabled={busy} onClick={() => run(async () => { await api(`/api/careers/me/applications/${a.id}/review-request`, { method: "POST", body: { reason, kind } }); setReason(""); reload(); }, "Your request has been sent. A person will review it.")} className={`${ghost} mt-3`}>Send request</button>
      </details>}
      {d.reviews.map((r, i) => <p key={i} className="mt-3 text-sm text-ink/70">{r.kind === "appeal" ? "Appeal" : "Review request"} ({r.status}){r.resolution ? `: ${r.resolution}` : ""}</p>)}
      {a.canWithdraw && <button disabled={busy} onClick={() => confirm("Withdraw this application? This cannot be undone.") && run(async () => { await api(`/api/careers/me/applications/${a.id}/withdraw`, { method: "POST", body: {} }); reload(); })} className="mt-5 text-sm font-semibold text-brand-red hover:underline">Withdraw application</button>}
      <Note text={msg.text} kind={msg.kind} />
    </Panel>
  );
}

type Asm = { state: "none" | "ready" | "unavailable" | "in_progress" | "submitted"; objectives?: string | null; timeLimitMin?: number | null; objectiveMinutes?: number | null; objectiveQuestions?: number;
  extraMinutes?: number; questions?: number; deadlineAt?: string | null;
  objective?: { state: "untimed" | "not_started" | "open" | "closed"; startedAt: string | null; deadlineAt: string | null };
  items?: { id: string; kind: string; section?: string; prompt: string; options: string[] | null; maxPoints: number; wordLimit?: number | null }[]; answers?: Record<string, string> };
const SECTIONS: [string, string, string][] = [
  ["written", "Part A: written questions", "Answer from your own experience of the real work. Keep within each word limit."],
  ["objective", "Part B: objective test", "Multiple-choice questions with one correct answer each, marked automatically."],
  ["essay", "Part C: essays", "Teaching and professional practice. Keep within each word limit."],
];
const wordsIn = (t: string) => t.split(/\s+/).filter(Boolean).length;
const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
function AssessmentPanel({ id, onDone }: { id: string; onDone: () => void }) {
  const [a, setA] = useState<Asm | null>(null);
  const [ans, setAns] = useState<Record<string, string>>({});
  const [left, setLeft] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [saved, setSaved] = useState("");
  const dirty = useRef(false);
  const { busy, msg, run } = useRun();
  const load = useCallback(() => api<Asm>(`/api/careers/me/applications/${id}/assessment`).then((r) => { setA(r); setAns(r.answers ?? {}); }), [id]);
  useEffect(() => { load().catch(() => undefined); }, [load]);
  const save = useCallback(async () => { if (!dirty.current) return; dirty.current = false; await api(`/api/careers/me/applications/${id}/assessment/answers`, { method: "PUT", body: { answers: ans } }).then(() => setSaved(`Saved ${new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`)).catch(() => setSaved("Not saved; check your connection")); }, [ans, id]);
  const submit = useCallback(() => run(async () => { dirty.current = true; await save(); await api(`/api/careers/me/applications/${id}/assessment/submit`, { method: "POST" }); await load(); onDone(); }), [id, load, onDone, run, save]);
  useEffect(() => { if (a?.state !== "in_progress") return; const t = setInterval(save, 15000); return () => clearInterval(t); }, [a?.state, save]);
  useEffect(() => {
    if (a?.state !== "in_progress" || !a.deadlineAt) return;
    const tick = () => { const s = Math.max(0, Math.round((Date.parse(a.deadlineAt!) - Date.now()) / 1000)); setLeft(s); if (s === 0) submit(); };
    tick(); const t = setInterval(tick, 1000); return () => clearInterval(t);
  }, [a?.state, a?.deadlineAt, submit]);
  // The objective test's own countdown; when it ends, the answers are saved and its questions lock (the server enforces it).
  useEffect(() => {
    if (a?.objective?.state !== "open") return;
    const t = setInterval(() => { setNow(Date.now()); if (a.objective?.deadlineAt && Date.now() >= Date.parse(a.objective.deadlineAt)) { clearInterval(t); save().then(load).catch(() => undefined); } }, 1000);
    return () => clearInterval(t);
  }, [a?.objective, save, load]);
  if (!a || a.state === "none") return null;
  if (a.state === "submitted") return <Panel title="Role assessment"><p className="text-ink/75">Your assessment has been submitted. Thank you. The recruitment team will review it.</p></Panel>;
  if (a.state === "unavailable") return <Panel title="Role assessment"><p className="text-ink/75">The assessment is not open at the moment. Please check again later.</p></Panel>;
  if (a.state === "ready") return (
    <Panel title="Role assessment" className="border-brand-orange/30">
      {a.objectives && <p className="text-[0.95rem] text-ink/75">{a.objectives}</p>}
      <ul className="mt-3 space-y-1 text-sm text-ink/75"><li>{a.questions} questions designed for this role.</li><li>{a.timeLimitMin ? `${a.timeLimitMin} minutes once you start; your answers are saved as you go and submitted when time runs out.` : "No time limit; your answers are saved as you go."}</li>
        {!!a.objectiveMinutes && <li>The objective test ({a.objectiveQuestions} multiple-choice questions) has its own {a.objectiveMinutes}-minute timer, which starts only when you open that part.</li>}
        {!!a.extraMinutes && <li>This includes {a.extraMinutes} extra minutes agreed with you as an adjustment.</li>}
        <li>Where a task asks for a practical piece of work, you can also upload it as a work sample or give a link in your answer.</li>
        <li>Answer in your own words. AI-assisted scoring supports the recruitment team; people review every result.</li></ul>
      <button disabled={busy} onClick={() => run(async () => { await api(`/api/careers/me/applications/${id}/assessment/start`, { method: "POST" }); await load(); })} className={`${accent} mt-5`}>Start the assessment</button>
      <Note text={msg.text} kind={msg.kind} />
    </Panel>
  );
  const mm = left === null ? null : clock(left);
  const obj = a.objective ?? { state: "untimed" as const, startedAt: null, deadlineAt: null };
  const objLeft = obj.deadlineAt ? Math.max(0, Math.round((Date.parse(obj.deadlineAt) - now) / 1000)) : null;
  const objOpen = obj.state === "untimed" || (obj.state === "open" && (objLeft ?? 1) > 0);
  const items = a.items ?? [];
  const sectionOf = (q: { kind: string; section?: string }) => q.section ?? (q.kind === "mcq" ? "objective" : "written");
  const numberOf = new Map(SECTIONS.flatMap(([k]) => items.filter((q) => sectionOf(q) === k)).map((q, i) => [q.id, i + 1]));
  const one = (q: NonNullable<Asm["items"]>[number]) => {
    const n = numberOf.get(q.id);
    const used = wordsIn(ans[q.id] ?? "");
    return (
      <li key={q.id} className="rounded-md border border-ink/[0.08] p-4">
        <p className="font-semibold text-ink">{n}. {q.prompt} <span className="text-sm font-normal text-ink/70">({q.maxPoints} points)</span></p>
        {q.options ? <div className="mt-3 space-y-2" role="radiogroup">{q.options.map((o) => <label key={o} className="flex gap-2.5 text-[0.95rem]"><input type="radio" name={q.id} disabled={!objOpen} checked={ans[q.id] === o} onChange={() => { dirty.current = true; setAns({ ...ans, [q.id]: o }); }} className="mt-1 accent-indigo" />{o}</label>)}</div>
          : <>
            <textarea rows={q.kind === "short" ? 2 : 6} maxLength={8000} value={ans[q.id] ?? ""} onChange={(e) => { dirty.current = true; setAns({ ...ans, [q.id]: e.target.value }); }} onBlur={save} className={input} aria-describedby={`${q.id}-words`} />
            {q.wordLimit ? <p id={`${q.id}-words`} className={`mt-1 text-xs ${used > q.wordLimit ? "font-semibold text-brand-red" : "text-ink/65"}`}>{used} of {q.wordLimit} words{used > q.wordLimit ? ": only the first " + q.wordLimit + " words are kept" : ""}</p> : null}
          </>}
      </li>
    );
  };
  return (
    <Panel title="Role assessment">
      <div className="sticky top-16 z-10 -mx-2 mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-ink/[0.07] bg-white/95 px-3 py-2 backdrop-blur">
        <span className="text-sm text-ink/65">{saved || "Answers save automatically"}</span>
        <span className="flex gap-4">
          {obj.state === "open" && objLeft !== null && <span className={`font-display text-sm font-semibold tabular-nums ${objLeft < 120 ? "text-brand-red" : "text-ink"}`} role="timer" aria-label={`Objective test time left ${clock(objLeft)}`}>Objective test {clock(objLeft)}</span>}
          {mm && <span className={`font-display font-semibold tabular-nums ${left! < 300 ? "text-brand-red" : "text-ink"}`} role="timer" aria-label={`Time left ${mm}`}>{mm}</span>}
        </span>
      </div>
      {SECTIONS.map(([key, title, hint]) => {
        const qs = items.filter((q) => sectionOf(q) === key);
        if (key === "objective" && obj.state === "not_started") return (
          <section key={key} className="mb-6 rounded-md border border-brand-orange/40 bg-brand-orange/[0.06] p-4" data-objective="not-started">
            <h3 className="font-display font-semibold text-ink">{title}</h3>
            <p className="mt-1 text-sm text-ink/75">{a.objectiveQuestions} multiple-choice questions. You have {a.objectiveMinutes} minutes once you open this part; the timer keeps running if you leave the page. Your other answers are kept.</p>
            <button disabled={busy} onClick={() => run(async () => { dirty.current = true; await save(); await api(`/api/careers/me/applications/${id}/assessment/objective/start`, { method: "POST" }); await load(); })} className={`${accent} mt-3`}>Start the objective test</button>
          </section>
        );
        if (!qs.length) return null;
        return (
          <section key={key} className="mb-6" data-section={key}>
            <h3 className="font-display font-semibold text-ink">{title}</h3>
            <p className="mb-3 text-sm text-ink/65">{key === "objective" && obj.state === "closed" ? "The time for this part has ended; your saved answers are kept." : hint}</p>
            <ol className="space-y-6">{qs.map(one)}</ol>
          </section>
        );
      })}
      <button disabled={busy} onClick={() => confirm("Submit your assessment? You cannot change your answers afterwards.") && submit()} className={`${accent} mt-6`}>{busy ? "Submitting…" : "Submit assessment"}</button>
      <Note text={msg.text} kind={msg.kind} />
    </Panel>
  );
}
