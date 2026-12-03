"use client";
// The student's Revision Assistant (Stage 1 dashboard brief). It talks only to the existing server endpoint
// /api/app/student/assistant (Workers AI on the server; no key or model is ever in the browser). The server keeps it to
// the student's own programme and approved materials, applies the daily and per-minute limits, and the assistant cannot
// change any record. Every answer is labelled as AI study guidance, never as an instructor's assessment.
import { useEffect, useRef, useState } from "react";
import { Icon } from "./shell";
import { api, Btn, Empty, Msg, useAction, useLoad } from "./ui";

type Mode = "ask" | "simplify" | "quiz" | "feedback" | "practice" | "review";
const MODES: { id: Mode; label: string; icon: string; hint: string; starters: string[] }[] = [
  { id: "ask", label: "Ask a question", icon: "chat", hint: "Ask anything about your programme or a lesson", starters: ["What are the key ideas in my current module?", "How does this topic connect to real jobs?"] },
  { id: "simplify", label: "Explain simply", icon: "spark", hint: "Name a topic you want explained in simpler words", starters: ["Explain the last lesson as if I am new to it", "What does this term mean, in plain words?"] },
  { id: "quiz", label: "Quiz me", icon: "check", hint: "Name a topic for a short practice quiz", starters: ["Give me a 5-question practice quiz on my current module", "Quiz me on the basics I should know by now"] },
  { id: "feedback", label: "Check my answer", icon: "clipboard", hint: "Paste a practice question and your answer for feedback", starters: ["Question: … My answer: …"] },
  { id: "practice", label: "Examples & exercises", icon: "play", hint: "Name a topic for a worked example and exercises", starters: ["Show me a worked example and one exercise", "Give me a small hands-on task for this week"] },
  { id: "review", label: "Review weak areas", icon: "chart", hint: "Tell the assistant what you found difficult", starters: ["Help me revise the areas I struggled with", "Make me a short revision plan for this week"] },
];
type Lesson = { id: string; title: string };
type Module = { id: string; title: string; lessons: Lesson[] };
type History = { available: boolean; history: { role: string; content: string }[]; remainingToday: number; dailyLimit?: number };

export function RevisionAssistant({ enrolled, programmeName, modules }: { enrolled: boolean; programmeName: string | null; modules: Module[] }) {
  const { data, error, reload } = useLoad<History>("/api/app/student/assistant");
  const [mode, setMode] = useState<Mode>("ask");
  const [lessonId, setLessonId] = useState("");
  const [q, setQ] = useState("");
  const [sources, setSources] = useState<{ title: string }[]>([]);
  const { busy, msg, run } = useAction();
  const end = useRef<HTMLLIElement>(null);
  const m = MODES.find((x) => x.id === mode)!;
  const limit = data?.dailyLimit ?? 20;
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [data, busy]);
  const send = () => {
    const message = q.trim();
    if (!message || busy) return;
    run(async () => {
      const r = await api<{ sources: { title: string }[] }>("/api/app/student/assistant", { method: "POST", body: { message, mode, ...(lessonId ? { lessonId } : {}) } });
      setSources(r.sources);
    }, "", () => { setQ(""); reload(); });
  };

  const header = (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="flex items-center gap-2.5 font-display text-2xl font-semibold tracking-tight text-ink sm:text-[1.75rem]">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-orange text-ink"><Icon name="spark" className="h-5 w-5" /></span>Revision Assistant
        </h1>
        <p className="mt-2 max-w-2xl text-[0.95rem] text-ink/70">Revise {programmeName ?? "your programme"} at your own pace: explanations, practice quizzes, feedback on practice answers and examples. It supports your instructor; it does not replace them.</p>
      </div>
      {data?.available && <div className="rounded-xl border border-ink/[0.08] bg-white px-4 py-2.5 text-sm shadow-sm shadow-ink/[0.03]">
        <span className="block font-display text-lg font-semibold tabular-nums text-ink">{data.remainingToday}<span className="text-sm font-medium text-ink/60"> / {limit}</span></span>
        <span className="text-ink/65">questions left today</span>
      </div>}
    </div>
  );

  if (!enrolled) return <>{header}<section className="rounded-2xl border border-ink/[0.07] bg-white p-6"><Empty>The Revision Assistant becomes available once you are enrolled on a programme.</Empty></section></>;
  if (error) return <>{header}<section className="rounded-2xl border border-ink/[0.07] bg-white p-6"><p role="alert" className="text-brand-red">{error}</p></section></>;
  if (data && !data.available) return <>{header}<section className="rounded-2xl border border-ink/[0.07] bg-white p-6" data-assistant-off><Empty>The Revision Assistant is not switched on yet. Your instructor can help with revision in the meantime.</Empty></section></>;

  return (
    <>
      {header}
      <div className="grid gap-6 [&>*]:min-w-0 lg:grid-cols-[18rem_1fr]">
        <aside className="order-2 space-y-4 lg:order-1">
          <section className="hidden rounded-2xl border border-ink/[0.07] bg-white p-4 shadow-sm shadow-ink/[0.03] lg:block">
            <h2 className="mb-3 flex items-center gap-2 font-display font-semibold text-ink"><span className="h-4 w-1 rounded-full bg-brand-orange" aria-hidden="true" />How can it help?</h2>
            <div className="grid grid-cols-1 gap-2" role="radiogroup" aria-label="Revision mode">
              {MODES.map((x) => (
                <button key={x.id} role="radio" aria-checked={mode === x.id} onClick={() => setMode(x.id)}
                  className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-sm font-semibold transition ${mode === x.id ? "border-brand-orange bg-brand-orange/[0.1] text-ink" : "border-ink/[0.08] text-ink/75 hover:border-brand-orange/50 hover:text-ink"}`}>
                  <Icon name={x.icon} className={`h-4 w-4 shrink-0 ${mode === x.id ? "text-brand-orange" : "text-ink/45"}`} />{x.label}
                </button>
              ))}
            </div>
          </section>
          <section className="hidden rounded-2xl border border-ink/[0.07] bg-white p-4 shadow-sm shadow-ink/[0.03] lg:block">
            <label htmlFor="focus" className="mb-2 block font-display font-semibold text-ink">Lesson to revise</label>
            <select id="focus" value={lessonId} onChange={(e) => setLessonId(e.target.value)} className="w-full rounded-lg border border-ink/20 bg-white px-3 py-2 text-sm">
              <option value="">Whole programme</option>
              {modules.map((mo) => <optgroup key={mo.id} label={mo.title}>{mo.lessons.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}</optgroup>)}
            </select>
            {!modules.length && <p className="mt-2 text-xs text-ink/60">Lessons appear here when your instructor publishes them.</p>}
          </section>
          <p className="rounded-xl border border-indigo/15 bg-indigo/[0.04] p-3 text-xs leading-relaxed text-ink/75">
            <b className="text-indigo">AI study guidance only.</b> Answers are not an instructor&apos;s assessment and never change your grades, attendance, payments or results. It uses only your programme and approved materials.
          </p>
        </aside>

        <section className="order-1 flex min-h-[32rem] flex-col rounded-2xl lg:order-2 border border-ink/[0.07] bg-white shadow-sm shadow-ink/[0.03]" aria-label="Conversation">
          <ul className="flex-1 space-y-4 overflow-auto bg-ink/[0.03] p-4 sm:p-5" aria-live="polite" style={{ maxHeight: "36rem" }}>
            {data?.history.map((x, i) => x.role === "user"
              ? <li key={i} className="ml-auto max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-indigo px-4 py-2.5 text-sm leading-relaxed text-white">{x.content}</li>
              : <li key={i} className="max-w-[90%]">
                  <span className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-ink/60"><span className="grid h-5 w-5 place-items-center rounded-md bg-brand-orange text-ink"><Icon name="spark" className="h-3 w-3" /></span>Revision Assistant · AI guidance</span>
                  <div className="whitespace-pre-wrap rounded-2xl rounded-tl-md border border-ink/[0.07] bg-white px-4 py-3 text-sm leading-relaxed text-ink">{x.content}</div>
                </li>)}
            {data && !data.history.length && !busy && <li className="mx-auto max-w-md py-8 text-center">
              <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-brand-orange/15 text-brand-orange"><Icon name="spark" className="h-6 w-6" /></span>
              <p className="mt-3 font-display font-semibold text-ink">Start revising</p>
              <p className="mt-1 text-sm text-ink/65">Choose how you want help, pick a lesson if you like, then ask. Try one of the suggestions below.</p>
            </li>}
            {busy && <li className="flex items-center gap-2 text-sm text-ink/60" role="status"><span className="h-2 w-2 animate-pulse rounded-full bg-brand-orange" aria-hidden="true" />The assistant is preparing an answer…</li>}
            <li ref={end} aria-hidden="true" />
          </ul>
          <div className="border-t border-ink/[0.07] p-4">
            {!!sources.length && <p className="mb-2 text-xs text-ink/60">Based on approved material: {sources.map((s) => s.title).join(", ")}</p>}
            {/* Phones and tablets: the modes and the lesson choice sit with the question box. */}
            <div className="-mx-1 mb-2 flex gap-2 overflow-x-auto px-1 pb-1 lg:hidden" role="radiogroup" aria-label="Revision mode">
              {MODES.map((x) => <button key={x.id} role="radio" aria-checked={mode === x.id} onClick={() => setMode(x.id)}
                className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold ${mode === x.id ? "border-brand-orange bg-brand-orange/[0.12] text-ink" : "border-ink/[0.1] text-ink/70"}`}>{x.label}</button>)}
            </div>
            {!!modules.length && <select aria-label="Lesson to revise" value={lessonId} onChange={(e) => setLessonId(e.target.value)} className="mb-2 w-full rounded-lg border border-ink/20 bg-white px-3 py-2 text-sm lg:hidden">
              <option value="">Whole programme</option>
              {modules.map((mo) => <optgroup key={mo.id} label={mo.title}>{mo.lessons.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}</optgroup>)}
            </select>}
            <div className="mb-2 flex flex-wrap gap-2">
              {m.starters.map((s) => <button key={s} onClick={() => setQ(s)} className="rounded-full border border-ink/[0.1] bg-paper px-3 py-1 text-xs font-medium text-ink/75 hover:border-brand-orange hover:text-ink">{s}</button>)}
            </div>
            <form onSubmit={(e) => { e.preventDefault(); send(); }}>
              <label htmlFor="ask" className="sr-only">{m.hint}</label>
              <textarea id="ask" value={q} onChange={(e) => setQ(e.target.value)} maxLength={2000} rows={mode === "feedback" ? 5 : 3} placeholder={m.hint}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
                className="w-full resize-y rounded-xl border border-ink/20 bg-white px-3 py-2.5 text-[0.95rem] text-ink outline-none transition placeholder:text-ink/50 focus:border-indigo focus:ring-4 focus:ring-indigo/15" />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-ink/55">Enter to send · Shift+Enter for a new line · {q.length}/2000</span>
                <Btn kind="accent" type="submit" disabled={busy || !q.trim() || data?.remainingToday === 0}>{busy ? "Sending…" : "Ask the assistant"}</Btn>
              </div>
            </form>
            <Msg text={msg.text} kind={msg.kind} />
          </div>
        </section>
      </div>
    </>
  );
}
