"use client";
// Prompt 11: session notes (instructor, per class and per student; read-only shared summaries for the student), the
// instructor's email to a student or to all their students, and the Academy holidays (admin). Existing tokens only.
import { useState } from "react";
import { api, Btn, Card, Empty, Field, inputCls, Msg, useAction, useLoad, useNow, when } from "./ui";

type Note = { sessionId: string; lagosTime: string; programmeName: string; instructorName: string | null; studentName?: string; notes?: string | null; summary: string | null;
  shared?: boolean; sharedAt: string | null; outcomeNote?: string | null; status?: string; updatedAt?: string };

// The notes card on the instructor's teaching screen for one class.
export function SessionNotes({ sessionId, started, rescheduled }: { sessionId: string; started: boolean; rescheduled: boolean }) {
  const d = useLoad<{ session: { outcomeNote: string | null }; note: { notes: string | null; summary: string | null; shared: boolean; sharedAt: string | null; updatedAt: string } | null }>(`/api/app/instructor/sessions/${sessionId}/notes`);
  const { busy, msg, run } = useAction();
  const [draft, setDraft] = useState<{ notes: string; summary: string; share: boolean } | null>(null);
  const v = draft ?? { notes: d.data?.note?.notes ?? "", summary: d.data?.note?.summary ?? "", share: !!d.data?.note?.shared };
  const set = (p: Partial<typeof v>) => setDraft({ ...v, ...p });
  if (rescheduled) return null;
  return (
    <Card title="Session notes">
      {d.error && <Msg text={d.error} />}
      {!started ? <Empty>You can write notes once the class has started.</Empty> : (
        <form onSubmit={(e) => { e.preventDefault(); run(() => api(`/api/app/instructor/sessions/${sessionId}/notes`, { method: "PUT", body: { notes: v.notes, summary: v.summary, share: v.share } }),
          v.share ? "Saved. The student can read the summary." : "Notes saved.", () => { setDraft(null); d.reload(); }); }}>
          {d.data?.session.outcomeNote && <p className="mb-3 text-sm text-ink/70">Attendance note: {d.data.session.outcomeNote}</p>}
          <Field label="Private notes (teaching staff only)"><textarea rows={4} maxLength={5000} value={v.notes} onChange={(e) => set({ notes: e.target.value })} className={inputCls} /></Field>
          <Field label="Summary for the student"><textarea rows={3} maxLength={2000} value={v.summary} onChange={(e) => set({ summary: e.target.value })} className={inputCls} placeholder="What you covered, what to practise before the next class." /></Field>
          <label className="mt-3 flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={v.share} onChange={(e) => set({ share: e.target.checked })} /> Share the summary with the student</label>
          <p className="mt-1 text-sm text-ink/65">The student never sees your private notes. They see the summary only while it is shared.</p>
          <div className="mt-3 flex items-center gap-3"><Btn small type="submit" disabled={busy || (v.share && !v.summary.trim())}>Save notes</Btn>
            {d.data?.note && <span className="text-sm text-ink/65">Last saved {when(d.data.note.updatedAt)}{d.data.note.shared && d.data.note.sharedAt ? ` · shared ${when(d.data.note.sharedAt)}` : ""}</span>}</div>
          <Msg text={msg.text} kind={msg.kind} />
        </form>
      )}
    </Card>
  );
}

// Every note on one student's classes (the instructor's per-student view).
export function StudentNotes({ studentId }: { studentId: string }) {
  const d = useLoad<{ notes: Note[] }>(`/api/app/instructor/students/${studentId}/notes`);
  return (
    <Card title="Notes on earlier classes">
      {d.error && <Msg text={d.error} />}
      {d.data && !d.data.notes.length && <Empty>No notes yet for this student.</Empty>}
      <ul className="max-h-[28rem] divide-y divide-ink/10 overflow-y-auto text-[0.95rem]">
        {d.data?.notes.map((n) => (
          <li key={n.sessionId} className="py-3">
            <p className="font-semibold">{n.lagosTime} <span className="font-normal text-ink/65">· {n.programmeName}{n.instructorName ? ` · ${n.instructorName}` : ""}</span></p>
            {n.notes && <p className="mt-1 whitespace-pre-line">{n.notes}</p>}
            {n.summary && <p className="mt-1 whitespace-pre-line text-ink/75"><b className="font-semibold">Summary{n.shared ? " (shared)" : " (not shared)"}:</b> {n.summary}</p>}
          </li>
        ))}
      </ul>
    </Card>
  );
}

// The student's read-only class summaries.
export function ClassSummaries() {
  const d = useLoad<{ summaries: Note[] }>("/api/app/student/session-summaries");
  if (d.error) return <Msg text={d.error} />;
  return (
    <Card title="Class summaries from your instructor">
      {d.data && !d.data.summaries.length && <Empty>Your instructor has not shared a class summary yet.</Empty>}
      <ul className="divide-y divide-ink/10 text-[0.95rem]">
        {d.data?.summaries.map((n) => (
          <li key={n.sessionId} className="py-3"><p className="font-semibold">{n.lagosTime} <span className="font-normal text-ink/65">· {n.programmeName}{n.instructorName ? ` · ${n.instructorName}` : ""}</span></p>
            <p className="mt-1 whitespace-pre-line">{n.summary}</p></li>
        ))}
      </ul>
    </Card>
  );
}

// The instructor's email to one student or to all their students.
export function EmailStudents() {
  const d = useLoad<{ students: { id: string; fullName: string; programmeName: string }[]; sent: { id: string; studentName: string; subject: string | null; outcome: string; at: string }[]; limits: { perHour: number; perDay: number } }>("/api/app/instructor/email");
  const { busy, msg, run } = useAction();
  const [to, setTo] = useState("all");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const n = to === "all" ? d.data?.students.length ?? 0 : 1;
  return (
    <Card title="Email your students">
      <p className="text-sm text-ink/70">Sent from the Academy&rsquo;s address. Students are asked to reply in Messages. Every email is recorded in the student&rsquo;s contact history.{d.data ? ` Up to ${d.data.limits.perHour} sends an hour and ${d.data.limits.perDay} a day.` : ""}</p>
      {d.error && <Msg text={d.error} />}
      {d.data && !d.data.students.length ? <Empty>You have no current students to email.</Empty> : (
        <form className="mt-3" onSubmit={(e) => { e.preventDefault(); if (to === "all" && !confirm(`Send this email to all ${n} of your students?`)) return;
          run(() => api("/api/app/instructor/email", { method: "POST", body: { to, subject, body } }), `Sent to ${n} student${n === 1 ? "" : "s"}.`, () => { setSubject(""); setBody(""); d.reload(); }); }}>
          <Field label="To"><select value={to} onChange={(e) => setTo(e.target.value)} className={inputCls}>
            <option value="all">All my students ({d.data?.students.length ?? 0})</option>
            {d.data?.students.map((s) => <option key={s.id} value={s.id}>{s.fullName} · {s.programmeName}</option>)}
          </select></Field>
          <Field label="Subject"><input required maxLength={160} value={subject} onChange={(e) => setSubject(e.target.value)} className={inputCls} /></Field>
          <Field label="Message"><textarea required rows={6} maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} className={inputCls} /></Field>
          <div className="mt-3"><Btn small type="submit" disabled={busy || !subject.trim() || !body.trim()}>Send email</Btn></div>
          <Msg text={msg.text} kind={msg.kind} />
        </form>
      )}
      {!!d.data?.sent.length && (
        <div className="mt-5"><p className="text-sm font-semibold">Recently sent</p>
          <ul className="mt-1 divide-y divide-ink/10 text-sm">{d.data.sent.slice(0, 10).map((s) => <li key={s.id} className="flex justify-between gap-3 py-2"><span><b className="font-semibold">{s.studentName}</b> · {s.subject}</span><span className="text-ink/65">{s.outcome === "sent" ? when(s.at) : "Not sent"}</span></li>)}</ul></div>
      )}
    </Card>
  );
}

// Admin: Academy holidays.
export function HolidaysAdmin() {
  const d = useLoad<{ holidays: { date: string; name: string; cancelled: number }[] }>("/api/app/admin/holidays");
  const { busy, msg, run } = useAction();
  const [date, setDate] = useState("");
  const [name, setName] = useState("");
  return (
    <Card title="Academy holidays">
      <p className="text-sm text-ink/70">No class runs on a holiday. Adding one cancels that day&rsquo;s classes and emails each student and instructor affected; the weekly timetables stay the same. Removing a future holiday brings the classes back and tells them.</p>
      <form className="mt-3 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); if (!confirm(`Make ${date} a holiday? That day's classes will be cancelled and everyone affected emailed.`)) return;
        run(() => api("/api/app/admin/holidays", { method: "POST", body: { date, name } }), "Holiday added; the classes are cancelled and people told.", () => { setDate(""); setName(""); d.reload(); }); }}>
        <label className="text-sm font-semibold">Date (Lagos)<input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></label>
        <label className="text-sm font-semibold">Name<input required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="Christmas Day" className={inputCls} /></label>
        <Btn small type="submit" disabled={busy || !date || !name.trim()}>Add holiday</Btn>
      </form>
      <Msg text={msg.text} kind={msg.kind} />
      {d.data && !d.data.holidays.length && <Empty>No holidays set.</Empty>}
      <ul className="mt-3 divide-y divide-ink/10 text-[0.95rem]">{d.data?.holidays.map((h) => (
        <li key={h.date} className="flex flex-wrap items-center justify-between gap-3 py-2"><span><b className="font-semibold">{h.date}</b> · {h.name} <span className="text-sm text-ink/65">({h.cancelled} class{h.cancelled === 1 ? "" : "es"} cancelled)</span></span>
          <Btn small kind="ghost" disabled={busy} onClick={() => { if (confirm(`Remove ${h.name}? Its classes will go ahead and people will be told.`)) run(() => api(`/api/app/admin/holidays/${h.date}`, { method: "DELETE" }), "Holiday removed; the classes are back.", d.reload); }}>Remove</Btn></li>
      ))}</ul>
    </Card>
  );
}

// Admin: one enrolment's upcoming classes, with Move, Cancel and Add an extra class. The weekly timetable never changes
// here; the student and the instructor are emailed about every change.
export function EnrolmentClasses({ enrolmentId, studentId }: { enrolmentId: string; studentId: string }) {
  const now = useNow();
  const day = (n: number) => new Date(now + 3600_000 + n * 86400_000).toISOString().slice(0, 10);
  const d = useLoad<{ sessions: { id: string; enrolmentId: string; lagosTime: string; durationMin: number; status: string; meetStatus: string }[] }>(now ? `/api/app/admin/sessions?studentId=${studentId}&from=${day(0)}&to=${day(28)}&status=scheduled` : null);
  const { busy, msg, run } = useAction();
  const list = (d.data?.sessions ?? []).filter((s) => s.enrolmentId === enrolmentId);
  const ask = (label: string) => { const v = prompt(label); return v === null ? null : v.trim(); };
  return (
    <div className="space-y-2">
      <p className="text-sm font-bold">Upcoming classes (next 4 weeks)</p>
      {d.data && !list.length && <Empty>No scheduled classes.</Empty>}
      <ul className="divide-y divide-ink/10 text-sm">{list.map((s) => (
        <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span>{s.lagosTime} · {s.durationMin} min{s.meetStatus === "pending" ? " · Meet link needed" : ""}</span>
          <span className="flex gap-2">
            <Btn small kind="ghost" disabled={busy} onClick={() => { const date = ask("New date (YYYY-MM-DD, Lagos):"); if (!date) return; const startTime = ask("New start time (HH:MM, Lagos):"); if (!startTime) return; const reason = ask("Reason (optional):") ?? "";
              run(() => api(`/api/app/admin/sessions/${s.id}/reschedule`, { method: "POST", body: { date, startTime, reason } }), "Class moved; the student and instructor were emailed.", d.reload); }}>Move</Btn>
            <Btn small kind="ghost" disabled={busy} onClick={() => { const reason = ask("Reason for cancelling (the student sees it):"); if (!reason) return;
              run(() => api(`/api/app/admin/sessions/${s.id}/cancel`, { method: "POST", body: { reason } }), "Class cancelled; the student and instructor were emailed.", d.reload); }}>Cancel</Btn>
          </span></li>
      ))}</ul>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(ev) => { ev.preventDefault(); const f = Object.fromEntries(new FormData(ev.currentTarget)) as Record<string, string>;
        run(() => api("/api/app/admin/sessions", { method: "POST", body: { enrolmentId, date: f.date, startTime: f.startTime, durationMin: Number(f.durationMin) } }), "Extra class added; the student and instructor were emailed.", d.reload); }}>
        <input name="date" type="date" required aria-label="Extra class date" className={`${inputCls} mt-0 w-auto`} />
        <input name="startTime" type="time" required aria-label="Extra class start time (Lagos)" className={`${inputCls} mt-0 w-auto`} />
        <select name="durationMin" aria-label="Length" className={`${inputCls} mt-0 w-auto`}><option value={45}>45 min</option><option value={60}>60 min</option></select>
        <Btn small type="submit" disabled={busy}>Add extra class</Btn>
      </form>
      <Msg text={msg.text} kind={msg.kind} />
    </div>
  );
}
