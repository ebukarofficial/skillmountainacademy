"use client";
// Prompt 12: the assessment model on the dashboards. Exam calendars (student and instructor), the weighted grade,
// cohort-wide work (created once, issued to every student), the question bank, per-question marking with feedback,
// resits (administrators) and the category weights. Existing UI pieces and colour tokens only.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { api, Badge, Btn, Card, Empty, Field, inputCls, Msg, useAction, useLoad } from "./ui";

export const CATS: [string, string][] = [["weekly_test", "Weekly test"], ["assignment", "Assignment"], ["monthly_exam", "Monthly exam"], ["final_exam", "Final exam"]];
const label = (c: string) => CATS.find(([k]) => k === c)?.[1] ?? c;
type Prog = { slug: string; name: string };

// ---------------- a countdown to a server deadline ----------------
export function Countdown({ until, onEnd }: { until: string; onEnd?: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const ms = Date.parse(until) - now;
  useEffect(() => { if (ms <= 0) onEnd?.(); }, [ms <= 0]); // eslint-disable-line react-hooks/exhaustive-deps
  if (ms <= 0) return <span role="timer" className="font-semibold text-red-700">Time is up</span>;
  const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return <span role="timer" aria-live="off" className={`font-semibold tabular-nums ${ms < 5 * 60_000 ? "text-red-700" : "text-ink"}`}>{h ? `${h}:` : ""}{String(m).padStart(h ? 2 : 1, "0")}:{String(r).padStart(2, "0")} left</span>;
}

// ---------------- calendars ----------------
type ExamItem = { id: string; title: string; categoryLabel: string; category: string; exam: boolean; programmeName: string; opensText: string | null; closesText: string; durationMin: number | null;
  status: string; resit: boolean; score: number | null; maxScore: number; pct: number | null };
function ExamRow({ x }: { x: ExamItem }) {
  return (
    <li className="flex flex-wrap items-start justify-between gap-2 rounded-md border border-ink/10 bg-white p-3 text-[0.95rem]" data-exam-row>
      <span><b>{x.title}</b>{x.resit && " (resit)"}<span className="block text-sm text-ink/70">{x.categoryLabel} · {x.programmeName}</span>
        <span className="block text-sm text-ink/70">{x.opensText ? `Opens ${x.opensText} · ` : ""}closes {x.closesText}{x.durationMin ? ` · ${x.durationMin} min` : ""}</span></span>
      <span className="text-right">{x.pct !== null ? <b data-result>{x.score}/{x.maxScore} ({x.pct}%)</b> : <Badge s={x.status} />}</span>
    </li>
  );
}
export function StudentExams({ compact = false }: { compact?: boolean }) {
  const { data, error } = useLoad<{ upcoming: ExamItem[]; past: ExamItem[] }>("/api/app/student/exams");
  const up = (data?.upcoming ?? []).filter((x) => !compact || x.exam);
  const past = (data?.past ?? []).filter((x) => !compact || x.exam).slice(0, compact ? 5 : 50);
  return (
    <Card title="Exam calendar">
      {error && <Msg text={error} />}
      <h3 className="text-sm font-semibold text-ink/80">Upcoming{compact ? " exams" : " exams and tests"}</h3>
      {up.length ? <ul className="mt-2 space-y-2">{up.map((x) => <ExamRow key={x.id} x={x} />)}</ul> : <Empty>{data ? "Nothing scheduled." : "Loading…"}</Empty>}
      <h3 className="mt-4 text-sm font-semibold text-ink/80">Past{compact ? " exams" : ""} and results</h3>
      {past.length ? <ul className="mt-2 space-y-2">{past.map((x) => <ExamRow key={x.id} x={x} />)}</ul> : <Empty>{data ? "No results yet." : ""}</Empty>}
    </Card>
  );
}
type SetSummary = { setId: string; title: string; categoryLabel: string; programmeName: string; opensText: string | null; closesText: string; durationMin: number | null; state: string; students: number; submitted: number; toMark: number; marked: number; averagePct: number | null };
export function InstructorExams() {
  const { data, error } = useLoad<{ upcoming: SetSummary[]; past: SetSummary[] }>("/api/app/instructor/exams");
  const row = (x: SetSummary) => (
    <li key={x.setId} className="rounded-md border border-ink/10 bg-white p-3 text-[0.95rem]" data-exam-row>
      <div className="flex flex-wrap justify-between gap-2"><b>{x.title}</b><Badge s={x.state} /></div>
      <p className="text-sm text-ink/70">{x.categoryLabel} · {x.programmeName} · {x.opensText ? `opens ${x.opensText}, ` : ""}closes {x.closesText}{x.durationMin ? ` · ${x.durationMin} min` : ""}</p>
      <p className="text-sm">{x.submitted}/{x.students} submitted · {x.marked} marked{x.toMark ? ` · ${x.toMark} to mark` : ""}{x.averagePct !== null ? ` · average ${x.averagePct}%` : ""}</p>
    </li>
  );
  return (
    <Card title="Exams and tests">
      {error && <Msg text={error} />}
      <h3 className="text-sm font-semibold text-ink/80">Upcoming and open</h3>
      {data?.upcoming.length ? <ul className="mt-2 space-y-2">{data.upcoming.map(row)}</ul> : <Empty>{data ? "Nothing scheduled." : "Loading…"}</Empty>}
      <h3 className="mt-4 text-sm font-semibold text-ink/80">Past, with results</h3>
      {data?.past.length ? <ul className="mt-2 space-y-2">{data.past.slice(0, 20).map(row)}</ul> : <Empty>{data ? "None yet." : ""}</Empty>}
    </Card>
  );
}

// ---------------- the weighted grade ----------------
type Summary = { enrolments: { enrolmentId: string; programmeName: string; gradeSoFarPct: number | null; weightCovered: number; categories: { category: string; label: string; weight: number; count: number; averagePct: number | null }[] }[] };
export function GradeSummary({ studentId }: { studentId: string }) {
  const { data, error } = useLoad<Summary>(`/api/app/students/${studentId}/assessment-summary`);
  return (
    <Card title="Course grade so far">
      {error && <Msg text={error} />}
      {data?.enrolments.map((e) => (
        <div key={e.enrolmentId} className="mb-3" data-grade>
          <p className="font-semibold">{e.programmeName}: {e.gradeSoFarPct === null ? "no marked work yet" : <span data-grade-pct>{e.gradeSoFarPct}%</span>}</p>
          <table className="mt-1 w-full text-sm"><thead><tr className="text-left text-ink/70"><th className="py-1">Type</th><th>Weight</th><th>Marked</th><th>Average</th></tr></thead>
            <tbody>{e.categories.map((c) => <tr key={c.category} className="border-t border-ink/10"><td className="py-1">{c.label}</td><td>{c.weight}%</td><td>{c.count}</td><td>{c.averagePct === null ? "–" : `${c.averagePct}%`}</td></tr>)}</tbody></table>
          {e.gradeSoFarPct !== null && e.weightCovered < 100 && <p className="mt-1 text-xs text-ink/70">Worked out from the types marked so far ({e.weightCovered}% of the weighting).</p>}
        </div>
      ))}
      {data && !data.enrolments.length && <Empty>No programmes.</Empty>}
    </Card>
  );
}

// ---------------- per-question marking ----------------
type Q = { type: string; prompt: string; options?: string[]; answer?: number | boolean; accepted?: string[]; points: number };
type MarkRow = { n: number; points: number | null; max: number; auto: boolean; feedback?: string | null };
export function QuizMarker({ quiz, onDone }: { quiz: { id: string; title: string; studentName: string; maxScore: number; questions: Q[]; answers: (string | number | boolean | null)[] | null; marks?: MarkRow[] | null }; onDone: () => void }) {
  const { busy, msg, run } = useAction();
  const start = useMemo(() => quiz.questions.map((q, n) => quiz.marks?.[n] ?? { n, points: null, max: q.points, auto: false }), [quiz]);
  const [marks, setMarks] = useState(start);
  const [fb, setFb] = useState("");
  const shown = (q: Q, a: unknown) => a === null || a === undefined || a === "" ? "(no answer)" : q.type === "mcq" ? q.options?.[Number(a)] ?? String(a) : q.type === "tf" ? (a ? "True" : "False") : String(a);
  return (
    <form className="mt-2 space-y-2" onSubmit={(e) => { e.preventDefault(); run(() => api(`/api/app/quizzes/${quiz.id}/mark`, { method: "POST", body: { marks: marks.map((m) => ({ n: m.n, points: m.points, feedback: m.feedback ?? "" })), feedback: fb } }), "Marked; the student was told.", onDone); }}>
      {quiz.questions.map((q, i) => (
        <fieldset key={i} className="rounded-md border border-ink/10 p-2 text-sm">
          <legend className="px-1 font-semibold">{i + 1}. {q.prompt}</legend>
          <p className="whitespace-pre-wrap">{shown(q, quiz.answers?.[i])}</p>
          {q.type === "mcq" && <p className="text-ink/70">Correct: {q.options?.[q.answer as number]}</p>}
          {q.type === "tf" && <p className="text-ink/70">Correct: {q.answer ? "True" : "False"}</p>}
          {q.type === "short" && !!q.accepted?.length && <p className="text-ink/70">Accepted: {q.accepted.join(" / ")}</p>}
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <label>Mark <input type="number" min={0} max={q.points} required value={marks[i].points ?? ""} aria-label={`Mark for question ${i + 1}`}
              onChange={(e) => setMarks(marks.map((m, k) => k === i ? { ...m, points: e.target.value === "" ? null : Number(e.target.value) } : m))} className="w-20 rounded-lg border border-ink/25 px-2 py-1" /> / {q.points}</label>
            {marks[i].auto && <span className="text-xs text-ink/65">marked automatically</span>}
            <input aria-label={`Feedback on question ${i + 1}`} placeholder="Feedback on this answer (optional)" value={marks[i].feedback ?? ""} onChange={(e) => setMarks(marks.map((m, k) => k === i ? { ...m, feedback: e.target.value } : m))} className="min-w-40 flex-1 rounded-lg border border-ink/25 px-2 py-1" />
          </div>
        </fieldset>
      ))}
      <input aria-label="Overall feedback" placeholder="Overall feedback" value={fb} onChange={(e) => setFb(e.target.value)} className={inputCls} />
      <p className="text-sm">Total: {marks.reduce((n, m) => n + (m.points ?? 0), 0)} / {quiz.maxScore}</p>
      <Btn small type="submit" disabled={busy}>Save marks</Btn>
      <Msg text={msg.text} kind={msg.kind} />
    </form>
  );
}

// ---------------- question bank ----------------
type BankQ = { id: string; type: "mcq" | "tf" | "short"; prompt: string; options: string[] | null; answer: number | boolean | string[]; points: number; tags: string[]; difficulty: string; archived: boolean };
function QuestionForm({ initial, onSave, busy }: { initial?: Partial<BankQ>; onSave: (b: Record<string, unknown>) => void; busy: boolean }) {
  const [type, setType] = useState<"mcq" | "tf" | "short">(initial?.type ?? "mcq");
  return (
    <form className="space-y-2" onSubmit={(e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
      const common = { type, prompt: f.prompt, points: Number(f.points) || 1, difficulty: f.difficulty, tags: f.tags.split(",").map((s) => s.trim()).filter(Boolean) };
      onSave(type === "mcq" ? { ...common, options: f.options.split("\n").map((s) => s.trim()).filter(Boolean), answer: Number(f.answer) - 1 }
        : type === "tf" ? { ...common, answer: f.answer === "true" } : { ...common, accepted: f.accepted.split("\n").map((s) => s.trim()).filter(Boolean) });
    }}>
      <div className="grid gap-2 sm:grid-cols-3">
        <Field label="Type"><select value={type} onChange={(e) => setType(e.target.value as "mcq")} className={inputCls}><option value="mcq">Multiple choice</option><option value="tf">True or false</option><option value="short">Short answer</option></select></Field>
        <Field label="Difficulty"><select name="difficulty" defaultValue={initial?.difficulty ?? "medium"} className={inputCls}><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select></Field>
        <Field label="Points"><input name="points" type="number" min={1} max={100} defaultValue={initial?.points ?? 1} className={inputCls} /></Field>
      </div>
      <Field label="Question"><textarea name="prompt" required rows={2} maxLength={1000} defaultValue={initial?.prompt} className={inputCls} /></Field>
      {type === "mcq" && <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
        <Field label="Options, one per line"><textarea name="options" required rows={4} defaultValue={initial?.options?.join("\n")} className={inputCls} /></Field>
        <Field label="Correct option number"><input name="answer" type="number" min={1} max={6} required defaultValue={typeof initial?.answer === "number" ? initial.answer + 1 : 1} className={inputCls} /></Field></div>}
      {type === "tf" && <Field label="Correct answer"><select name="answer" defaultValue={String(initial?.answer ?? true)} className={inputCls}><option value="true">True</option><option value="false">False</option></select></Field>}
      {type === "short" && <Field label="Accepted answers, one per line (leave empty to mark by hand)"><textarea name="accepted" rows={2} defaultValue={Array.isArray(initial?.answer) ? initial.answer.join("\n") : ""} className={inputCls} /></Field>}
      <Field label="Tags, separated by commas"><input name="tags" defaultValue={initial?.tags?.join(", ")} placeholder="e.g. week 3, html, forms" className={inputCls} /></Field>
      <Btn small type="submit" disabled={busy}>Save question</Btn>
    </form>
  );
}
export function QuestionBank({ programmes }: { programmes: Prog[] }) {
  const [prog, setProg] = useState(programmes[0]?.slug ?? "");
  const [tag, setTag] = useState(""), [diff, setDiff] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const q = useLoad<{ questions: BankQ[]; tags: string[]; counts: Record<string, number> }>(prog ? `/api/app/question-bank?programme=${prog}${tag ? `&tag=${encodeURIComponent(tag)}` : ""}${diff ? `&difficulty=${diff}` : ""}` : null);
  const { busy, msg, run } = useAction();
  if (!programmes.length) return <Card title="Question bank"><Empty>No programmes yet.</Empty></Card>;
  return (
    <Card title="Question bank">
      <div className="flex flex-wrap gap-2">
        <select aria-label="Programme" value={prog} onChange={(e) => setProg(e.target.value)} className={`${inputCls} mt-0 w-auto`}>{programmes.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}</select>
        <select aria-label="Tag" value={tag} onChange={(e) => setTag(e.target.value)} className={`${inputCls} mt-0 w-auto`}><option value="">All tags</option>{q.data?.tags.map((t) => <option key={t}>{t}</option>)}</select>
        <select aria-label="Difficulty" value={diff} onChange={(e) => setDiff(e.target.value)} className={`${inputCls} mt-0 w-auto`}><option value="">Any difficulty</option><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select>
      </div>
      {q.data && <p className="mt-2 text-sm text-ink/70">{q.data.counts.total} questions: {q.data.counts.easy} easy, {q.data.counts.medium} medium, {q.data.counts.hard} hard.</p>}
      <details className="mt-3 rounded-md border border-ink/10 p-3"><summary className="cursor-pointer font-semibold">Add a question</summary>
        <div className="mt-2"><QuestionForm busy={busy} onSave={(b) => run(() => api("/api/app/question-bank", { method: "POST", body: { ...b, programme: prog } }), "Added to the bank.", q.reload)} /></div></details>
      <ul className="mt-3 space-y-2">{q.data?.questions.map((x) => (
        <li key={x.id} className="rounded-md border border-ink/10 bg-white p-3 text-sm" data-bank-question>
          <div className="flex flex-wrap justify-between gap-2"><b>{x.prompt}</b><span className="text-ink/70">{x.type === "mcq" ? "Multiple choice" : x.type === "tf" ? "True/false" : "Short answer"} · {x.difficulty} · {x.points} pt</span></div>
          {x.tags.length > 0 && <p className="text-ink/70">Tags: {x.tags.join(", ")}</p>}
          <div className="mt-1 flex gap-2"><Btn small kind="ghost" onClick={() => setEditing(editing === x.id ? null : x.id)}>{editing === x.id ? "Close" : "Edit"}</Btn>
            <Btn small kind="ghost" disabled={busy} onClick={() => run(() => api(`/api/app/question-bank/${x.id}/archive`, { method: "POST", body: {} }), "Archived (issued papers keep it).", q.reload)}>Archive</Btn></div>
          {editing === x.id && <div className="mt-2"><QuestionForm initial={x} busy={busy} onSave={(b) => run(() => api(`/api/app/question-bank/${x.id}`, { method: "PATCH", body: b }), "Saved. Papers already issued are not changed.", () => { setEditing(null); q.reload(); })} /></div>}
        </li>))}</ul>
      {q.data && !q.data.questions.length && <Empty>No questions match.</Empty>}
      <Msg text={msg.text} kind={msg.kind} />
    </Card>
  );
}

// ---------------- create once, issue to the cohort ----------------
type Student = { id: string; name: string; programme: string };
type Typed = { type: "mcq" | "tf" | "short" | "text"; prompt: string; options: string; answer: string; accepted: string; points: number };
const blank = (): Typed => ({ type: "mcq", prompt: "", options: "", answer: "1", accepted: "", points: 1 });
export function CohortWork({ programmes, students = [], onCreated }: { programmes: Prog[]; students?: Student[]; onCreated?: () => void }) {
  const [prog, setProg] = useState(programmes[0]?.slug ?? "");
  const [cat, setCat] = useState("weekly_test");
  const [form, setForm] = useState<"quiz" | "assignment">("quiz");
  const [who, setWho] = useState<"programme" | "students">("programme");
  const [picked, setPicked] = useState<string[]>([]);
  const [qs, setQs] = useState<Typed[]>([]);
  const [rules, setRules] = useState<{ count: number; points: number; tag: string; difficulty: string; type: string }[]>([]);
  const [bankIds, setBankIds] = useState<string[]>([]);
  const bank = useLoad<{ questions: BankQ[]; tags: string[] }>(prog && form === "quiz" ? `/api/app/question-bank?programme=${prog}` : null);
  const { busy, msg, run } = useAction();
  const mine = students.filter((s) => s.programme === prog);
  const set = (i: number, p: Partial<Typed>) => setQs(qs.map((x, k) => (k === i ? { ...x, ...p } : x)));
  if (!programmes.length) return <Card title="Set work for a whole group"><Empty>You have no programmes yet.</Empty></Card>;
  return (
    <Card title="Set work for a whole group">
      <p className="mb-3 text-sm text-ink/75">Create it once: every active student on the programme (or the students you choose) gets their own copy and an email. Students who join later can be given it from the list below.</p>
      <form className="space-y-3" onSubmit={(e) => {
        e.preventDefault();
        const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
        const questions = qs.map((q) => q.type === "text" ? { type: "text", prompt: q.prompt, points: q.points } : q.type === "mcq" ? { type: "mcq", prompt: q.prompt, options: q.options.split("\n").map((s) => s.trim()).filter(Boolean), answer: Number(q.answer) - 1, points: q.points }
          : q.type === "tf" ? { type: "tf", prompt: q.prompt, answer: q.answer === "true", points: q.points } : { type: "short", prompt: q.prompt, accepted: q.accepted.split("\n").map((s) => s.trim()).filter(Boolean), points: q.points });
        const body = { programme: prog, category: cat, form, title: f.title, instructions: f.instructions, opensDate: f.opensDate, opensTime: f.opensTime, closesDate: f.closesDate, closesTime: f.closesTime,
          durationMin: f.duration ? Number(f.duration) : null, maxScore: f.maxScore ? Number(f.maxScore) : undefined, audience: who, studentIds: picked,
          questions, bankIds, draw: rules.map((r) => ({ count: r.count, points: r.points, tag: r.tag || null, difficulty: r.difficulty || null, type: r.type || null })) };
        run(async () => { const r = await api<{ issued: number }>("/api/app/assessment-sets", { method: "POST", body }); return r; }, "Issued to the students. They have been emailed.", () => { setQs([]); setRules([]); setBankIds([]); onCreated?.(); });
      }}>
        <div className="grid gap-2 sm:grid-cols-3">
          <Field label="Programme"><select value={prog} onChange={(e) => { setProg(e.target.value); setPicked([]); setBankIds([]); }} className={inputCls}>{programmes.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}</select></Field>
          <Field label="Type"><select value={cat} onChange={(e) => { setCat(e.target.value); setForm(e.target.value === "assignment" ? "assignment" : "quiz"); }} className={inputCls}>{CATS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="Format"><select value={form} onChange={(e) => setForm(e.target.value as "quiz")} className={inputCls}><option value="quiz">Questions answered online</option><option value="assignment">Work handed in (text or file)</option></select></Field>
        </div>
        <Field label="Title"><input name="title" required maxLength={200} className={inputCls} /></Field>
        <Field label="Instructions"><textarea name="instructions" rows={3} maxLength={5000} className={inputCls} /></Field>
        <div className="grid gap-2 sm:grid-cols-4">
          <Field label="Opens (date)"><input name="opensDate" type="date" className={inputCls} /></Field>
          <Field label="Time (Lagos)"><input name="opensTime" type="time" className={inputCls} /></Field>
          <Field label="Closes (date)"><input name="closesDate" type="date" required className={inputCls} /></Field>
          <Field label="Time (Lagos)"><input name="closesTime" type="time" className={inputCls} /></Field>
        </div>
        {form === "quiz" ? <Field label={`Time limit in minutes${cat.endsWith("exam") ? "" : " (optional)"}`}><input name="duration" type="number" min={1} max={300} required={cat.endsWith("exam")} className={inputCls} /></Field>
          : <Field label="Maximum score"><input name="maxScore" type="number" min={1} max={1000} defaultValue={100} className={inputCls} /></Field>}
        <fieldset className="rounded-md border border-ink/10 p-3"><legend className="px-1 text-sm font-semibold">Who gets it</legend>
          <label className="mr-4 text-sm"><input type="radio" checked={who === "programme"} onChange={() => setWho("programme")} className="accent-indigo" /> Every active student on the programme{students.length ? " (yours)" : ""}</label>
          <label className="text-sm"><input type="radio" checked={who === "students"} onChange={() => setWho("students")} className="accent-indigo" /> Chosen students</label>
          {who === "students" && (mine.length ? <div className="mt-2 grid gap-1 sm:grid-cols-2">{mine.map((s) => <label key={s.id} className="text-sm"><input type="checkbox" checked={picked.includes(s.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, s.id] : picked.filter((x) => x !== s.id))} className="accent-indigo" /> {s.name}</label>)}</div>
            : <p className="mt-2 text-sm text-ink/70">{students.length ? "No active students on this programme." : "Enter the student list from the programme's records."}</p>)}
        </fieldset>
        {form === "quiz" && <>
          <div className="space-y-2">
            {qs.map((q, i) => (
              <fieldset key={i} className="rounded-md border border-ink/10 p-3"><legend className="px-1 text-sm font-semibold">Question {i + 1}</legend>
                <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
                  <select aria-label="Question type" value={q.type} onChange={(e) => set(i, { type: e.target.value as Typed["type"], answer: e.target.value === "tf" ? "true" : "1" })} className={inputCls}><option value="mcq">Multiple choice</option><option value="tf">True or false</option><option value="short">Short answer</option><option value="text">Written answer (marked by hand)</option></select>
                  <label className="text-sm">Points <input type="number" min={1} max={100} value={q.points} onChange={(e) => set(i, { points: Number(e.target.value) || 1 })} className="w-16 rounded-lg border border-ink/15 px-2" /></label>
                  <Btn small kind="ghost" onClick={() => setQs(qs.filter((_, k) => k !== i))}>Remove</Btn>
                </div>
                <input aria-label="Question" required value={q.prompt} onChange={(e) => set(i, { prompt: e.target.value })} placeholder="Question" className={inputCls} />
                {q.type === "mcq" && <><textarea aria-label="Options, one per line" required rows={3} value={q.options} onChange={(e) => set(i, { options: e.target.value })} placeholder="Options, one per line" className={inputCls} />
                  <label className="text-sm">Correct option number <input type="number" min={1} max={6} value={q.answer} onChange={(e) => set(i, { answer: e.target.value })} className="w-16 rounded-lg border border-ink/15 px-2" /></label></>}
                {q.type === "tf" && <select aria-label="Correct answer" value={q.answer} onChange={(e) => set(i, { answer: e.target.value })} className={inputCls}><option value="true">True</option><option value="false">False</option></select>}
                {q.type === "short" && <textarea aria-label="Accepted answers" rows={2} value={q.accepted} onChange={(e) => set(i, { accepted: e.target.value })} placeholder="Accepted answers, one per line (empty: mark by hand)" className={inputCls} />}
              </fieldset>
            ))}
            <Btn small kind="ghost" onClick={() => setQs([...qs, blank()])}>Add a question</Btn>
          </div>
          {bank.data && <details className="rounded-md border border-ink/10 p-3"><summary className="cursor-pointer text-sm font-semibold">From the question bank ({bank.data.questions.length})</summary>
            <p className="mt-2 text-sm font-semibold">Every student gets these questions</p>
            <div className="max-h-48 overflow-auto">{bank.data.questions.map((b) => <label key={b.id} className="block text-sm"><input type="checkbox" checked={bankIds.includes(b.id)} onChange={(e) => setBankIds(e.target.checked ? [...bankIds, b.id] : bankIds.filter((x) => x !== b.id))} className="accent-indigo" /> {b.prompt} <span className="text-ink/65">({b.difficulty}, {b.points} pt)</span></label>)}</div>
            <p className="mt-3 text-sm font-semibold">Random questions (a different selection for each student)</p>
            {rules.map((r, i) => (
              <div key={i} className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                <input aria-label="How many" type="number" min={1} max={100} value={r.count} onChange={(e) => setRules(rules.map((x, k) => k === i ? { ...x, count: Number(e.target.value) || 1 } : x))} className="w-16 rounded-lg border border-ink/15 px-2" /> questions,
                <select aria-label="Tag" value={r.tag} onChange={(e) => setRules(rules.map((x, k) => k === i ? { ...x, tag: e.target.value } : x))} className="rounded-lg border border-ink/15 px-2"><option value="">any tag</option>{bank.data!.tags.map((t) => <option key={t}>{t}</option>)}</select>
                <select aria-label="Difficulty" value={r.difficulty} onChange={(e) => setRules(rules.map((x, k) => k === i ? { ...x, difficulty: e.target.value } : x))} className="rounded-lg border border-ink/15 px-2"><option value="">any difficulty</option><option value="easy">easy</option><option value="medium">medium</option><option value="hard">hard</option></select>
                <input aria-label="Points each" type="number" min={1} max={100} value={r.points} onChange={(e) => setRules(rules.map((x, k) => k === i ? { ...x, points: Number(e.target.value) || 1 } : x))} className="w-16 rounded-lg border border-ink/15 px-2" /> points each
                <Btn small kind="ghost" onClick={() => setRules(rules.filter((_, k) => k !== i))}>Remove</Btn>
              </div>))}
            <div className="mt-2"><Btn small kind="ghost" onClick={() => setRules([...rules, { count: 5, points: 1, tag: "", difficulty: "", type: "" }])}>Add a random selection</Btn></div>
          </details>}
        </>}
        <Btn type="submit" disabled={busy}>Issue to students</Btn>
        <Msg text={msg.text} kind={msg.kind} />
      </form>
    </Card>
  );
}

// ---------------- sets, papers, resits ----------------
type SetItem = { id: string; title: string; categoryLabel: string; programmeName: string; opensText: string; closesText: string; durationMin: number | null; state: string; form: string; createdBy: string | null;
  stats?: { students: number; submitted: number; marked: number; toMark: number; averagePct: number | null; resits: number } };
type Paper = { id: string; studentName: string; resitOf: string | null; status: string; score: number | null; maxScore: number; pct: number | null };
function SetDetail({ id, admin }: { id: string; admin: boolean }) {
  const d = useLoad<{ papers: Paper[]; notIssued: { studentId: string; studentName: string }[]; set: { state: string; form: string } }>(`/api/app/assessment-sets/${id}`);
  const { busy, msg, run } = useAction();
  const [resit, setResit] = useState<string | null>(null);
  return (
    <div className="mt-2 text-sm">
      <table className="w-full"><thead><tr className="text-left text-ink/70"><th className="py-1">Student</th><th>Status</th><th>Result</th>{admin && <th />}</tr></thead>
        <tbody>{d.data?.papers.map((p) => (
          <tr key={p.id} className="border-t border-ink/10 align-top"><td className="py-1">{p.studentName}{p.resitOf ? " (resit)" : ""}</td><td><Badge s={p.status} /></td><td>{p.pct !== null ? `${p.score}/${p.maxScore} (${p.pct}%)` : "–"}</td>
            {admin && <td>{d.data!.set.form === "quiz" && (p.status === "graded" || p.status === "submitted" || p.status === "missed") && <Btn small kind="ghost" onClick={() => setResit(resit === p.id ? null : p.id)}>Allow a resit</Btn>}
              {resit === p.id && <form className="mt-1 space-y-1" onSubmit={(e) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>; run(() => api(`/api/app/admin/quizzes/${p.id}/resit`, { method: "POST", body: { reason: f.reason, closesDate: f.closesDate, closesTime: f.closesTime } }), "Resit issued; the student was emailed. This is recorded in the audit log.", () => { setResit(null); d.reload(); }); }}>
                <input name="reason" required maxLength={1000} placeholder="Reason (recorded)" aria-label="Reason for the resit" className="w-full rounded-lg border border-ink/25 px-2 py-1" />
                <div className="flex gap-1"><input name="closesDate" type="date" required aria-label="Resit closes (date)" className="rounded-lg border border-ink/25 px-2 py-1" /><input name="closesTime" type="time" aria-label="Resit closes (time)" className="rounded-lg border border-ink/25 px-2 py-1" /></div>
                <Btn small type="submit" disabled={busy}>Issue the resit</Btn></form>}</td>}
          </tr>))}</tbody></table>
      {!!d.data?.notIssued.length && d.data.set.state !== "closed" && <p className="mt-2">{d.data.notIssued.length} student{d.data.notIssued.length > 1 ? "s" : ""} on the programme {d.data.notIssued.length > 1 ? "have" : "has"} not got it yet ({d.data.notIssued.map((s) => s.studentName).join(", ")}). <Btn small kind="ghost" disabled={busy} onClick={() => run(() => api(`/api/app/assessment-sets/${id}/issue`, { method: "POST", body: {} }), "Issued.", d.reload)}>Issue to them</Btn></p>}
      <Msg text={msg.text} kind={msg.kind} />
    </div>
  );
}
export function SetsList({ admin = false, reloadKey = 0 }: { admin?: boolean; reloadKey?: number }) {
  const { data, error, reload } = useLoad<{ sets: SetItem[] }>("/api/app/assessment-sets");
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { if (reloadKey) reload(); }, [reloadKey, reload]);
  return (
    <Card title="Work set for groups">
      {error && <Msg text={error} />}
      <ul className="space-y-2">{data?.sets.map((s) => (
        <li key={s.id} className="rounded-md border border-ink/10 bg-white p-3 text-[0.95rem]" data-set>
          <button className="flex w-full flex-wrap justify-between gap-2 text-left" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)}>
            <span><b>{s.title}</b><span className="block text-sm text-ink/70">{s.categoryLabel} · {s.programmeName} · opens {s.opensText}, closes {s.closesText}{s.durationMin ? ` · ${s.durationMin} min` : ""}{s.createdBy ? ` · by ${s.createdBy}` : ""}</span></span>
            <span className="text-right text-sm"><Badge s={s.state} />{s.stats && <span className="block">{s.stats.submitted}/{s.stats.students} in · {s.stats.marked} marked{s.stats.averagePct !== null ? ` · avg ${s.stats.averagePct}%` : ""}</span>}</span>
          </button>
          {open === s.id && <SetDetail id={s.id} admin={admin} />}
        </li>))}</ul>
      {data && !data.sets.length && <Empty>Nothing set for a group yet.</Empty>}
    </Card>
  );
}

// ---------------- weights (administrators) ----------------
export function WeightsSettings() {
  const { data, reload } = useLoad<{ weights: Record<string, number>; defaults: Record<string, number> }>("/api/app/admin/settings/assessment-weights");
  const [edit, setW] = useState<Record<string, number> | null>(null);
  const { busy, msg, run } = useAction();
  const w = edit ?? data?.weights ?? null; // the saved weights until the administrator changes a value
  const total = w ? Object.values(w).reduce((a, b) => a + b, 0) : 0;
  return (
    <Card title="Assessment weights">
      <p className="mb-2 text-sm text-ink/75">How much each type counts in a student&apos;s course grade. They must total 100.</p>
      {w && <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); run(() => api("/api/app/admin/settings/assessment-weights", { method: "PUT", body: w }), "Saved.", () => { setW(null); reload(); }); }}>
        <div className="grid gap-2 sm:grid-cols-4">{CATS.map(([k, v]) => <Field key={k} label={`${v} (%)`}><input type="number" min={0} max={100} value={w[k]} onChange={(e) => setW({ ...w, [k]: Number(e.target.value) })} className={inputCls} /></Field>)}</div>
        <p className={`text-sm ${total === 100 ? "text-ink/70" : "font-semibold text-red-700"}`}>Total: {total}%</p>
        <div className="flex gap-2"><Btn small type="submit" disabled={busy || total !== 100}>Save weights</Btn>{data && <Btn small kind="ghost" onClick={() => setW(data.defaults)}>Use the defaults (20/30/20/30)</Btn>}</div>
        <Msg text={msg.text} kind={msg.kind} />
      </form>}
    </Card>
  );
}

export const Section = ({ children }: { children: ReactNode }) => <div className="grid gap-6 [&>*]:min-w-0 lg:grid-cols-2">{children}</div>;
export { label as categoryLabel };
