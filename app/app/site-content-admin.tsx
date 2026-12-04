"use client";
// Admin > Website content (Prompt 06): edit the FAQ ("Before you apply" on the home page) and the admissions steps
// ("How admission works" on the Admissions page), with a preview in the style of the public page. Academic and Super
// Administrators (and the owner) can save; the server checks every request again, validates the text and writes each
// change to the audit log (routes/site-content.ts). Saved copy shows on the public website after the next deployment.
import { useState } from "react";
import { api, Btn, Card, Empty, Field, inputCls, Msg, useAction, useLoad, when } from "./ui";

type FaqGroup = { title: string; items: [string, string][] };
type Step = [string, string];
type Changed = { at: string; by: string; byName: string | null } | undefined;
type Data = { faq: FaqGroup[]; admissionSteps: Step[]; source: { faq: string; admissionSteps: string }; changed: { faq?: Changed; admission_steps?: Changed } };

const Meta = ({ source, changed }: { source: string; changed: Changed }) => (
  <p className="mb-3 text-sm text-ink/70">
    {source === "database" ? "Edited copy" : "Original copy"}{changed ? ` · last changed ${when(changed.at)}${changed.byName ? ` by ${changed.byName}` : ""}` : ""}. Changes appear on the public website after the next deployment.
  </p>
);

export function SiteCopyAdmin({ canEdit }: { canEdit: boolean }) {
  const d = useLoad<Data>("/api/app/admin/site-content");
  if (d.error) return <Card title="Editable website text"><Empty>{d.error}</Empty></Card>;
  if (!d.data) return <Card title="Editable website text"><Empty>Loading…</Empty></Card>;
  return (
    <>
      {/* Keyed by the last change, so the editors start again from the saved copy after a save or a restore. */}
      <FaqEditor key={`faq-${d.data.source.faq}-${d.data.changed.faq?.at ?? ""}`} data={d.data} canEdit={canEdit} reload={d.reload} />
      <StepsEditor key={`steps-${d.data.source.admissionSteps}-${d.data.changed.admission_steps?.at ?? ""}`} data={d.data} canEdit={canEdit} reload={d.reload} />
    </>
  );
}

function FaqEditor({ data, canEdit, reload }: { data: Data; canEdit: boolean; reload: () => void }) {
  const [groups, setGroups] = useState<FaqGroup[]>(data.faq);
  const act = useAction();
  const setGroup = (gi: number, g: Partial<FaqGroup>) => setGroups((x) => x.map((v, i) => (i === gi ? { ...v, ...g } : v)));
  const setItem = (gi: number, ii: number, k: 0 | 1, t: string) => setGroup(gi, { items: groups[gi].items.map((it, j) => (j === ii ? (k === 0 ? [t, it[1]] : [it[0], t]) : it)) });
  const save = () => act.run(() => api("/api/app/admin/site-content/faq", { method: "PUT", body: { value: groups } }), "Saved. It shows on the website after the next deployment.", reload);
  const reset = () => act.run(() => api("/api/app/admin/site-content/faq", { method: "PUT", body: { reset: true } }), "Back to the original FAQ.", reload);
  return (
    <Card title="FAQ: Before you apply (home page)" className="lg:col-span-2">
      <Meta source={data.source.faq} changed={data.changed.faq} />
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-5" data-faq-editor>
          {groups.map((g, gi) => (
            <fieldset key={gi} className="space-y-3 rounded-xl border border-ink/10 p-4" disabled={!canEdit}>
              <Field label={`Group ${gi + 1} title`}><input className={inputCls} value={g.title} onChange={(e) => setGroup(gi, { title: e.target.value })} /></Field>
              {g.items.map(([q, a], ii) => (
                <div key={ii} className="space-y-2 border-t border-ink/10 pt-3">
                  <Field label={`Question ${ii + 1}`}><input className={inputCls} value={q} onChange={(e) => setItem(gi, ii, 0, e.target.value)} /></Field>
                  <Field label="Answer"><textarea rows={3} className={inputCls} value={a} onChange={(e) => setItem(gi, ii, 1, e.target.value)} /></Field>
                  {canEdit && <Btn small kind="ghost" onClick={() => setGroup(gi, { items: g.items.filter((_, j) => j !== ii) })}>Remove question</Btn>}
                </div>
              ))}
              {canEdit && (
                <div className="flex flex-wrap gap-2">
                  <Btn small kind="ghost" onClick={() => setGroup(gi, { items: [...g.items, ["", ""]] })}>Add a question</Btn>
                  <Btn small kind="ghost" onClick={() => setGroups((x) => x.filter((_, i) => i !== gi))}>Remove group</Btn>
                </div>
              )}
            </fieldset>
          ))}
          {canEdit && (
            <div className="flex flex-wrap items-center gap-2">
              <Btn small kind="ghost" onClick={() => setGroups((x) => [...x, { title: "", items: [["", ""]] }])}>Add a group</Btn>
              <Btn onClick={save} disabled={act.busy}>Save FAQ</Btn>
              {data.source.faq === "database" && <Btn small kind="ghost" onClick={reset} disabled={act.busy}>Restore the original</Btn>}
            </div>
          )}
          {!canEdit && <p className="text-sm text-ink/70">Academic and Super Administrators can edit this text.</p>}
          <Msg text={act.msg.text} kind={act.msg.kind} />
        </div>
        <div aria-label="FAQ preview" className="rounded-2xl border border-ink/10 bg-white p-5">
          <p className="mb-3 text-sm font-semibold text-ink/60">Preview</p>
          <div className="space-y-5">
            {groups.map((g, gi) => (
              <div key={gi}>
                <h3 className="font-display text-lg font-semibold">{g.title || <em className="text-ink/50">Untitled group</em>}</h3>
                <ul className="mt-2 divide-y divide-ink/10">
                  {g.items.map(([q, a], ii) => (
                    <li key={ii} className="py-2.5">
                      <p className="font-semibold">{q || <em className="text-ink/50">Question</em>}</p>
                      <p className="mt-1 text-sm leading-relaxed text-ink/75">{a}</p>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Card>
  );
}

function StepsEditor({ data, canEdit, reload }: { data: Data; canEdit: boolean; reload: () => void }) {
  const [steps, setSteps] = useState<Step[]>(data.admissionSteps);
  const act = useAction();
  const setStep = (i: number, k: 0 | 1, t: string) => setSteps((x) => x.map((s, j) => (j === i ? (k === 0 ? [t, s[1]] : [s[0], t]) : s)));
  const move = (i: number, by: number) => setSteps((x) => { const y = [...x]; const j = i + by; if (j < 0 || j >= y.length) return x; [y[i], y[j]] = [y[j], y[i]]; return y; });
  const save = () => act.run(() => api("/api/app/admin/site-content/admission_steps", { method: "PUT", body: { value: steps } }), "Saved. It shows on the website after the next deployment.", reload);
  const reset = () => act.run(() => api("/api/app/admin/site-content/admission_steps", { method: "PUT", body: { reset: true } }), "Back to the original steps.", reload);
  return (
    <Card title="Admissions steps: How admission works (Admissions page)" className="lg:col-span-2">
      <Meta source={data.source.admissionSteps} changed={data.changed.admission_steps} />
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-3" data-steps-editor>
          {steps.map(([t, d], i) => (
            <fieldset key={i} className="space-y-2 rounded-xl border border-ink/10 p-4" disabled={!canEdit}>
              <Field label={`Step ${i + 1} title`}><input className={inputCls} value={t} onChange={(e) => setStep(i, 0, e.target.value)} /></Field>
              <Field label="Text"><textarea rows={3} className={inputCls} value={d} onChange={(e) => setStep(i, 1, e.target.value)} /></Field>
              {canEdit && (
                <div className="flex flex-wrap gap-2">
                  <Btn small kind="ghost" onClick={() => move(i, -1)} disabled={i === 0}>Move up</Btn>
                  <Btn small kind="ghost" onClick={() => move(i, 1)} disabled={i === steps.length - 1}>Move down</Btn>
                  <Btn small kind="ghost" onClick={() => setSteps((x) => x.filter((_, j) => j !== i))}>Remove step</Btn>
                </div>
              )}
            </fieldset>
          ))}
          {canEdit && (
            <div className="flex flex-wrap items-center gap-2">
              <Btn small kind="ghost" onClick={() => setSteps((x) => [...x, ["", ""]])}>Add a step</Btn>
              <Btn onClick={save} disabled={act.busy}>Save steps</Btn>
              {data.source.admissionSteps === "database" && <Btn small kind="ghost" onClick={reset} disabled={act.busy}>Restore the original</Btn>}
            </div>
          )}
          {!canEdit && <p className="text-sm text-ink/70">Academic and Super Administrators can edit this text.</p>}
          <Msg text={act.msg.text} kind={act.msg.kind} />
        </div>
        <div aria-label="Admissions steps preview" className="rounded-2xl border border-ink/10 bg-white p-5">
          <p className="mb-3 text-sm font-semibold text-ink/60">Preview</p>
          <ol className="grid gap-x-8 md:grid-cols-2">
            {steps.map(([t, d], i) => (
              <li key={i} className="border-t border-ink/10 py-4">
                <p className="font-display text-lg font-semibold"><span className="mr-2 text-ink/45">{i + 1}.</span>{t || <em className="text-ink/50">Step title</em>}</p>
                <p className="mt-1.5 leading-relaxed text-ink/75">{d}</p>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </Card>
  );
}
