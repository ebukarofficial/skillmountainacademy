"use client";
// Careers and recruitment workspace (staff side). DISPLAY ONLY: the server checks recruitment authority on every request
// (src/server/lms/routes/recruitment.ts). Access is the Owner's, or an Owner grant (manager or reviewer) plus membership
// of a vacancy's team; interview panel members see only their own interviews. AI scores are decision support: people
// review, override with a reason, and decide. Offers go to the Owner for approval and use the existing staff invitation.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { api, Badge, Btn, Card, Empty, Field, inputCls, Msg, Stat, useAction, useLoad, when } from "./ui";
import { TEMPLATES, type TItem } from "./recruitment-templates";

export type RecAccess = { owner: boolean; role: "manager" | "reviewer" | null; vacancies: string[] | null; interviews: number };
export function useRecruitmentAccess(enabled = true) {
  const { data } = useLoad<RecAccess & { ok: boolean }>(enabled ? "/api/app/recruitment/me" : null);
  return data;
}
export const recruitmentVisible = (a: RecAccess | null | undefined) => !!a && (a.owner || !!a.role || a.interviews > 0);

const STAGE: Record<string, string> = {
  submitted: "Submitted", awaiting_assessment: "Awaiting assessment", assessment_in_progress: "Assessment in progress", assessment_completed: "Assessment completed",
  awaiting_review: "Awaiting review", shortlisted: "Shortlisted", interview_invited: "Interview invited", interview_scheduled: "Interview scheduled", interview_completed: "Interview completed",
  practical_evaluation: "Practical evaluation", reference_check: "Reference check", final_review: "Final review", offer_issued: "Offer issued", offer_accepted: "Offer accepted",
  hired: "Hired", not_selected: "Not selected", withdrawn: "Withdrawn", closed: "Closed",
};
const REVIEWER_TARGETS = ["awaiting_review", "shortlisted", "interview_invited", "interview_scheduled", "interview_completed", "practical_evaluation", "reference_check"];
const MANAGER_TARGETS = [...REVIEWER_TARGETS, "final_review", "offer_accepted", "hired", "not_selected", "closed"];
const FLAG: Record<string, string> = { unanswered: "Unanswered", unreadable: "Unreadable reply", out_of_range: "Score out of range", evidence_not_found: "Evidence not in answer", no_evidence: "No evidence",
  low_confidence: "Low confidence", possible_injection: "Possible instruction injection", ai_unavailable: "AI unavailable", incomplete_score: "Incomplete score" };
const OPT: Record<string, [string, string][]> = {
  kind: [["instructor", "Instructor (teaching)"], ["staff", "Staff"]],
  employmentType: [["full_time", "Full-time"], ["part_time", "Part-time"], ["contract", "Contract"], ["internship", "Internship"], ["volunteer", "Volunteer"]],
  workArrangement: [["remote", "Remote"], ["hybrid", "Hybrid"], ["on_site", "On-site"]],
  experienceLevel: [["entry", "Entry level"], ["mid", "Mid level"], ["senior", "Senior"], ["lead", "Lead"]],
};
const pct = (n: number | null | undefined) => (n === null || n === undefined ? "–" : `${Math.round(n * 10) / 10}`);
const day = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "–");
const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);
const toLocal = (iso: string | null | undefined) => (iso ? new Date(Date.parse(iso) + 3600_000).toISOString().slice(0, 16) : "");
const fromLocal = (v: string) => (v ? new Date(`${v}:00+01:00`).toISOString() : null);

function Seg<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: [T, string][] }) {
  return <div role="tablist" className="mb-5 inline-flex flex-wrap rounded-lg border border-ink/15 p-0.5">{items.map(([v, l]) => <button key={v} role="tab" aria-selected={value === v} onClick={() => onChange(v)} className={`rounded-md px-4 py-2 text-sm font-semibold ${value === v ? "bg-indigo text-white" : "text-ink/75 hover:text-ink"}`}>{l}</button>)}</div>;
}
const Sel = ({ label, value, onChange, options, blank }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][]; blank?: string }) => (
  <Field label={label}><select value={value} onChange={(e) => onChange(e.target.value)} className={inputCls}>{blank !== undefined && <option value="">{blank}</option>}{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
);
const Table = ({ head, children, min = "40rem" }: { head: string[]; children: ReactNode; min?: string }) => (
  <div className="relative -mx-2 overflow-x-auto"><table className="w-full text-left text-[0.95rem]" style={{ minWidth: min }}>
    <thead><tr className="border-b border-ink/10 text-sm text-ink/70">{head.map((h) => <th key={h} className="px-2 py-2 font-semibold">{h}</th>)}</tr></thead><tbody>{children}</tbody></table></div>
);
const Td = ({ children, className = "" }: { children: ReactNode; className?: string }) => <td className={`px-2 py-2.5 ${className}`}>{children}</td>;
const Note = ({ children }: { children: ReactNode }) => <p className="rounded-lg border border-brand-orange/30 bg-brand-orange/[0.08] px-3 py-2 text-sm text-ink/80">{children}</p>;

type Opts = { departments: { slug: string; name: string }[]; programmes: { slug: string; name: string; status: string }[]; staff: { id: string; name: string; role: string; recruitment: string | null }[]; adminGroups: string[] };

// ================= the workspace =================
export function CareersWorkspace({ access }: { access: RecAccess }) {
  const staff = access.owner || !!access.role;
  type S = "overview" | "vacancies" | "applications" | "interviews" | "owner";
  const items: [S, string][] = [...(staff ? [["overview", "Overview"], ["vacancies", "Vacancies"], ["applications", "Applications"]] as [S, string][] : []), ["interviews", "My interviews"], ...(access.owner ? [["owner", "Access and settings"]] as [S, string][] : [])];
  const [seg, setSeg] = useState<S>(staff ? "overview" : "interviews");
  const [openApp, setOpenApp] = useState<string | null>(null);
  const go = (id: string) => { setOpenApp(id); setSeg("applications"); };
  return (
    <>
      <p className="mb-4 text-sm text-ink/70">{access.owner ? "You hold recruitment authority as the Owner." : access.role ? `Your recruitment role: ${access.role === "manager" ? "Recruitment manager" : "Recruitment reviewer"} (granted by the Owner). You see the vacancies whose team you are on.` : "You see the interviews you sit on as a panel member."}</p>
      <Seg value={seg} onChange={(s) => { setSeg(s); setOpenApp(null); }} items={items} />
      {seg === "overview" && <Overview access={access} onOpen={go} />}
      {seg === "vacancies" && <Vacancies access={access} onOpen={go} />}
      {seg === "applications" && (openApp ? <AppDetail id={openApp} access={access} onBack={() => setOpenApp(null)} /> : <Applications onOpen={setOpenApp} />)}
      {seg === "interviews" && <MyInterviews />}
      {seg === "owner" && access.owner && <OwnerSettings />}
    </>
  );
}

// ================= overview and reports =================
type Report = { totals: Record<string, number | null> | null; byStatus: { status: string; n: number }[]; byVacancy: { id: string | null; title: string; n: number; avg: number | null; hires: number }[];
  byDepartment: { department: string | null; n: number }[]; byCountry: { country: string | null; n: number }[]; activeVacancies: number | null; rates: Record<string, number | null>; bottlenecks: { status: string; n: number }[] };
function Overview({ access, onOpen }: { access: RecAccess; onOpen: (id: string) => void }) {
  const [f, setF] = useState({ vacancy: "", department: "", from: "", to: "", status: "", assessment: "", country: "" });
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const { data } = useLoad<Report>(`/api/app/recruitment/reports${qs ? `?${qs}` : ""}`);
  const vac = useLoad<{ vacancies: { id: string; title: string }[] }>("/api/app/recruitment/vacancies").data;
  const opts = useLoad<Opts>("/api/app/recruitment/options").data;
  const t = data?.totals ?? {};
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  return (
    <div className="space-y-6">
      {access.owner && <Decisions onOpen={onOpen} />}
      <Card title="Filters" action={access.owner || access.role === "manager" ? <a href={`/api/app/recruitment/reports/export${qs ? `?${qs}` : ""}`} className="text-sm font-semibold text-indigo hover:underline">Export applications (CSV)</a> : undefined}>
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
          <Sel label="Vacancy" value={f.vacancy} onChange={set("vacancy")} blank="All vacancies" options={(vac?.vacancies ?? []).map((v) => [v.id, v.title])} />
          <Sel label="Department" value={f.department} onChange={set("department")} blank="All departments" options={(opts?.departments ?? []).map((d) => [d.slug, d.name])} />
          <Sel label="Stage" value={f.status} onChange={set("status")} blank="All stages" options={Object.entries(STAGE)} />
          <Sel label="Assessment" value={f.assessment} onChange={set("assessment")} blank="Any" options={[["completed", "Completed"], ["in_progress", "In progress"], ["not_started", "Not started"]]} />
          <Field label="Country"><input value={f.country} onChange={(e) => set("country")(e.target.value)} className={inputCls} /></Field>
          <Field label="Submitted from"><input type="date" value={f.from} onChange={(e) => set("from")(e.target.value)} className={inputCls} /></Field>
          <Field label="Submitted before"><input type="date" value={f.to} onChange={(e) => set("to")(e.target.value)} className={inputCls} /></Field>
        </div>
      </Card>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {data?.activeVacancies !== null && data?.activeVacancies !== undefined && <Stat label="Published vacancies" value={data.activeVacancies} />}
        <Stat label="Applications" value={t.applications ?? 0} />
        <Stat label="Assessments completed" value={t.assessments_completed ?? 0} note={data?.rates.assessmentCompletion != null ? `${data.rates.assessmentCompletion}% of those with an assessment` : undefined} />
        <Stat label="Average score" value={pct(t.average_score)} note="Latest score, AI or human" />
        <Stat label="Shortlisted" value={t.shortlisted ?? 0} note={data?.rates.shortlist != null ? `${data.rates.shortlist}% of applications` : undefined} />
        <Stat label="Interviews scheduled" value={t.interviews_scheduled ?? 0} />
        <Stat label="Offers" value={t.offers ?? 0} note={data?.rates.offer != null ? `${data.rates.offer}%` : undefined} />
        <Stat label="Hires" value={t.hires ?? 0} note={data?.rates.hire != null ? `${data.rates.hire}%` : undefined} />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Pipeline by stage">{data?.byStatus.length ? <ul className="space-y-2">{data.byStatus.map((s) => { const max = Math.max(...data.byStatus.map((x) => x.n)); return (
          <li key={s.status} className="text-sm"><div className="flex justify-between"><span>{STAGE[s.status] ?? s.status}</span><b>{s.n}</b></div><div className="mt-1 h-2 rounded-full bg-ink/[0.07]"><div className="h-2 rounded-full bg-brand-orange" style={{ width: `${(s.n / max) * 100}%` }} /></div></li>); })}</ul> : <Empty>No applications match.</Empty>}
          {!!data?.bottlenecks.length && <div className="mt-5"><h3 className="font-display font-semibold text-ink">Not moved for 7 days</h3><ul className="mt-2 text-sm text-ink/75">{data.bottlenecks.map((b) => <li key={b.status}>{STAGE[b.status] ?? b.status}: <b>{b.n}</b></li>)}</ul></div>}
        </Card>
        <Card title="By vacancy">{data?.byVacancy.length ? <Table head={["Vacancy", "Applications", "Average score", "Hires"]} min="28rem">{data.byVacancy.map((v) => <tr key={v.id ?? "general"} className="border-b border-ink/[0.06] last:border-0"><Td className="font-semibold">{v.title}</Td><Td>{v.n}</Td><Td>{pct(v.avg)}</Td><Td>{v.hires}</Td></tr>)}</Table> : <Empty>Nothing yet.</Empty>}
          {!!data?.byCountry.length && <p className="mt-4 text-sm text-ink/70">By country: {data.byCountry.map((c) => `${c.country ?? "Not given"} ${c.n}`).join(" · ")}</p>}
        </Card>
      </div>
    </div>
  );
}

function Decisions({ onOpen }: { onOpen: (id: string) => void }) {
  const { data, reload } = useLoad<{ decisions: { id: string; application_id: string; ref: string; full_name: string | null; title: string | null; job_title: string; employment_arrangement: string; start_date: string; account_role: string; admin_role: string | null; reason: string; recommended_at: string }[] }>("/api/app/recruitment/decisions");
  const [comment, setComment] = useState<Record<string, string>>({});
  const { busy, msg, run } = useAction();
  if (!data?.decisions.length) return null;
  return (
    <Card title="Hiring decisions awaiting your approval">
      <p className="mb-3 text-sm text-ink/70">Approving sends this person the existing staff invitation. Their account exists only once they accept it; an instructor&apos;s verification and programme eligibility are then decided separately. Needs your authenticator sign-in.</p>
      <ul className="divide-y divide-ink/[0.07]">{data.decisions.map((d) => (
        <li key={d.id} className="py-3">
          <p className="font-semibold text-ink">{d.full_name ?? d.ref} · {d.job_title} <span className="font-normal text-ink/65">({d.account_role === "admin" ? `Administrator, ${d.admin_role}` : "Instructor"}, {d.employment_arrangement}, starts {d.start_date})</span></p>
          <p className="mt-1 text-sm text-ink/70">{d.title ?? "General application"} · {d.ref} · recommended {day(d.recommended_at)}: {d.reason}</p>
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <input aria-label="Comment" placeholder="Comment (optional)" value={comment[d.id] ?? ""} onChange={(e) => setComment({ ...comment, [d.id]: e.target.value })} className={`${inputCls} mt-0 w-72`} />
            <Btn small kind="accent" disabled={busy} onClick={() => run(() => api(`/api/app/recruitment/decisions/${d.id}/decide`, { method: "POST", body: { approve: true, comment: comment[d.id] } }), "Approved. The invitation has been sent.", reload)}>Approve and invite</Btn>
            <Btn small kind="ghost" disabled={busy} onClick={() => run(() => api(`/api/app/recruitment/decisions/${d.id}/decide`, { method: "POST", body: { approve: false, comment: comment[d.id] } }), "Rejected.", reload)}>Reject</Btn>
            <button onClick={() => onOpen(d.application_id)} className="text-sm font-semibold text-indigo hover:underline">Open application</button>
          </div>
        </li>))}</ul>
      <Msg text={msg.text} kind={msg.kind} />
    </Card>
  );
}

// ================= vacancies =================
type VRow = { id: string; slug: string; title: string; kind: string; status: string; department_slug: string | null; department_name?: string | null; employment_type: string; work_arrangement: string; location: string | null;
  experience_level: string; summary: string; description: string | null; responsibilities: string[]; education: string[]; skillsRequired: string[]; skillsDesirable: string[]; interviewStages: string[];
  positions: number; opens_at: string | null; closes_at: string | null; compensation_text: string | null; compensation_approved: number; version: number; updated_at: string; applications?: number };
function Vacancies({ access, onOpen }: { access: RecAccess; onOpen: (id: string) => void }) {
  const { data, reload } = useLoad<{ vacancies: VRow[] }>("/api/app/recruitment/vacancies");
  const [open, setOpen] = useState<string | "new" | null>(null);
  const manager = access.owner || access.role === "manager";
  if (open) return <VacancyEditor id={open === "new" ? null : open} manager={manager} owner={access.owner} onBack={() => { setOpen(null); reload(); }} onCreated={setOpen} onOpenApp={onOpen} />;
  return (
    <Card title="Vacancies" action={manager ? <Btn small kind="accent" onClick={() => setOpen("new")}>New vacancy</Btn> : undefined}>
      <p className="mb-3 text-sm text-ink/70">A vacancy appears on the public careers page only once published, which needs your authenticator sign-in, a department, an active role assessment and, for teaching roles, the programmes it covers.</p>
      {data?.vacancies.length ? <Table head={["Title", "Type", "Department", "Status", "Applications", "Closes", ""]}>{data.vacancies.map((v) => (
        <tr key={v.id} className="border-b border-ink/[0.06] last:border-0"><Td className="font-semibold">{v.title}</Td><Td>{v.kind === "instructor" ? "Instructor" : "Staff"}</Td><Td>{v.department_name ?? v.department_slug ?? "–"}</Td><Td><Badge s={v.status === "published" ? "active" : v.status === "draft" ? "pending" : v.status} /></Td><Td>{v.applications ?? 0}</Td><Td>{day(v.closes_at)}</Td>
          <Td><button onClick={() => setOpen(v.id)} className="font-semibold text-indigo hover:underline">Open</button></Td></tr>))}</Table> : <Empty>{data ? "No vacancies yet." : "Loading…"}</Empty>}
    </Card>
  );
}

type Asm = { id: string; version: number; status: string; objectives: string | null; time_limit_min: number | null; pass_mark: number; opens_at: string | null; closes_at: string | null; rubric: { key: string; label: string; weight: number }[];
  items: { id: string; kind: TItem["kind"]; competency: string; prompt: string; options_json: string | null; answer_key: string | null; max_points: number; guide: string | null }[]; activated_at: string | null };
function VacancyEditor({ id, manager, owner, onBack, onCreated, onOpenApp }: { id: string | null; manager: boolean; owner: boolean; onBack: () => void; onCreated: (id: string) => void; onOpenApp: (id: string) => void }) {
  const { data, reload } = useLoad<{ vacancy: VRow; team: { user_id: string; full_name: string; role: string | null }[]; programmes: { programme_slug: string; name_snapshot: string }[]; assessments: Asm[] }>(id ? `/api/app/recruitment/vacancies/${id}` : null);
  const opts = useLoad<Opts>("/api/app/recruitment/options").data;
  const [f, setF] = useState<Record<string, string>>({ kind: "instructor", employmentType: "part_time", workArrangement: "remote", experienceLevel: "mid", positions: "1" });
  const [progs, setProgs] = useState<string[]>([]);
  const [approve, setApprove] = useState(false);
  const [reason, setReason] = useState("");
  const { busy, msg, run } = useAction();
  useEffect(() => {
    const v = data?.vacancy;
    if (!v) return;
    const t = setTimeout(() => {
      setF({ title: v.title, kind: v.kind, employmentType: v.employment_type, workArrangement: v.work_arrangement, experienceLevel: v.experience_level, location: v.location ?? "", summary: v.summary, description: v.description ?? "",
        responsibilities: v.responsibilities.join("\n"), education: v.education.join("\n"), skillsRequired: v.skillsRequired.join("\n"), skillsDesirable: v.skillsDesirable.join("\n"), interviewStages: v.interviewStages.join("\n"),
        positions: String(v.positions), opensAt: v.opens_at?.slice(0, 10) ?? "", closesAt: v.closes_at?.slice(0, 10) ?? "", compensationText: v.compensation_text ?? "", departmentSlug: v.department_slug ?? "" });
      setProgs(data.programmes.map((p) => p.programme_slug)); setApprove(!!v.compensation_approved);
    }, 0);
    return () => clearTimeout(t);
  }, [data]);
  const set = (k: string) => (v: string) => setF({ ...f, [k]: v });
  const body = () => ({ title: f.title, kind: f.kind, employmentType: f.employmentType, workArrangement: f.workArrangement, experienceLevel: f.experienceLevel, location: f.location, summary: f.summary, description: f.description,
    responsibilities: lines(f.responsibilities ?? ""), education: lines(f.education ?? ""), skillsRequired: lines(f.skillsRequired ?? ""), skillsDesirable: lines(f.skillsDesirable ?? ""), interviewStages: lines(f.interviewStages ?? ""),
    positions: Number(f.positions || 1), opensAt: f.opensAt ? `${f.opensAt}T00:00:00+01:00` : null, closesAt: f.closesAt ? `${f.closesAt}T23:59:00+01:00` : null, compensationText: f.compensationText, departmentSlug: f.departmentSlug || null,
    programmes: f.kind === "instructor" ? progs : [], compensationApproved: owner && approve });
  const save = () => run(async () => {
    if (id) await api(`/api/app/recruitment/vacancies/${id}`, { method: "PATCH", body: body() });
    else { const r = await api<{ vacancy: { id: string } }>("/api/app/recruitment/vacancies", { method: "POST", body: body() }); onCreated(r.vacancy.id); }
  }, "Saved.", reload);
  const status = (action: string) => run(() => api(`/api/app/recruitment/vacancies/${id}/status`, { method: "POST", body: { action, reason } }), action === "publish" ? "Published on the careers page." : "Done.", reload);
  const v = data?.vacancy;
  const ro = !manager || v?.status === "closed";
  const TA = (k: string, l: string, hint = "") => <Field label={`${l}${hint}`}><textarea rows={3} value={f[k] ?? ""} disabled={ro} onChange={(e) => set(k)(e.target.value)} className={inputCls} /></Field>;
  return (
    <div className="space-y-6">
      <button onClick={onBack} className="text-sm font-semibold text-indigo hover:underline">← All vacancies</button>
      <Card title={v ? `${v.title} (version ${v.version})` : "New vacancy"} action={v ? <Badge s={v.status === "published" ? "active" : v.status === "draft" ? "pending" : v.status} /> : undefined}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Job title"><input value={f.title ?? ""} disabled={ro} onChange={(e) => set("title")(e.target.value)} className={inputCls} /></Field>
          <Sel label="Department" value={f.departmentSlug ?? ""} onChange={set("departmentSlug")} blank="Choose a department" options={(opts?.departments ?? []).map((d) => [d.slug, d.name])} />
          <Sel label="Vacancy type" value={f.kind} onChange={set("kind")} options={OPT.kind} />
          <Sel label="Employment type" value={f.employmentType} onChange={set("employmentType")} options={OPT.employmentType} />
          <Sel label="Work arrangement" value={f.workArrangement} onChange={set("workArrangement")} options={OPT.workArrangement} />
          <Field label="Location (optional)"><input value={f.location ?? ""} disabled={ro} onChange={(e) => set("location")(e.target.value)} className={inputCls} /></Field>
          <Sel label="Experience level" value={f.experienceLevel} onChange={set("experienceLevel")} options={OPT.experienceLevel} />
          <Field label="Number of positions"><input inputMode="numeric" value={f.positions ?? ""} disabled={ro} onChange={(e) => set("positions")(e.target.value)} className={inputCls} /></Field>
          <Field label="Opening date"><input type="date" value={f.opensAt ?? ""} disabled={ro} onChange={(e) => set("opensAt")(e.target.value)} className={inputCls} /></Field>
          <Field label="Closing date"><input type="date" value={f.closesAt ?? ""} disabled={ro} onChange={(e) => set("closesAt")(e.target.value)} className={inputCls} /></Field>
          <div className="sm:col-span-2"><Field label="Short description (shown on the card)"><textarea rows={2} maxLength={400} value={f.summary ?? ""} disabled={ro} onChange={(e) => set("summary")(e.target.value)} className={inputCls} /></Field></div>
          <div className="sm:col-span-2"><Field label="Full description"><textarea rows={5} value={f.description ?? ""} disabled={ro} onChange={(e) => set("description")(e.target.value)} className={inputCls} /></Field></div>
          {TA("responsibilities", "Responsibilities", " (one per line)")}{TA("education", "Education and qualifications", " (one per line)")}
          {TA("skillsRequired", "Required skills", " (one per line)")}{TA("skillsDesirable", "Desirable skills", " (one per line)")}
          {TA("interviewStages", "Selection stages", " (one per line)")}
          <div><Field label="Compensation wording (optional)"><textarea rows={2} value={f.compensationText ?? ""} disabled={ro} onChange={(e) => set("compensationText")(e.target.value)} className={inputCls} /></Field>
            {owner ? <label className="mt-2 flex gap-2 text-sm"><input type="checkbox" checked={approve} onChange={(e) => setApprove(e.target.checked)} /> Approve this wording for public display</label> : <p className="mt-1 text-sm text-ink/60">Shown publicly only once the Owner approves the wording. Any change withdraws the approval.</p>}</div>
        </div>
        {f.kind === "instructor" && <div className="mt-5"><h3 className="font-display font-semibold text-ink">Programmes this teaching role covers</h3>
          <p className="text-sm text-ink/65">From the programme catalogue: published and paused programmes{opts?.programmes.some((p) => p.status === "draft") ? ", and draft programmes the Owner has allowed for recruitment" : ""}.</p>
          <div className="mt-2 flex flex-wrap gap-2">{(opts?.programmes ?? []).map((p) => { const on = progs.includes(p.slug); return <button key={p.slug} type="button" disabled={ro} aria-pressed={on} onClick={() => setProgs(on ? progs.filter((x) => x !== p.slug) : [...progs, p.slug])}
            className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${on ? "border-brand-orange bg-brand-orange/[0.12] text-ink" : "border-ink/15 text-ink/70 hover:border-brand-orange"}`}>{p.name}{p.status !== "published" ? ` (${p.status})` : ""}</button>; })}</div></div>}
        {manager && v?.status !== "closed" && <div className="mt-5"><Btn kind="accent" disabled={busy} onClick={save}>{id ? "Save changes" : "Create draft vacancy"}</Btn></div>}
        {v && manager && <div className="mt-6 border-t border-ink/[0.07] pt-4">
          <h3 className="font-display font-semibold text-ink">Status</h3>
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <input aria-label="Reason" placeholder="Reason (needed to pause, close or reopen)" value={reason} onChange={(e) => setReason(e.target.value)} className={`${inputCls} mt-0 w-80`} />
            {(v.status === "draft" || v.status === "paused") && <Btn small kind="accent" disabled={busy} onClick={() => status("publish")}>Publish</Btn>}
            {v.status === "published" && <Btn small kind="ghost" disabled={busy} onClick={() => status("pause")}>Pause</Btn>}
            {v.status !== "closed" && <Btn small kind="ghost" disabled={busy} onClick={() => status("close")}>Close</Btn>}
            {v.status === "closed" && <Btn small kind="ghost" disabled={busy} onClick={() => status("reopen")}>Reopen as draft</Btn>}
          </div>
        </div>}
        <Msg text={msg.text} kind={msg.kind} />
      </Card>
      {v && data && <Team vacancyId={v.id} team={data.team} staff={opts?.staff ?? []} manager={manager} reload={reload} />}
      {v && data && <Assessments vacancyId={v.id} list={data.assessments} manager={manager} reload={reload} />}
      {v && <Rankings vacancyId={v.id} assessments={data?.assessments ?? []} onOpen={onOpenApp} />}
    </div>
  );
}

function Team({ vacancyId, team, staff, manager, reload }: { vacancyId: string; team: { user_id: string; full_name: string; role: string | null }[]; staff: Opts["staff"]; manager: boolean; reload: () => void }) {
  const [add, setAdd] = useState("");
  const { busy, msg, run } = useAction();
  const put = (userId: string, member: boolean) => run(() => api(`/api/app/recruitment/vacancies/${vacancyId}/team`, { method: "PUT", body: { userId, member } }), "", reload);
  const eligible = staff.filter((s) => s.recruitment && !team.some((t) => t.user_id === s.id));
  return (
    <Card title="Recruitment team">
      <p className="mb-3 text-sm text-ink/70">Only people on this team (and the Owner) see this vacancy&apos;s applications. Members need a recruitment role granted by the Owner.</p>
      <ul className="divide-y divide-ink/[0.07]">{team.map((t) => <li key={t.user_id} className="flex items-center justify-between py-2 text-[0.95rem]"><span><b>{t.full_name}</b> <span className="text-ink/60">· {t.role ?? "Owner"}</span></span>
        {manager && <button disabled={busy} onClick={() => put(t.user_id, false)} className="text-sm font-semibold text-brand-red hover:underline">Remove</button>}</li>)}</ul>
      {manager && <div className="mt-3 flex flex-wrap items-end gap-2">
        <select aria-label="Add a team member" value={add} onChange={(e) => setAdd(e.target.value)} className={`${inputCls} mt-0 w-72`}><option value="">{eligible.length ? "Add a team member" : "No one else has a recruitment role"}</option>{eligible.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.recruitment})</option>)}</select>
        <Btn small disabled={!add || busy} onClick={() => { put(add, true); setAdd(""); }}>Add</Btn>
      </div>}
      <Msg text={msg.text} kind={msg.kind} />
    </Card>
  );
}

type Draft = { objectives: string; timeLimitMin: string; passMark: string; opensAt: string; closesAt: string; rubric: { key: string; label: string; weight: number }[]; items: (TItem & { optionsText?: string })[] };
const toDraft = (a: Asm): Draft => ({ objectives: a.objectives ?? "", timeLimitMin: a.time_limit_min ? String(a.time_limit_min) : "", passMark: String(a.pass_mark), opensAt: toLocal(a.opens_at), closesAt: toLocal(a.closes_at), rubric: a.rubric,
  items: a.items.map((i) => ({ kind: i.kind, competency: i.competency, prompt: i.prompt, options: i.options_json ? JSON.parse(i.options_json) : undefined, optionsText: i.options_json ? (JSON.parse(i.options_json) as string[]).join("\n") : "", answerKey: i.answer_key ?? "", maxPoints: i.max_points, guide: i.guide ?? "" })) });
function Assessments({ vacancyId, list, manager, reload }: { vacancyId: string; list: Asm[]; manager: boolean; reload: () => void }) {
  const [sel, setSel] = useState<string | null>(null);
  const { busy, msg, run } = useAction();
  const cur = list.find((a) => a.id === sel) ?? list.find((a) => a.status === "draft") ?? list.find((a) => a.status === "active") ?? list[0];
  return (
    <Card title="Role assessment" action={manager ? <Btn small kind="ghost" disabled={busy} onClick={() => run(async () => { const r = await api<{ assessment: { id: string } }>(`/api/app/recruitment/vacancies/${vacancyId}/assessments`, { method: "POST", body: { copyFrom: cur?.id } }); setSel(r.assessment.id); }, "New draft version created.", reload)}>{cur ? "New version (copy of this one)" : "Create an assessment"}</Btn> : undefined}>
      <p className="mb-3 text-sm text-ink/70">Each vacancy has its own versioned assessment and scoring rubric. An active version never changes: applicants are always scored against the version they took, and rankings compare one version only.</p>
      {list.length > 1 && <div className="mb-3 flex flex-wrap gap-2">{list.map((a) => <button key={a.id} onClick={() => setSel(a.id)} className={`rounded-md border px-2.5 py-1 text-sm font-semibold ${a.id === cur?.id ? "border-indigo bg-indigo/10 text-indigo" : "border-ink/15 text-ink/70"}`}>Version {a.version} · {a.status}</button>)}</div>}
      {cur ? (cur.status === "draft" && manager ? <Builder key={cur.id} a={cur} reload={reload} /> : <AsmView a={cur} />) : <Empty>No assessment yet. A vacancy cannot be published without an active assessment.</Empty>}
      <Msg text={msg.text} kind={msg.kind} />
    </Card>
  );
}
function AsmView({ a }: { a: Asm }) {
  return (
    <div className="text-[0.95rem]">
      <p><b>Version {a.version}</b> · {a.status}{a.activated_at ? ` since ${day(a.activated_at)}` : ""} · {a.time_limit_min ? `${a.time_limit_min} minutes` : "no time limit"} · passing score {a.pass_mark}</p>
      {a.objectives && <p className="mt-1 text-ink/75">{a.objectives}</p>}
      <p className="mt-2 text-sm text-ink/70">Rubric: {a.rubric.map((r) => `${r.label} ${r.weight}%`).join(" · ")}</p>
      <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm">{a.items.map((i) => <li key={i.id}><span className="text-ink/60">[{i.kind}, {i.competency}, {i.max_points} pts]</span> {i.prompt}</li>)}</ol>
    </div>
  );
}
function Builder({ a, reload }: { a: Asm; reload: () => void }) {
  const [d, setD] = useState<Draft>(() => toDraft(a));
  const [problems, setProblems] = useState<string[]>([]);
  const { busy, msg, run } = useAction();
  const total = d.rubric.reduce((s, r) => s + (Number(r.weight) || 0), 0);
  const useTemplate = (key: string) => { const t = TEMPLATES.find((x) => x.key === key); if (!t) return; setD({ ...d, objectives: t.objectives, timeLimitMin: String(t.timeLimitMin), passMark: String(t.passMark), rubric: t.rubric.map((r) => ({ ...r })), items: t.items.map((i) => ({ ...i, optionsText: (i.options ?? []).join("\n") })) }); };
  const item = (n: number, patch: Partial<Draft["items"][number]>) => setD({ ...d, items: d.items.map((x, i) => (i === n ? { ...x, ...patch } : x)) });
  const rub = (n: number, patch: Partial<Draft["rubric"][number]>) => setD({ ...d, rubric: d.rubric.map((x, i) => (i === n ? { ...x, ...patch } : x)) });
  const payload = () => ({ objectives: d.objectives, timeLimitMin: d.timeLimitMin || null, passMark: Number(d.passMark || 60), opensAt: fromLocal(d.opensAt), closesAt: fromLocal(d.closesAt),
    rubric: d.rubric.map((r) => ({ key: r.key || r.label, label: r.label, weight: Number(r.weight) })), items: d.items.map((i) => ({ kind: i.kind, competency: i.competency, prompt: i.prompt, options: i.kind === "mcq" ? lines(i.optionsText ?? "") : [], answerKey: i.answerKey, maxPoints: i.maxPoints, guide: i.guide })) });
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-3">
        <Sel label="Start from a template (copies it; adapt before activating)" value="" onChange={useTemplate} blank="Choose a role template" options={TEMPLATES.map((t) => [t.key, t.label])} />
      </div>
      <div className="grid gap-4 sm:grid-cols-4">
        <div className="sm:col-span-4"><Field label="Objectives (shown to applicants)"><textarea rows={2} value={d.objectives} onChange={(e) => setD({ ...d, objectives: e.target.value })} className={inputCls} /></Field></div>
        <Field label="Time limit (minutes, blank for none)"><input inputMode="numeric" value={d.timeLimitMin} onChange={(e) => setD({ ...d, timeLimitMin: e.target.value })} className={inputCls} /></Field>
        <Field label="Minimum passing score"><input inputMode="numeric" value={d.passMark} onChange={(e) => setD({ ...d, passMark: e.target.value })} className={inputCls} /></Field>
        <Field label="Opens (Lagos time, optional)"><input type="datetime-local" value={d.opensAt} onChange={(e) => setD({ ...d, opensAt: e.target.value })} className={inputCls} /></Field>
        <Field label="Closes (Lagos time, optional)"><input type="datetime-local" value={d.closesAt} onChange={(e) => setD({ ...d, closesAt: e.target.value })} className={inputCls} /></Field>
      </div>
      <div>
        <h3 className="font-display font-semibold text-ink">Competencies and weights <span className={`text-sm font-normal ${total === 100 ? "text-ink/60" : "text-brand-red"}`}>(total {total}%, must be 100)</span></h3>
        <div className="mt-2 space-y-2">{d.rubric.map((r, n) => <div key={n} className="flex flex-wrap items-center gap-2">
          <input aria-label="Competency key" placeholder="key" value={r.key} onChange={(e) => rub(n, { key: e.target.value })} className={`${inputCls} mt-0 w-36`} />
          <input aria-label="Competency name" placeholder="Competency" value={r.label} onChange={(e) => rub(n, { label: e.target.value })} className={`${inputCls} mt-0 w-72`} />
          <input aria-label="Weight" inputMode="numeric" value={r.weight} onChange={(e) => rub(n, { weight: Number(e.target.value) || 0 })} className={`${inputCls} mt-0 w-20`} /><span className="text-sm">%</span>
          <button onClick={() => setD({ ...d, rubric: d.rubric.filter((_, i) => i !== n) })} className="text-sm font-semibold text-brand-red hover:underline">Remove</button></div>)}</div>
        <button onClick={() => setD({ ...d, rubric: [...d.rubric, { key: "", label: "", weight: 0 }] })} className="mt-2 text-sm font-semibold text-indigo hover:underline">+ Add competency</button>
      </div>
      <div>
        <h3 className="font-display font-semibold text-ink">Questions</h3>
        <ol className="mt-2 space-y-3">{d.items.map((i, n) => (
          <li key={n} className="rounded-xl border border-ink/[0.08] p-3">
            <div className="grid gap-2 sm:grid-cols-4">
              <Sel label="Type" value={i.kind} onChange={(v) => item(n, { kind: v as TItem["kind"] })} options={[["mcq", "Multiple choice"], ["short", "Short answer"], ["written", "Written response"], ["scenario", "Scenario"], ["practical", "Practical task"]]} />
              <Sel label="Competency" value={i.competency} onChange={(v) => item(n, { competency: v })} blank="Choose" options={d.rubric.filter((r) => r.key).map((r) => [r.key, r.label || r.key])} />
              <Field label="Points"><input inputMode="numeric" value={i.maxPoints} onChange={(e) => item(n, { maxPoints: Number(e.target.value) || 0 })} className={inputCls} /></Field>
              <div className="flex items-end justify-end"><button onClick={() => setD({ ...d, items: d.items.filter((_, x) => x !== n) })} className="text-sm font-semibold text-brand-red hover:underline">Remove question</button></div>
              <div className="sm:col-span-4"><Field label="Question"><textarea rows={2} value={i.prompt} onChange={(e) => item(n, { prompt: e.target.value })} className={inputCls} /></Field></div>
              {i.kind === "mcq" && <div className="sm:col-span-2"><Field label="Options (one per line)"><textarea rows={3} value={i.optionsText ?? ""} onChange={(e) => item(n, { optionsText: e.target.value })} className={inputCls} /></Field></div>}
              {(i.kind === "mcq" || i.kind === "short") && <div className="sm:col-span-2"><Field label="Correct answer (marked automatically; never shown to applicants)"><input value={i.answerKey ?? ""} onChange={(e) => item(n, { answerKey: e.target.value })} className={inputCls} /></Field></div>}
              {i.kind !== "mcq" && <div className="sm:col-span-4"><Field label="Scoring guide for reviewers and AI (never shown to applicants)"><textarea rows={2} value={i.guide ?? ""} onChange={(e) => item(n, { guide: e.target.value })} className={inputCls} /></Field></div>}
            </div>
          </li>))}</ol>
        <button onClick={() => setD({ ...d, items: [...d.items, { kind: "written", competency: d.rubric[0]?.key ?? "", prompt: "", maxPoints: 10, optionsText: "" }] })} className="mt-2 text-sm font-semibold text-indigo hover:underline">+ Add question</button>
      </div>
      {!!problems.length && <Note>Before activating: {problems.join(" ")}</Note>}
      <div className="flex flex-wrap gap-2">
        <Btn disabled={busy} onClick={() => run(async () => { const r = await api<{ problems: string[] }>(`/api/app/recruitment/assessments/${a.id}`, { method: "PUT", body: payload() }); setProblems(r.problems); }, "Draft saved.", reload)}>Save draft</Btn>
        <Btn kind="accent" disabled={busy} onClick={() => run(async () => { await api(`/api/app/recruitment/assessments/${a.id}`, { method: "PUT", body: payload() }); await api(`/api/app/recruitment/assessments/${a.id}/activate`, { method: "POST" }); }, "Activated. New applicants take this version.", reload)}>Save and activate</Btn>
      </div>
      <Msg text={msg.text} kind={msg.kind} />
    </div>
  );
}

function Rankings({ vacancyId, assessments, onOpen }: { vacancyId: string; assessments: Asm[]; onOpen: (id: string) => void }) {
  const [asm, setAsm] = useState("");
  const { data } = useLoad<{ assessment: { id: string; version: number; rubric: { key: string; label: string; weight: number }[]; passMark: number } | null; rows: { id: string; ref: string; name: string | null; status: string; overall: number; competencies: Record<string, number | null>; source: string; rank: number; tied: boolean }[];
    awaitingReview?: { id: string; ref: string; name: string | null; overall: number | null }[]; method?: string }>(`/api/app/recruitment/vacancies/${vacancyId}/rankings${asm ? `?assessment=${asm}` : ""}`);
  const used = assessments.filter((a) => a.status !== "draft");
  return (
    <Card title="Ranking (decision support)" action={used.length > 1 ? <select aria-label="Assessment version" value={asm} onChange={(e) => setAsm(e.target.value)} className={`${inputCls} mt-0 w-auto`}><option value="">Current version</option>{used.map((a) => <option key={a.id} value={a.id}>Version {a.version}</option>)}</select> : undefined}>
      <Note>Scores help people prioritise; they never decide on their own. Every candidate is reviewed by a person, and scores can be corrected with a reason.</Note>
      {data?.assessment ? <>
        <p className="mt-3 text-sm text-ink/65">Version {data.assessment.version} · passing score {data.assessment.passMark}. {data.method}</p>
        {data.rows.length ? <div className="mt-3"><Table head={["Rank", "Candidate", "Overall", ...data.assessment.rubric.map((r) => `${r.label} (${r.weight}%)`), "Stage", ""]} min="48rem">{data.rows.map((r) => (
          <tr key={r.id} className="border-b border-ink/[0.06] last:border-0"><Td className="font-semibold">{r.rank}{r.tied ? " (tied)" : ""}</Td><Td>{r.name ?? r.ref}{r.source === "human" ? <span className="ml-1 text-xs text-ink/60">(reviewed)</span> : null}</Td>
            <Td className={`font-semibold ${r.overall < data.assessment!.passMark ? "text-brand-red" : ""}`}>{pct(r.overall)}</Td>{data.assessment!.rubric.map((c) => <Td key={c.key}>{pct(r.competencies[c.key])}</Td>)}<Td>{STAGE[r.status] ?? r.status}</Td>
            <Td><button onClick={() => onOpen(r.id)} className="font-semibold text-indigo hover:underline">Review</button></Td></tr>))}</Table></div> : <Empty>No scored candidates yet.</Empty>}
        {!!data.awaitingReview?.length && <div className="mt-4"><h3 className="font-display font-semibold text-ink">Awaiting human review (not ranked)</h3><ul className="mt-2 text-sm">{data.awaitingReview.map((r) => <li key={r.id}><button onClick={() => onOpen(r.id)} className="font-semibold text-indigo hover:underline">{r.name ?? r.ref}</button> <span className="text-ink/60">· {r.overall === null ? "incomplete score" : `provisional ${pct(r.overall)}, flagged`}</span></li>)}</ul></div>}
      </> : <Empty>No assessment version has been used yet.</Empty>}
    </Card>
  );
}

// ================= applications =================
type ARow = { id: string; ref: string; status: string; kind: string; submitted_at: string | null; full_name: string | null; email: string; country: string | null; vacancy_id: string | null; title: string | null; score_status: string | null; overall: number | null };
function Applications({ onOpen }: { onOpen: (id: string) => void }) {
  const [f, setF] = useState({ vacancy: "", status: "", q: "", country: "" });
  const [offset, setOffset] = useState(0);
  const qs = new URLSearchParams({ ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)), limit: "25", offset: String(offset) }).toString();
  const { data } = useLoad<{ applications: ARow[]; total: number }>(`/api/app/recruitment/applications?${qs}`);
  const vac = useLoad<{ vacancies: { id: string; title: string }[] }>("/api/app/recruitment/vacancies").data;
  const set = (k: keyof typeof f) => (v: string) => { setF({ ...f, [k]: v }); setOffset(0); };
  return (
    <Card title="Applications">
      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <Sel label="Vacancy" value={f.vacancy} onChange={set("vacancy")} blank="All in my scope" options={[...(vac?.vacancies ?? []).map((v) => [v.id, v.title] as [string, string]), ["general", "General applications"]]} />
        <Sel label="Stage" value={f.status} onChange={set("status")} blank="All stages" options={Object.entries(STAGE)} />
        <Field label="Search name, email or reference"><input value={f.q} onChange={(e) => set("q")(e.target.value)} className={inputCls} /></Field>
        <Field label="Country"><input value={f.country} onChange={(e) => set("country")(e.target.value)} className={inputCls} /></Field>
      </div>
      {data?.applications.length ? <Table head={["Reference", "Candidate", "Vacancy", "Stage", "Score", "Submitted", ""]} min="52rem">{data.applications.map((a) => (
        <tr key={a.id} className="border-b border-ink/[0.06] last:border-0"><Td className="text-sm text-ink/70">{a.ref}</Td><Td className="font-semibold">{a.full_name ?? a.email}<span className="block text-xs font-normal text-ink/60">{a.country ?? ""}</span></Td><Td>{a.title ?? "General"}</Td>
          <Td><span className="text-sm">{STAGE[a.status] ?? a.status}</span></Td><Td>{a.overall !== null ? pct(a.overall) : a.score_status ? <Badge s={a.score_status === "needs_review" ? "overdue" : "pending"} /> : "–"}</Td><Td className="text-sm">{day(a.submitted_at)}</Td>
          <Td><button onClick={() => onOpen(a.id)} className="font-semibold text-indigo hover:underline">Open</button></Td></tr>))}</Table> : <Empty>{data ? "No applications match." : "Loading…"}</Empty>}
      {data && data.total > 25 && <div className="mt-4 flex items-center gap-3 text-sm"><Btn small kind="ghost" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 25))}>Previous</Btn><span>{offset + 1}–{Math.min(data.total, offset + 25)} of {data.total}</span><Btn small kind="ghost" disabled={offset + 25 >= data.total} onClick={() => setOffset(offset + 25)}>Next</Btn></div>}
    </Card>
  );
}

type ScoreItem = { itemId: string; competency: string; points: number | null; max: number; evidence: string[]; note: string; flag?: string };
type Detail = {
  application: { id: string; ref: string; status: string; kind: string; experience: string | null; education: string | null; skills: string[]; motivation: string | null; accommodation_request: string | null; submitted_at: string | null; consent: Record<string, unknown> | null };
  applicant: { id: string; fullName: string | null; email: string; phone: string | null; country: string | null; city: string | null; links: Record<string, string>; anonymised: boolean } | null;
  vacancy: { id: string; title: string; kind: string } | null; programmes: Record<string, string | number | null>[]; documents: { id: string; kind: string; name: string; size: number }[];
  attempt: { status: string; started_at: string; submitted_at: string | null; score_status: string } | null;
  assessment: { id: string; version: number; rubric: { key: string; label: string; weight: number }[]; passMark: number; items: { id: string; kind: string; competency: string; prompt: string; maxPoints: number }[] } | null;
  responses: Record<string, string>;
  scores: { id: string; source: string; model: string | null; prompt_version: string | null; overall: number | null; competencies: Record<string, number | null>; items: ScoreItem[]; summary: string | null; strengths: string[]; gaps: string[]; interviewQuestions: string[]; needs_review: number; reviewReasons: string[]; override_reason: string | null; created_at: string }[];
  history: { from_status: string | null; to_status: string; actor_id: string; actor_name: string | null; reason: string | null; at: string }[]; notes: { id: string; body: string; created_at: string; author_name: string | null }[];
  reviews: { id: string; reason: string; status: string; created_at: string; resolution: string | null }[];
  interviews: { id: string; round: string; status: string; scheduled_at: string | null; duration_min: number; location: string | null; proposedSlots: string[]; panel: { user_id: string; full_name: string }[]; evaluations: { full_name: string; recommendation: string; scores: Record<string, number>; notes: string | null }[] }[];
  decision: { status: string; job_title: string; decision_comment: string | null } | null; access: { owner: boolean; role: string | null };
};
function AppDetail({ id, access, onBack }: { id: string; access: RecAccess; onBack: () => void }) {
  const { data: d, error, reload } = useLoad<Detail>(`/api/app/recruitment/applications/${id}`);
  const opts = useLoad<Opts>("/api/app/recruitment/options").data;
  if (error) return <Card><button onClick={onBack} className="text-sm font-semibold text-indigo hover:underline">← Applications</button><Msg text={error} /></Card>;
  if (!d) return <p role="status">Loading…</p>;
  const manager = access.owner || access.role === "manager";
  const latest = d.scores[d.scores.length - 1];
  const p = d.applicant;
  return (
    <div className="space-y-6">
      <button onClick={onBack} className="text-sm font-semibold text-indigo hover:underline">← Applications</button>
      <Card title={`${p?.fullName ?? "Applicant"} · ${d.application.ref}`} action={<span className="rounded-md bg-indigo/10 px-2.5 py-1 text-sm font-semibold text-indigo">{STAGE[d.application.status] ?? d.application.status}</span>}>
        <dl className="grid gap-3 text-[0.95rem] sm:grid-cols-3">
          <div><dt className="text-sm text-ink/60">Applying for</dt><dd className="font-semibold">{d.vacancy?.title ?? "General expression of interest"}</dd></div>
          <div><dt className="text-sm text-ink/60">Contact</dt><dd>{p?.email}<br />{p?.phone}</dd></div>
          <div><dt className="text-sm text-ink/60">Location</dt><dd>{[p?.city, p?.country].filter(Boolean).join(", ") || "–"}</dd></div>
          <div><dt className="text-sm text-ink/60">Submitted</dt><dd>{day(d.application.submitted_at)}</dd></div>
          <div className="sm:col-span-2"><dt className="text-sm text-ink/60">Links</dt><dd className="break-all text-sm">{Object.values(p?.links ?? {}).map((l) => <a key={l} href={l} target="_blank" rel="noopener noreferrer nofollow" className="mr-3 text-indigo underline">{l}</a>)}</dd></div>
        </dl>
        {p?.anonymised && <Note>This applicant&apos;s personal details were anonymised.</Note>}
        <div className="mt-5 grid gap-5 sm:grid-cols-2 text-[0.95rem]">
          {([["Experience", d.application.experience], ["Education and qualifications", d.application.education], ["Motivation", d.application.motivation], ["Adjustments requested", d.application.accommodation_request]] as [string, string | null][]).filter(([, v]) => v).map(([k, v]) => <div key={k}><h3 className="font-display font-semibold text-ink">{k}</h3><p className="mt-1 whitespace-pre-line text-ink/80">{v}</p></div>)}
          {!!d.application.skills.length && <div><h3 className="font-display font-semibold text-ink">Skills</h3><p className="mt-1 text-ink/80">{d.application.skills.join(", ")}</p></div>}
        </div>
        {!!d.programmes.length && <div className="mt-5"><h3 className="font-display font-semibold text-ink">Programmes the applicant can teach (interest only; eligibility is approved separately)</h3>
          <ul className="mt-2 space-y-2 text-sm">{d.programmes.map((x) => <li key={String(x.programme_slug)} className="rounded-lg border border-ink/[0.08] p-3"><b>{x.name_snapshot}</b> <span className="text-ink/60">({x.lifecycle_snapshot} when applied{x.years !== null ? `, ${x.years} years` : ""})</span>
            {(["teaching_experience", "professional_experience", "qualifications", "tools", "projects", "industry_experience", "availability"] as const).filter((k) => x[k]).map((k) => <p key={k} className="mt-1 text-ink/75"><span className="text-ink/55">{k.replace(/_/g, " ")}:</span> {x[k]}</p>)}
            {x.portfolio_url && <a href={String(x.portfolio_url)} target="_blank" rel="noopener noreferrer nofollow" className="mt-1 block text-indigo underline">{x.portfolio_url}</a>}</li>)}</ul></div>}
        {!!d.documents.length && <div className="mt-5"><h3 className="font-display font-semibold text-ink">Documents</h3><ul className="mt-2 text-sm">{d.documents.map((x) => <li key={x.id}><a href={`/api/app/recruitment/applications/${d.application.id}/documents/${x.id}`} className="font-semibold text-indigo underline">{x.name}</a> <span className="text-ink/60">· {x.kind} · {Math.max(1, Math.round(x.size / 1024))} KB</span></li>)}</ul>
          <p className="mt-1 text-xs text-ink/60">Opening a document is recorded in the audit log. CVs are reviewed by people only; they are not sent to AI.</p></div>}
      </Card>
      {d.assessment && <ScoreCard d={d} latest={latest} manager={manager} reload={reload} />}
      <StageCard d={d} access={access} reload={reload} />
      <InterviewsCard d={d} staff={opts?.staff ?? []} reload={reload} />
      {manager && <HireCard d={d} opts={opts} reload={reload} />}
      <NotesCard d={d} reload={reload} />
      {access.owner && p && !p.anonymised && <Anonymise applicantId={p.id} reload={reload} />}
    </div>
  );
}

function ScoreCard({ d, latest, manager, reload }: { d: Detail; latest: Detail["scores"][number] | undefined; manager: boolean; reload: () => void }) {
  const a = d.assessment!;
  const [comp, setComp] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const { busy, msg, run } = useAction();
  const items = useMemo(() => new Map((latest?.items ?? []).map((i) => [i.itemId, i])), [latest]);
  return (
    <Card title={`Assessment (version ${a.version})`} action={manager && d.attempt && d.attempt.status !== "in_progress" ? <Btn small kind="ghost" disabled={busy} onClick={() => run(() => api(`/api/app/recruitment/applications/${d.application.id}/rescore`, { method: "POST", body: {} }), "Scoring run again.", reload)}>Score again</Btn> : undefined}>
      {!d.attempt ? <Empty>The applicant has not started the assessment.</Empty> : <>
        <p className="text-sm text-ink/70">Started {when(d.attempt.started_at)}{d.attempt.submitted_at ? ` · submitted ${when(d.attempt.submitted_at)}` : ""} · scoring: {d.attempt.score_status.replace("_", " ")}</p>
        {latest ? <>
          <div className="mt-4 grid gap-3 sm:grid-cols-4">
            <Stat label={`Overall (${latest.source === "human" ? "reviewed by a person" : "AI-assisted"})`} value={pct(latest.overall)} tone={latest.overall !== null && latest.overall < a.passMark ? "alert" : "plain"} note={`Passing score ${a.passMark}`} />
            {a.rubric.map((r) => <Stat key={r.key} label={`${r.label} (${r.weight}%)`} value={pct(latest.competencies[r.key])} />)}
          </div>
          {!!latest.reviewReasons.length && <div className="mt-3"><Note>Needs human review: {latest.reviewReasons.map((x) => FLAG[x] ?? x).join(", ")}. This candidate is not ranked until a person reviews the score.</Note></div>}
          {latest.summary && <p className="mt-4 text-[0.95rem] text-ink/80"><b>Summary:</b> {latest.summary}</p>}
          <div className="mt-3 grid gap-4 sm:grid-cols-3 text-sm">
            {([["Strengths", latest.strengths], ["Gaps", latest.gaps], ["Suggested interview questions", latest.interviewQuestions]] as [string, string[]][]).map(([t, xs]) => xs.length ? <div key={t}><h3 className="font-display font-semibold text-ink">{t}</h3><ul className="mt-1 list-disc space-y-1 pl-5 text-ink/75">{xs.map((x) => <li key={x}>{x}</li>)}</ul></div> : null)}
          </div>
          {latest.model && <p className="mt-3 text-xs text-ink/55">Model {latest.model} · prompt {latest.prompt_version} · {when(latest.created_at)}. AI output is advisory.</p>}
        </> : <p className="mt-3 text-sm text-ink/70">No score yet.</p>}
        <h3 className="mt-6 font-display font-semibold text-ink">Answers and evidence</h3>
        <ol className="mt-2 space-y-3">{a.items.map((q, n) => { const s = items.get(q.id); return (
          <li key={q.id} className="rounded-xl border border-ink/[0.08] p-3 text-sm">
            <p className="font-semibold text-ink">{n + 1}. {q.prompt} <span className="font-normal text-ink/55">[{q.kind}, {q.competency}]</span></p>
            <p className="mt-2 whitespace-pre-line rounded-lg bg-ink/[0.03] p-2 text-ink/85">{d.responses[q.id] || <i className="text-ink/50">No answer</i>}</p>
            {s && <p className="mt-2"><b>{s.points === null ? "Not scored" : `${s.points} / ${s.max}`}</b> · {s.note}{s.flag && <span className="ml-2 rounded bg-brand-red/10 px-1.5 py-0.5 text-xs font-semibold text-brand-red">{FLAG[s.flag] ?? s.flag}</span>}</p>}
            {s && s.evidence.length > 0 && q.kind !== "mcq" && <ul className="mt-1 space-y-0.5 text-ink/70">{s.evidence.map((e) => <li key={e}>Evidence: &ldquo;{e}&rdquo;</li>)}</ul>}
          </li>); })}</ol>
        {latest && <div className="mt-6 border-t border-ink/[0.07] pt-4">
          <h3 className="font-display font-semibold text-ink">Correct the score</h3>
          <p className="text-sm text-ink/65">Your correction is kept as a new evaluation beside the original, with your reason, and recorded in the audit log.</p>
          <div className="mt-2 flex flex-wrap gap-2">{a.rubric.map((r) => <Field key={r.key} label={r.label}><input inputMode="decimal" placeholder={pct(latest.competencies[r.key])} value={comp[r.key] ?? ""} onChange={(e) => setComp({ ...comp, [r.key]: e.target.value })} className={`${inputCls} w-28`} /></Field>)}</div>
          <Field label="Reason"><textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} /></Field>
          <Btn small disabled={busy} onClick={() => run(() => api(`/api/app/recruitment/applications/${d.application.id}/override`, { method: "POST", body: { reason, competencies: Object.fromEntries(Object.entries(comp).filter(([, v]) => v !== "").map(([k, v]) => [k, Number(v)])) } }), "Saved as a reviewed score.", () => { setComp({}); setReason(""); reload(); })}>Save reviewed score</Btn>
        </div>}
        {d.scores.length > 1 && <details className="mt-4 text-sm"><summary className="cursor-pointer font-semibold text-ink">Score history ({d.scores.length})</summary><ul className="mt-2 space-y-1 text-ink/75">{d.scores.map((s) => <li key={s.id}>{when(s.created_at)} · {s.source === "human" ? "Person" : "AI"} · overall {pct(s.overall)}{s.override_reason ? ` · reason: ${s.override_reason}` : ""}</li>)}</ul></details>}
      </>}
      <Msg text={msg.text} kind={msg.kind} />
    </Card>
  );
}

function StageCard({ d, access, reload }: { d: Detail; access: RecAccess; reload: () => void }) {
  const [to, setTo] = useState("");
  const [reason, setReason] = useState("");
  const [res, setRes] = useState<Record<string, string>>({});
  const { busy, msg, run } = useAction();
  const targets = (access.owner || access.role === "manager" ? MANAGER_TARGETS : REVIEWER_TARGETS).filter((s) => s !== d.application.status);
  const final = ["hired", "withdrawn"].includes(d.application.status);
  return (
    <Card title="Stage and history">
      {!final && <div className="flex flex-wrap items-end gap-2">
        <select aria-label="Move to stage" value={to} onChange={(e) => setTo(e.target.value)} className={`${inputCls} mt-0 w-64`}><option value="">Move to stage…</option>{targets.map((s) => <option key={s} value={s}>{STAGE[s]}</option>)}</select>
        <input aria-label="Reason" placeholder={to === "not_selected" || to === "closed" ? "Reason (required)" : "Reason (optional)"} value={reason} onChange={(e) => setReason(e.target.value)} className={`${inputCls} mt-0 w-80`} />
        <Btn small disabled={!to || busy} onClick={() => run(() => api(`/api/app/recruitment/applications/${d.application.id}/stage`, { method: "POST", body: { to, reason } }), "Stage updated.", () => { setTo(""); setReason(""); reload(); })}>Update</Btn>
      </div>}
      <p className="mt-2 text-xs text-ink/60">The applicant is emailed only for stages that concern them; emails never include scores. An offer is issued only through an Owner-approved hiring decision.</p>
      <ol className="mt-4 space-y-1.5 border-l-2 border-ink/10 pl-4 text-sm">{d.history.map((h, i) => <li key={i}><b>{STAGE[h.to_status] ?? h.to_status}</b> <span className="text-ink/60">· {when(h.at)} · {h.actor_name ?? (h.actor_id === "system" ? "System" : h.actor_id.startsWith("applicant:") ? "Applicant" : "Staff")}</span>{h.reason ? <span className="text-ink/75"> · {h.reason}</span> : null}</li>)}</ol>
      {!!d.reviews.length && <div className="mt-5"><h3 className="font-display font-semibold text-ink">Applicant review requests</h3>{d.reviews.map((r) => (
        <div key={r.id} className="mt-2 rounded-lg border border-ink/[0.08] p-3 text-sm"><p>{r.reason}</p><p className="text-ink/60">{day(r.created_at)} · {r.status}{r.resolution ? ` · ${r.resolution}` : ""}</p>
          {r.status === "open" && <div className="mt-2 flex flex-wrap gap-2"><input aria-label="Outcome" placeholder="Outcome of the review" value={res[r.id] ?? ""} onChange={(e) => setRes({ ...res, [r.id]: e.target.value })} className={`${inputCls} mt-0 w-80`} />
            <Btn small disabled={busy} onClick={() => run(() => api(`/api/app/recruitment/reviews/${r.id}/resolve`, { method: "POST", body: { applicationId: d.application.id, resolution: res[r.id] } }), "Resolved.", reload)}>Resolve</Btn></div>}</div>))}</div>}
      <Msg text={msg.text} kind={msg.kind} />
    </Card>
  );
}

function InterviewsCard({ d, staff, reload }: { d: Detail; staff: Opts["staff"]; reload: () => void }) {
  const [f, setF] = useState({ round: "First interview", scheduledAt: "", slots: "", durationMin: "45", location: "" });
  const [panel, setPanel] = useState<string[]>([]);
  const { busy, msg, run } = useAction();
  const can = ["shortlisted", "interview_invited", "interview_scheduled", "interview_completed", "practical_evaluation"].includes(d.application.status);
  const upd = (id: string, body: Record<string, unknown>) => run(() => api(`/api/app/recruitment/interviews/${id}`, { method: "PATCH", body }), "Interview updated.", reload);
  return (
    <Card title="Interviews">
      {d.interviews.length ? <ul className="space-y-3">{d.interviews.map((i) => (
        <li key={i.id} className="rounded-xl border border-ink/[0.08] p-3 text-sm">
          <p className="font-semibold text-ink">{i.round} <Badge s={i.status} /></p>
          <p className="mt-1 text-ink/70">{i.scheduled_at ? `${when(i.scheduled_at)} (Lagos time), ${i.duration_min} minutes` : i.proposedSlots.length ? `Proposed: ${i.proposedSlots.map(when).join("; ")}` : "Time to be agreed"}{i.location ? ` · ${i.location}` : ""}</p>
          <p className="text-ink/70">Panel: {i.panel.map((p) => p.full_name).join(", ") || "none"}</p>
          {i.evaluations.map((e, n) => <p key={n} className="mt-1 text-ink/80"><b>{e.full_name}</b>: {e.recommendation.replace("_", " ")} · {Object.entries(e.scores).map(([k, v]) => `${k} ${v}/5`).join(", ")}{e.notes ? ` · ${e.notes}` : ""}</p>)}
          <div className="mt-2 flex flex-wrap gap-2">
            {i.status === "proposed" && i.proposedSlots.map((s) => <Btn key={s} small kind="ghost" disabled={busy} onClick={() => upd(i.id, { scheduledAt: s, status: "scheduled" })}>Confirm {when(s)}</Btn>)}
            {i.status === "scheduled" && <Btn small kind="ghost" disabled={busy} onClick={() => upd(i.id, { status: "completed" })}>Mark completed</Btn>}
            {i.status !== "cancelled" && i.status !== "completed" && <Btn small kind="ghost" disabled={busy} onClick={() => upd(i.id, { status: "cancelled" })}>Cancel</Btn>}
          </div>
        </li>))}</ul> : <Empty>No interviews yet.</Empty>}
      {can ? <details className="mt-4"><summary className="cursor-pointer font-semibold text-ink">Invite to an interview</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="Round"><input value={f.round} onChange={(e) => setF({ ...f, round: e.target.value })} className={inputCls} /></Field>
          <Field label="Confirmed time (Lagos, optional)"><input type="datetime-local" value={f.scheduledAt} onChange={(e) => setF({ ...f, scheduledAt: e.target.value })} className={inputCls} /></Field>
          <Field label="Or proposed times (one per line, YYYY-MM-DD HH:MM Lagos)"><textarea rows={3} value={f.slots} onChange={(e) => setF({ ...f, slots: e.target.value })} className={inputCls} /></Field>
          <div className="space-y-3"><Field label="Duration (minutes)"><input inputMode="numeric" value={f.durationMin} onChange={(e) => setF({ ...f, durationMin: e.target.value })} className={inputCls} /></Field>
            <Field label="Where (video link or address)"><input value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} className={inputCls} /></Field></div>
          <div className="sm:col-span-2"><p className="text-sm font-semibold text-ink">Panel</p><div className="mt-1 flex flex-wrap gap-2">{staff.map((s) => { const on = panel.includes(s.id); return <button key={s.id} type="button" aria-pressed={on} onClick={() => setPanel(on ? panel.filter((x) => x !== s.id) : [...panel, s.id])}
            className={`rounded-full border px-3 py-1 text-sm ${on ? "border-brand-orange bg-brand-orange/[0.12] font-semibold" : "border-ink/15 text-ink/70"}`}>{s.name} <span className="text-ink/50">({s.role})</span></button>; })}</div></div>
        </div>
        <Btn small kind="accent" disabled={busy} onClick={() => run(() => api(`/api/app/recruitment/applications/${d.application.id}/interviews`, { method: "POST", body: { round: f.round, scheduledAt: fromLocal(f.scheduledAt), proposedSlots: lines(f.slots).map((s) => fromLocal(s.replace(" ", "T"))), durationMin: Number(f.durationMin), location: f.location, panel } }), "Invitation sent to the applicant.", reload)}>Send invitation</Btn>
      </details> : <p className="mt-3 text-sm text-ink/60">Shortlist the candidate to invite them to an interview.</p>}
      <Msg text={msg.text} kind={msg.kind} />
    </Card>
  );
}

function HireCard({ d, opts, reload }: { d: Detail; opts: Opts | null; reload: () => void }) {
  const [f, setF] = useState({ jobTitle: d.vacancy?.title ?? "", departmentSlug: "", arrangement: "", startDate: "", accountRole: d.vacancy?.kind === "staff" ? "admin" : "instructor", adminRole: "", reason: "" });
  const { busy, msg, run } = useAction();
  const ready = ["interview_completed", "practical_evaluation", "reference_check", "final_review"].includes(d.application.status);
  if (d.decision) return <Card title="Hiring decision"><p className="text-[0.95rem]">{d.decision.job_title}: <Badge s={d.decision.status === "pending_approval" ? "pending" : d.decision.status} />{d.decision.decision_comment ? ` · ${d.decision.decision_comment}` : ""}</p>
    {d.decision.status === "approved" && <p className="mt-2 text-sm text-ink/70">The staff invitation was sent. The account is created only when the person accepts it.</p>}</Card>;
  if (!ready) return null;
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  return (
    <Card title="Recommend for hire">
      <p className="mb-3 text-sm text-ink/70">The Owner approves every hire. On approval, the person receives the existing staff invitation; no account is created until they accept it.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Job title"><input value={f.jobTitle} onChange={(e) => set("jobTitle")(e.target.value)} className={inputCls} /></Field>
        <Sel label="Department" value={f.departmentSlug} onChange={set("departmentSlug")} blank="None" options={(opts?.departments ?? []).map((x) => [x.slug, x.name])} />
        <Field label="Employment arrangement"><input placeholder="e.g. Part-time contract, remote" value={f.arrangement} onChange={(e) => set("arrangement")(e.target.value)} className={inputCls} /></Field>
        <Field label="Start date"><input type="date" value={f.startDate} onChange={(e) => set("startDate")(e.target.value)} className={inputCls} /></Field>
        <Sel label="Account type" value={f.accountRole} onChange={set("accountRole")} options={[["instructor", "Instructor"], ["admin", "Administrator"]]} />
        {f.accountRole === "admin" && <Sel label="Administrator group" value={f.adminRole} onChange={set("adminRole")} blank="Choose" options={(opts?.adminGroups ?? []).map((g) => [g, g])} />}
        <div className="sm:col-span-2"><Field label="Reason for the recommendation"><textarea rows={2} value={f.reason} onChange={(e) => set("reason")(e.target.value)} className={inputCls} /></Field></div>
      </div>
      <div className="mt-3"><Btn kind="accent" disabled={busy} onClick={() => run(() => api(`/api/app/recruitment/applications/${d.application.id}/hire`, { method: "POST", body: { ...f, departmentSlug: f.departmentSlug || null } }), "Sent to the Owner for approval.", reload)}>Send to the Owner</Btn></div>
      <Msg text={msg.text} kind={msg.kind} />
    </Card>
  );
}

function NotesCard({ d, reload }: { d: Detail; reload: () => void }) {
  const [body, setBody] = useState("");
  const { busy, msg, run } = useAction();
  return (
    <Card title="Internal notes">
      <p className="mb-2 text-sm text-ink/65">Visible to the recruitment team only; never to the applicant or interview panel.</p>
      <ul className="space-y-2 text-sm">{d.notes.map((n) => <li key={n.id} className="rounded-lg bg-ink/[0.03] p-2"><p className="whitespace-pre-line">{n.body}</p><p className="mt-1 text-xs text-ink/55">{n.author_name} · {when(n.created_at)}</p></li>)}</ul>
      <textarea aria-label="New note" rows={2} value={body} onChange={(e) => setBody(e.target.value)} className={inputCls} />
      <div className="mt-2"><Btn small disabled={!body || busy} onClick={() => run(() => api(`/api/app/recruitment/applications/${d.application.id}/notes`, { method: "POST", body: { body } }), "", () => { setBody(""); reload(); })}>Add note</Btn></div>
      <Msg text={msg.text} kind={msg.kind} />
    </Card>
  );
}

function Anonymise({ applicantId, reload }: { applicantId: string; reload: () => void }) {
  const [reason, setReason] = useState("");
  const { busy, msg, run } = useAction();
  return (
    <Card title="Retention: anonymise this applicant">
      <p className="text-sm text-ink/70">Removes personal details, answers, documents and messages for every application by this person. Allowed only once every application is closed or decided. Cannot be undone; needs your authenticator sign-in.</p>
      <div className="mt-2 flex flex-wrap gap-2"><input aria-label="Reason" placeholder="Reason" value={reason} onChange={(e) => setReason(e.target.value)} className={`${inputCls} mt-0 w-80`} />
        <Btn small kind="ghost" disabled={!reason || busy} onClick={() => confirm("Anonymise this applicant permanently?") && run(() => api(`/api/app/recruitment/applicants/${applicantId}/anonymise`, { method: "POST", body: { reason } }), "Anonymised.", reload)}>Anonymise</Btn></div>
      <Msg text={msg.text} kind={msg.kind} />
    </Card>
  );
}

// ================= interviews (panel members, including instructors) =================
type IvDetail = { interview: { id: string; round: string; status: string; scheduled_at: string | null; duration_min: number; location: string | null }; candidate: { name: string | null; ref: string; vacancy: string; experience: string | null; education: string | null; skills: string[]; motivation: string | null; programmes: Record<string, string | number | null>[] };
  assessment: { overall: number | null; competencies: Record<string, number | null>; summary: string | null; strengths: string[]; gaps: string[]; interviewQuestions: string[]; source: string } | null;
  myEvaluation: { scores_json: string; recommendation: string; notes: string | null } | null; criteria: string[] };
export function MyInterviews() {
  const { data } = useLoad<{ interviews: { id: string; round: string; status: string; scheduled_at: string | null; ref: string; full_name: string | null; title: string | null; evaluated: number }[] }>("/api/app/recruitment/my-interviews");
  const [open, setOpen] = useState<string | null>(null);
  if (open) return <InterviewView id={open} onBack={() => setOpen(null)} />;
  return (
    <Card title="Interviews I sit on">
      <p className="mb-3 text-sm text-ink/70">You see the candidate&apos;s application and assessment summary for these interviews only. Rankings and internal notes stay with the recruitment team.</p>
      {data?.interviews.length ? <ul className="divide-y divide-ink/[0.07]">{data.interviews.map((i) => (
        <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><span><b className="text-ink">{i.full_name ?? i.ref}</b> <span className="text-sm text-ink/65">· {i.title ?? "General application"} · {i.round} · {i.scheduled_at ? when(i.scheduled_at) : "time to be agreed"}</span></span>
          <span className="flex items-center gap-2">{i.evaluated ? <Badge s="completed" /> : <Badge s={i.status} />}<Btn small kind="ghost" onClick={() => setOpen(i.id)}>{i.evaluated ? "View" : "Evaluate"}</Btn></span></li>))}</ul> : <Empty>{data ? "You are not on any interview panel." : "Loading…"}</Empty>}
    </Card>
  );
}
function InterviewView({ id, onBack }: { id: string; onBack: () => void }) {
  const { data: d, reload } = useLoad<IvDetail>(`/api/app/recruitment/interviews/${id}`);
  const [scores, setScores] = useState<Record<string, number>>({});
  const [rec, setRec] = useState("");
  const [notes, setNotes] = useState("");
  const { busy, msg, run } = useAction();
  useEffect(() => { if (!d?.myEvaluation) return; const t = setTimeout(() => { setScores(JSON.parse(d.myEvaluation!.scores_json)); setRec(d.myEvaluation!.recommendation); setNotes(d.myEvaluation!.notes ?? ""); }, 0); return () => clearTimeout(t); }, [d]);
  if (!d) return <p role="status">Loading…</p>;
  const c = d.candidate;
  return (
    <div className="space-y-6">
      <button onClick={onBack} className="text-sm font-semibold text-indigo hover:underline">← My interviews</button>
      <Card title={`${c.name ?? c.ref} · ${d.interview.round}`}>
        <p className="text-sm text-ink/70">{c.vacancy} · {d.interview.scheduled_at ? `${when(d.interview.scheduled_at)} (Lagos time), ${d.interview.duration_min} minutes` : "time to be agreed"}{d.interview.location ? ` · ${d.interview.location}` : ""}</p>
        <div className="mt-4 grid gap-4 text-[0.95rem] sm:grid-cols-2">{([["Experience", c.experience], ["Education", c.education], ["Motivation", c.motivation]] as [string, string | null][]).filter(([, v]) => v).map(([k, v]) => <div key={k}><h3 className="font-display font-semibold text-ink">{k}</h3><p className="mt-1 whitespace-pre-line text-ink/80">{v}</p></div>)}
          {!!c.skills.length && <div><h3 className="font-display font-semibold text-ink">Skills</h3><p className="mt-1">{c.skills.join(", ")}</p></div>}
          {!!c.programmes.length && <div><h3 className="font-display font-semibold text-ink">Programmes</h3><p className="mt-1">{c.programmes.map((p) => p.name_snapshot).join(", ")}</p></div>}</div>
        {d.assessment && <div className="mt-5 rounded-xl border border-ink/[0.08] p-4 text-sm"><p><b>Assessment summary</b> ({d.assessment.source === "human" ? "reviewed by a person" : "AI-assisted, advisory"}): overall {pct(d.assessment.overall)}</p>
          {d.assessment.summary && <p className="mt-1 text-ink/80">{d.assessment.summary}</p>}
          {!!d.assessment.interviewQuestions.length && <><p className="mt-2 font-semibold">Suggested questions</p><ul className="list-disc pl-5 text-ink/80">{d.assessment.interviewQuestions.map((q) => <li key={q}>{q}</li>)}</ul></>}</div>}
      </Card>
      <Card title="Your evaluation">
        <p className="mb-3 text-sm text-ink/65">Rate each criterion from 1 (weak) to 5 (excellent), using what you saw in the interview.</p>
        <div className="space-y-3">{d.criteria.map((k) => <fieldset key={k} className="flex flex-wrap items-center gap-3"><legend className="w-full text-sm font-semibold text-ink sm:w-64">{k}</legend>
          {[1, 2, 3, 4, 5].map((n) => <label key={n} className="flex items-center gap-1 text-sm"><input type="radio" name={k} checked={scores[k] === n} onChange={() => setScores({ ...scores, [k]: n })} className="accent-indigo" />{n}</label>)}</fieldset>)}</div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Sel label="Recommendation" value={rec} onChange={setRec} blank="Choose" options={[["progress", "Progress"], ["hold", "Hold"], ["not_progress", "Do not progress"]]} />
          <div className="sm:col-span-2"><Field label="Notes"><textarea rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} /></Field></div>
        </div>
        <div className="mt-3"><Btn kind="accent" disabled={busy || !rec} onClick={() => run(() => api(`/api/app/recruitment/interviews/${id}/evaluation`, { method: "POST", body: { scores, recommendation: rec, notes } }), "Evaluation saved.", reload)}>{d.myEvaluation ? "Update evaluation" : "Submit evaluation"}</Btn></div>
        <Msg text={msg.text} kind={msg.kind} />
      </Card>
    </div>
  );
}

// ================= Owner: access grants, policy, outbox =================
function OwnerSettings() {
  const grants = useLoad<{ grants: { id: string; user_id: string; role: string; reason: string; granted_at: string; full_name: string; email: string; admin_role: string | null }[] }>("/api/app/recruitment/access");
  const opts = useLoad<Opts>("/api/app/recruitment/options");
  const pol = useLoad<{ policy: { includeDrafts: boolean; aiDailyCap: number; assessmentReminders: boolean } }>("/api/app/recruitment/policy");
  const out = useLoad<{ messages: { id: string; kind: string; to_email: string; subject: string; status: string; created_at: string }[] }>("/api/app/recruitment/outbox");
  const [g, setG] = useState({ userId: "", role: "reviewer", reason: "" });
  const [revoke, setRevoke] = useState<Record<string, string>>({});
  const [p, setP] = useState<{ includeDrafts: boolean; aiDailyCap: number; assessmentReminders: boolean } | null>(null);
  const { busy, msg, run } = useAction();
  const policy = p ?? pol.data?.policy ?? null;
  const admins = (opts.data?.staff ?? []).filter((s) => s.role === "admin" && !s.recruitment);
  return (
    <div className="space-y-6">
      <Card title="Recruitment access">
        <p className="mb-3 text-sm text-ink/70">No administrator has recruitment access unless you grant it here, person by person. Managers create vacancies and recommend hires; reviewers review candidates on the vacancies whose team they are on. Granting and revoking needs your authenticator sign-in.</p>
        {grants.data?.grants.length ? <Table head={["Person", "Role", "Reason", "Granted", ""]}>{grants.data.grants.map((x) => (
          <tr key={x.id} className="border-b border-ink/[0.06] last:border-0"><Td className="font-semibold">{x.full_name}<span className="block text-xs font-normal text-ink/60">{x.email}</span></Td><Td>{x.role}</Td><Td className="text-sm">{x.reason}</Td><Td className="text-sm">{day(x.granted_at)}</Td>
            <Td><span className="flex gap-2"><input aria-label="Reason for revoking" placeholder="Reason" value={revoke[x.id] ?? ""} onChange={(e) => setRevoke({ ...revoke, [x.id]: e.target.value })} className={`${inputCls} mt-0 w-36`} />
              <Btn small kind="ghost" disabled={busy || !revoke[x.id]} onClick={() => run(() => api(`/api/app/recruitment/access/${x.id}/revoke`, { method: "POST", body: { reason: revoke[x.id] } }), "Revoked.", () => { grants.reload(); opts.reload(); })}>Revoke</Btn></span></Td></tr>))}</Table> : <Empty>No one has been granted recruitment access.</Empty>}
        <div className="mt-4 grid gap-3 sm:grid-cols-4">
          <Sel label="Administrator" value={g.userId} onChange={(v) => setG({ ...g, userId: v })} blank="Choose" options={admins.map((s) => [s.id, s.name])} />
          <Sel label="Role" value={g.role} onChange={(v) => setG({ ...g, role: v })} options={[["reviewer", "Recruitment reviewer"], ["manager", "Recruitment manager"]]} />
          <div className="sm:col-span-2"><Field label="Reason"><input value={g.reason} onChange={(e) => setG({ ...g, reason: e.target.value })} className={inputCls} /></Field></div>
        </div>
        <div className="mt-3"><Btn disabled={busy || !g.userId || !g.reason} onClick={() => run(() => api("/api/app/recruitment/access", { method: "POST", body: g }), "Granted.", () => { setG({ userId: "", role: "reviewer", reason: "" }); grants.reload(); opts.reload(); })}>Grant access</Btn></div>
      </Card>
      {policy && <Card title="Recruitment settings">
        <div className="space-y-3 text-[0.95rem]">
          <label className="flex gap-2"><input type="checkbox" checked={policy.includeDrafts} onChange={(e) => setP({ ...policy, includeDrafts: e.target.checked })} /> Allow draft (not yet launched) programmes as teaching options, to recruit ahead of launch</label>
          <label className="flex gap-2"><input type="checkbox" checked={policy.assessmentReminders} onChange={(e) => setP({ ...policy, assessmentReminders: e.target.checked })} /> Send one reminder to applicants who have not started their assessment after two days</label>
          <Field label="Daily AI scoring cap (calls per day; 0 switches AI scoring off, so people score every written answer)"><input inputMode="numeric" value={policy.aiDailyCap} onChange={(e) => setP({ ...policy, aiDailyCap: Number(e.target.value) || 0 })} className={`${inputCls} w-40`} /></Field>
        </div>
        <div className="mt-3"><Btn disabled={busy || !p} onClick={() => run(() => api("/api/app/recruitment/policy", { method: "PUT", body: policy }), "Settings saved.", () => { setP(null); pol.reload(); })}>Save settings</Btn></div>
      </Card>}
      <Msg text={msg.text} kind={msg.kind} />
      <Card title="Applicant messages (record)">
        <p className="mb-3 text-sm text-ink/70">Every recruitment email to an applicant is recorded here. Secure sign-in links are removed from the record. Messages are individual; there is no bulk sending.</p>
        {out.data?.messages.length ? <Table head={["When", "To", "Kind", "Subject", "Delivery"]}>{out.data.messages.map((m) => <tr key={m.id} className="border-b border-ink/[0.06] last:border-0"><Td className="text-sm">{when(m.created_at)}</Td><Td className="text-sm">{m.to_email}</Td><Td className="text-sm">{m.kind.replace(/_/g, " ")}</Td><Td>{m.subject}</Td><Td className="text-sm">{m.status === "sent" ? "Sent" : "Not sent (email not configured)"}</Td></tr>)}</Table> : <Empty>No messages yet.</Empty>}
      </Card>
    </div>
  );
}
