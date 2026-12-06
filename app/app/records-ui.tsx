"use client";
// Prompt 13: grades and records on the dashboards. The student's record (grade summary, progress to completion,
// transcript PDF), the grade book (per programme, CSV export), and for administrators: mark corrections with a reason,
// the internship, the completion check and the grading settings. Existing UI pieces and colour tokens only.
import { useState } from "react";
import { api, Badge, Bar, Btn, Card, Empty, Field, inputCls, Msg, useAction, useLoad } from "./ui";

type Check = { rule: string; label: string; met: boolean; detail: string };
type Result = { id: string; form: "quiz" | "assignment"; title: string; categoryLabel: string; dateText: string; state: string; score: number | null; maxScore: number; pct: number | null; resit: boolean; superseded: boolean; corrected: boolean; feedback: string | null };
export type Rec = {
  enrolmentId: string; programmeName: string; status: string; phase: string | null; completedAt: string | null;
  grade: { pct: number | null; letter: string | null; passed: boolean | null; provisional: boolean; awaitingMarking: number; stillOpen: number; missed: number; passMark: number;
    categories: { category: string; label: string; weight: number; count: number; averagePct: number | null }[] };
  progress: { lessonsDone: number; lessonsTotal: number; lessonsPct: number | null; modules: { title: string; lessons: number; done: number; complete: boolean }[]; modulesComplete: number };
  attendance: { attended: number; missed: number; pct: number | null };
  internship: { months: number; completedAt: string | null; note?: string | null };
  completion: { checks: Check[]; allMet: boolean; recorded: { exceptionReason: string | null; waived: string[] } | null };
  results: Result[];
};
type RecordData = { student: { id: string; fullName: string; studentNo: string | null }; scale: { text: string; passMark: number }; enrolments: Rec[];
  corrections: { id: string; enrolmentId: string; title: string; oldScore: number | null; newScore: number; maxScore: number; reason: string; by: string | null; at: string }[] };

const resultText = (r: Result) => r.state === "marked" ? `${r.score}/${r.maxScore} (${r.pct}%)` : r.state === "missed" ? "Not submitted (0%)" : r.state === "awaiting_marking" ? "Awaiting marking" : "Open";

export function GradeHeadline({ r }: { r: Rec }) {
  const g = r.grade;
  return (
    <div className="flex flex-wrap items-end gap-x-6 gap-y-2" data-final-grade>
      <p><span className="block text-sm text-ink/70">Final grade{g.provisional ? " (provisional)" : ""}</span>
        <b className="font-display text-3xl">{g.pct === null ? "–" : `${g.pct}%`}</b>{g.letter && <b className="ml-2 text-2xl" data-letter>{g.letter}</b>}</p>
      {g.passed !== null && <Badge s={g.passed ? "pass" : "not yet a pass"} />}
      {g.provisional && <p className="text-sm text-ink/70">{[g.stillOpen ? `${g.stillOpen} still open` : "", g.awaitingMarking ? `${g.awaitingMarking} awaiting marking` : ""].filter(Boolean).join(", ")}</p>}
    </div>
  );
}

function Correct({ r, onDone }: { r: Result; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const { busy, msg, run } = useAction();
  if (r.state !== "marked" && r.state !== "awaiting_marking") return null;
  return (
    <>
      <Btn small kind="ghost" onClick={() => setOpen(!open)}>{open ? "Close" : "Correct mark"}</Btn>
      {open && <form className="mt-1 flex flex-wrap gap-1" onSubmit={(e) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
        run(() => api("/api/app/admin/grades/correct", { method: "POST", body: { type: r.form, id: r.id, score: Number(f.score), reason: f.reason } }), "Corrected; recorded with the reason and the student told.", onDone); }}>
        <input name="score" type="number" min={0} max={r.maxScore} required aria-label={`Corrected score for ${r.title}`} placeholder={`/ ${r.maxScore}`} className="w-20 rounded-lg border border-ink/25 px-2 py-1" />
        <input name="reason" required minLength={5} maxLength={1000} aria-label="Reason for the correction" placeholder="Reason (recorded)" className="min-w-40 flex-1 rounded-lg border border-ink/25 px-2 py-1" />
        <Btn small type="submit" disabled={busy}>Save</Btn><Msg text={msg.text} kind={msg.kind} /></form>}
    </>
  );
}

function Completion({ r, onDone }: { r: Rec; onDone: () => void }) {
  const { busy, msg, run } = useAction();
  const [why, setWhy] = useState("");
  const unmet = r.completion.checks.filter((c) => !c.met);
  return (
    <div className="space-y-2" data-completion>
      {r.internship.months > 0 && <div className="flex flex-wrap items-center gap-2 text-sm">
        <span>Internship ({r.internship.months} months): <b>{r.internship.completedAt ? "complete" : "not marked complete"}</b></span>
        {!r.internship.completedAt ? <Btn small kind="ghost" disabled={busy} onClick={() => run(() => api(`/api/app/admin/enrolments/${r.enrolmentId}/internship`, { method: "POST", body: { completed: true } }), "Internship marked complete.", onDone)}>Mark internship complete</Btn>
          : <Btn small kind="ghost" disabled={busy} onClick={() => { const note = window.prompt("Reason for clearing the internship?"); if (note) run(() => api(`/api/app/admin/enrolments/${r.enrolmentId}/internship`, { method: "POST", body: { completed: false, note } }), "Cleared.", onDone); }}>Clear</Btn>}
      </div>}
      {r.status !== "completed" && <>
        {unmet.length > 0 && <Field label="Reason for an exception (needed to complete with rules unmet; recorded)"><input value={why} onChange={(e) => setWhy(e.target.value)} maxLength={1000} className={inputCls} /></Field>}
        <Btn small kind={r.completion.allMet ? "primary" : "ghost"} disabled={busy || (unmet.length > 0 && why.trim().length < 10)}
          onClick={() => run(() => api(`/api/app/admin/enrolments/${r.enrolmentId}`, { method: "PATCH", body: { status: "completed", ...(unmet.length ? { exceptionReason: why } : {}) } }), "Marked completed; the student was told.", onDone)}>
          {r.completion.allMet ? "Mark completed" : "Mark completed with an exception"}</Btn>
      </>}
      {r.completion.recorded?.exceptionReason && <p className="text-sm">Completed with an exception ({r.completion.recorded.waived.join(", ")}): {r.completion.recorded.exceptionReason}</p>}
      <Msg text={msg.text} kind={msg.kind} />
    </div>
  );
}

// One student's academic record, for the student, their instructor or an administrator.
export function RecordView({ studentId, mode }: { studentId: string; mode: "student" | "instructor" | "admin" }) {
  const { data, error, reload } = useLoad<RecordData>(`/api/app/students/${studentId}/record`);
  if (error) return <Card title="Academic record"><Msg text={error} /></Card>;
  if (!data) return <Card title="Academic record"><Empty>Loading…</Empty></Card>;
  return (
    <div className="space-y-6" data-record>
      {data.enrolments.map((r) => (
        <Card key={r.enrolmentId} title={`${r.programmeName}${mode === "student" ? "" : ` · ${data.student.fullName}`}`}
          action={<a href={`/api/app/students/${studentId}/transcript?enrolment=${r.enrolmentId}`} className="text-sm font-semibold text-indigo underline" download>Download transcript (PDF)</a>}>
          <GradeHeadline r={r} />
          <p className="mt-1 text-sm text-ink/70">Grading scale: {data.scale.text}. Pass mark {data.scale.passMark}%. Work not submitted by its closing time counts as 0%.</p>
          <div className="mt-4 grid gap-6 lg:grid-cols-2">
            <div>
              <h3 className="text-sm font-semibold">Progress to completion</h3>
              <div className="mt-2 space-y-2">
                <Bar pct={r.progress.lessonsPct} label={`Lessons: ${r.progress.lessonsDone} of ${r.progress.lessonsTotal} · modules complete: ${r.progress.modulesComplete} of ${r.progress.modules.length}`} />
                <Bar pct={r.attendance.pct} label={`Attendance: ${r.attendance.attended} attended, ${r.attendance.missed} missed`} />
              </div>
              <ul className="mt-3 space-y-1 text-sm">{r.completion.checks.map((c) => <li key={c.rule} className="flex gap-2"><span aria-hidden="true">{c.met ? "✓" : "○"}</span><span><b>{c.label}</b>: {c.detail}</span></li>)}</ul>
              <p className="mt-1 text-sm">Status: <Badge s={r.status} />{r.phase && r.status !== "completed" ? ` · ${r.phase}` : ""}</p>
            </div>
            <div>
              <h3 className="text-sm font-semibold">By type</h3>
              <table className="mt-1 w-full text-sm"><thead><tr className="text-left text-ink/70"><th className="py-1">Type</th><th>Weight</th><th>Counted</th><th>Average</th></tr></thead>
                <tbody>{r.grade.categories.map((c) => <tr key={c.category} className="border-t border-ink/10"><td className="py-1">{c.label}</td><td>{c.weight}%</td><td>{c.count}</td><td>{c.averagePct === null ? "–" : `${c.averagePct}%`}</td></tr>)}</tbody></table>
            </div>
          </div>
          <h3 className="mt-5 text-sm font-semibold">Assessment results</h3>
          {r.results.length ? <div className="relative -mx-2 overflow-x-auto"><table className="w-full min-w-[34rem] text-left text-sm">
            <thead><tr className="border-b border-ink/10 text-ink/70"><th className="px-2 py-1">Due</th><th className="px-2">Title</th><th className="px-2">Type</th><th className="px-2">Result</th>{mode === "admin" && <th />}</tr></thead>
            <tbody>{r.results.map((x) => <tr key={x.id} className={`border-b border-ink/[0.06] align-top ${x.superseded ? "text-ink/70" : ""}`} data-result-row>
              <td className="px-2 py-1.5">{x.dateText.replace(/ \(Lagos time\)$/, "")}</td><td className="px-2">{x.title}{x.resit ? " (resit)" : ""}{x.superseded ? " (replaced)" : ""}{x.corrected ? " *" : ""}</td>
              <td className="px-2">{x.categoryLabel}</td><td className="px-2">{resultText(x)}</td>{mode === "admin" && <td className="px-2"><Correct r={x} onDone={reload} /></td>}</tr>)}</tbody></table></div>
            : <Empty>No assessments yet.</Empty>}
          {r.results.some((x) => x.corrected) && <p className="mt-1 text-xs text-ink/70">* Mark corrected after it was first given.</p>}
          {mode === "admin" && <div className="mt-5 border-t border-ink/10 pt-4"><h3 className="mb-2 text-sm font-semibold">Completion</h3><Completion r={r} onDone={reload} /></div>}
        </Card>
      ))}
      {!data.enrolments.length && <Card title="Academic record"><Empty>No programmes.</Empty></Card>}
      {mode !== "student" && data.corrections.length > 0 && <Card title="Mark corrections">
        <ul className="space-y-1 text-sm">{data.corrections.map((x) => <li key={x.id}><b>{x.title}</b>: {x.oldScore ?? "none"} → {x.newScore}/{x.maxScore} · {x.reason} · {x.by ?? ""} · {new Date(x.at).toLocaleDateString("en-GB", { timeZone: "Africa/Lagos" })}</li>)}</ul></Card>}
    </div>
  );
}

// ---------------- the grade book ----------------
type Row = { enrolmentId: string; studentId: string; studentName: string; studentNo: string | null; programme: string; programmeName: string; status: string; instructorName: string | null;
  categories: Record<string, number | null>; finalPct: number | null; letter: string | null; passed: boolean | null; provisional: boolean; awaitingMarking: number; missed: number; attendancePct: number | null };
const pc = (n: number | null) => (n === null ? "–" : `${n}%`);
export function GradeBook({ programmes, mode }: { programmes: { slug: string; name: string }[]; mode: "instructor" | "admin" }) {
  const [prog, setProg] = useState(mode === "admin" ? programmes[0]?.slug ?? "" : "");
  const [open, setOpen] = useState<string | null>(null);
  const q = `${prog ? `?programme=${prog}` : ""}`;
  const { data, error } = useLoad<{ rows: Row[]; scaleText: string }>(`/api/app/gradebook${q}`);
  return (
    <div className="space-y-6">
      <Card title="Grade book" action={<div className="flex flex-wrap items-center gap-2">
        <select aria-label="Programme" value={prog} onChange={(e) => { setProg(e.target.value); setOpen(null); }} className={`${inputCls} mt-0 w-auto`}>
          {mode === "instructor" && <option value="">All my programmes</option>}{programmes.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}</select>
        <a href={`/api/app/gradebook.csv${q}`} download className="text-sm font-semibold text-indigo underline">Export CSV</a></div>}>
        {error && <Msg text={error} />}
        {data && <p className="mb-2 text-sm text-ink/70">Scale: {data.scaleText}. Final grade counts work not submitted by its closing time as 0%; provisional while work is open or awaiting marking.</p>}
        {data?.rows.length ? <div className="relative -mx-2 overflow-x-auto"><table className="w-full min-w-[48rem] text-left text-sm" data-gradebook>
          <thead><tr className="border-b border-ink/10 text-ink/70"><th className="px-2 py-2">Student</th><th className="px-2">Programme</th><th className="px-2">Tests</th><th className="px-2">Assignments</th><th className="px-2">Monthly</th><th className="px-2">Final exam</th><th className="px-2">Final grade</th><th className="px-2">Attendance</th><th /></tr></thead>
          <tbody>{data.rows.map((r) => <tr key={r.enrolmentId} className="border-b border-ink/[0.06]">
            <td className="px-2 py-2 font-semibold">{r.studentName}</td><td className="px-2">{r.programmeName}</td>
            <td className="px-2">{pc(r.categories.weekly_test)}</td><td className="px-2">{pc(r.categories.assignment)}</td><td className="px-2">{pc(r.categories.monthly_exam)}</td><td className="px-2">{pc(r.categories.final_exam)}</td>
            <td className="px-2"><b>{pc(r.finalPct)}</b>{r.letter ? ` ${r.letter}` : ""}{r.provisional ? " (prov.)" : ""}</td><td className="px-2">{pc(r.attendancePct)}</td>
            <td className="px-2"><Btn small kind="ghost" onClick={() => setOpen(open === r.studentId ? null : r.studentId)}>{open === r.studentId ? "Close" : "Record"}</Btn></td></tr>)}</tbody></table></div>
          : <Empty>{data ? "No students." : "Loading…"}</Empty>}
      </Card>
      {open && <RecordView studentId={open} mode={mode} />}
    </div>
  );
}

// ---------------- settings (administrators) ----------------
export function GradingSettings() {
  const { data, reload } = useLoad<{ scale: { bands: { letter: string; min: number }[]; passMark: number }; completion: { minGrade: number; minAttendance: number; internship: boolean; feesPaid: boolean }; defaults: { scale: unknown; completion: unknown } }>("/api/app/admin/settings/grading");
  const [edit, setEdit] = useState<{ bands: { letter: string; min: number }[]; passMark: number; minGrade: number; minAttendance: number; internship: boolean; feesPaid: boolean } | null>(null);
  const { busy, msg, run } = useAction();
  const v = edit ?? (data ? { ...data.scale, ...data.completion } : null);
  if (!v) return <Card title="Grading scale and completion rules"><Empty>Loading…</Empty></Card>;
  const set = (p: Partial<typeof v>) => setEdit({ ...v, ...p });
  return (
    <Card title="Grading scale and completion rules">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => api("/api/app/admin/settings/grading", { method: "PUT", body: { scale: { bands: v.bands, passMark: v.passMark }, completion: { minGrade: v.minGrade, minAttendance: v.minAttendance, internship: v.internship, feesPaid: v.feesPaid } } }), "Saved.", () => { setEdit(null); reload(); }); }}>
        <p className="text-sm text-ink/75">Each grade starts at its lowest mark (highest grade first; the last starts at 0).</p>
        <div className="flex flex-wrap gap-2">{v.bands.map((b, i) => <label key={i} className="text-sm">{b.letter} from <input type="number" min={0} max={100} value={b.min} aria-label={`Lowest mark for ${b.letter}`}
          onChange={(e) => set({ bands: v.bands.map((x, k) => k === i ? { ...x, min: Number(e.target.value) } : x) })} className="w-16 rounded-lg border border-ink/25 px-2 py-1" /></label>)}</div>
        <div className="grid gap-2 sm:grid-cols-3">
          <Field label="Pass mark (%)"><input type="number" min={1} max={100} value={v.passMark} onChange={(e) => set({ passMark: Number(e.target.value) })} className={inputCls} /></Field>
          <Field label="Completion: final grade at least (%)"><input type="number" min={0} max={100} value={v.minGrade} onChange={(e) => set({ minGrade: Number(e.target.value) })} className={inputCls} /></Field>
          <Field label="Completion: attendance at least (%)"><input type="number" min={0} max={100} value={v.minAttendance} onChange={(e) => set({ minAttendance: Number(e.target.value) })} className={inputCls} /></Field>
        </div>
        <label className="mr-4 text-sm"><input type="checkbox" checked={v.internship} onChange={(e) => set({ internship: e.target.checked })} className="accent-indigo" /> Internship must be marked complete</label>
        <label className="text-sm"><input type="checkbox" checked={v.feesPaid} onChange={(e) => set({ feesPaid: e.target.checked })} className="accent-indigo" /> Fees must be fully paid</label>
        <div><Btn small type="submit" disabled={busy}>Save</Btn></div>
        <Msg text={msg.text} kind={msg.kind} />
      </form>
    </Card>
  );
}

// Compact: the final grade per programme with the transcript link (student Assessments page).
export function GradeCards({ studentId, onOpen }: { studentId: string; onOpen?: () => void }) {
  const { data, error } = useLoad<RecordData>(`/api/app/students/${studentId}/record`);
  return (
    <Card title="Final grade" action={onOpen ? <button onClick={onOpen} className="text-sm font-semibold text-indigo hover:underline">Full record</button> : undefined}>
      {error && <Msg text={error} />}
      {data?.enrolments.map((r) => <div key={r.enrolmentId} className="mb-3"><p className="text-sm font-semibold">{r.programmeName}</p><GradeHeadline r={r} />
        <a href={`/api/app/students/${studentId}/transcript?enrolment=${r.enrolmentId}`} download className="text-sm font-semibold text-indigo underline">Download transcript (PDF)</a></div>)}
      {data && !data.enrolments.length && <Empty>No programmes.</Empty>}
      {data && <p className="text-xs text-ink/70">Scale: {data.scale.text}.</p>}
    </Card>
  );
}
