"use client";
// Prompt 10: Admin > Payments > Refunds. Request (with the Refund Policy calculation), approve (a second person when
// there is one), send through Paystack or record a bank transfer. Every step is checked again on the server, audited,
// and the learner is emailed; approving and paying back also need the authenticator code.
import { useEffect, useState } from "react";
import { api, Badge, Btn, Card, Empty, Field, inputCls, Msg, naira, useAction, useLoad, when } from "./ui";

type Clause = { clause: string; label: string; eligible: boolean; amountNaira: number | null; why: string };
type Quote = {
  order: { reference: string; programme: string; name: string; email: string; status: string; method: string; totalNaira: number; refundedNaira: number };
  payments: { provider: string; naira: number; currency: string; feeNaira: number | null; paidAt: string }[];
  suggestion: { recommended: string | null; recommendedLabel: string | null; amountNaira: number; maxNaira: number; clauses: Clause[];
    facts: { totalNaira: number; paidNaira: number; refundedNaira: number; feesNaira: number; feesEstimated: boolean; firstPaidOn: string | null; firstSessionOn: string | null; delivered: number; planned: number | null; askedOn: string } };
  paystackMaxNaira: number; openRefund: boolean;
};
type Refund = { id: string; reference: string; orderReference: string; programme: string; name: string; email: string; amountNaira: number; suggestedNaira: number | null; clause: string; clauseLabel: string;
  reason: string; askedOn: string; endsPlace: boolean; method: "paystack" | "bank"; status: string; statusLabel: string; legs: { naira: number; paystackRefundId: string | null; status: string; error: string | null }[];
  bankReference: string | null; requestedBy: string | null; requestedAt: string; approvedBy: string | null; approvedAt: string | null; selfApproved: boolean; decisionNote: string | null;
  rejectedBy: string | null; processedAt: string | null; failureReason: string | null };
const today = () => new Date(Date.now() + 3600_000).toISOString().slice(0, 10); // Lagos date

export function Refunds({ canWrite, startRef = "" }: { canWrite: boolean; startRef?: string }) {
  const [status, setStatus] = useState("");
  const d = useLoad<{ refunds: Refund[]; counts: Record<string, number> }>(`/api/app/admin/refunds?limit=200${status ? `&status=${status}` : ""}`);
  const act = useAction();
  const [info, setInfo] = useState("");
  const ask = (q: string) => { const r = prompt(q); return r && r.trim() ? r.trim() : null; };
  const post = (f: Refund, step: string, body: Record<string, unknown>, done: string) =>
    act.run(async () => { const r = await api<{ message?: string }>(`/api/app/admin/refunds/${f.id}/${step}`, { method: "POST", body }); setInfo(r.message ?? ""); }, done, d.reload);
  const c = d.data?.counts ?? {};
  return (
    <div className="space-y-5">
      {canWrite && <NewRefund key={startRef} startRef={startRef} onDone={d.reload} />}
      <Card title="Refunds" action={
        <select aria-label="Show" value={status} onChange={(e) => setStatus(e.target.value)} className={`${inputCls} mt-0 w-auto`}>
          <option value="">All ({Object.values(c).reduce((a, b) => a + b, 0)})</option>
          {[["requested", "Awaiting approval"], ["approved", "Approved"], ["processing", "On its way"], ["failed", "Needs attention"], ["processed", "Refunded"], ["rejected", "Not approved"]].map(([v, l]) => <option key={v} value={v}>{l} ({c[v] ?? 0})</option>)}
        </select>}>
        <p className="mb-4 text-sm text-ink/70">A refund is requested by one person and approved by another Finance or Super Administrator (when there is one). Paystack refunds go back to the card or account through Paystack; bank refunds are paid at the bank and recorded here with the transfer reference. The learner is emailed at each step.</p>
        {d.error && <Empty>{d.error}</Empty>}
        <ul className="space-y-2" data-refunds>{d.data?.refunds.map((f) => (
          <li key={f.id} className="rounded-md border border-ink/10 p-4 text-sm">
            <div className="flex flex-wrap justify-between gap-2">
              <span><b>{f.reference}</b> · {naira(f.amountNaira)}{f.suggestedNaira != null && f.suggestedNaira !== f.amountNaira ? ` (policy suggested ${naira(f.suggestedNaira)})` : ""}
                <span className="block text-ink/70">{f.name} · {f.email} · order {f.orderReference} · {f.programme}</span>
                <span className="block text-ink/70">{f.clauseLabel} · {f.method === "paystack" ? "through Paystack" : "bank transfer"}{f.endsPlace ? " · ends the learner's place" : " · learner keeps their place"}</span></span>
              <span className="text-right"><Badge s={f.status} /><span className="block text-xs text-ink/70">{f.statusLabel}</span></span>
            </div>
            <p className="mt-2 text-ink/75">Reason: {f.reason} (learner asked on {f.askedOn})</p>
            <p className="mt-1 text-ink/70">Requested by {f.requestedBy ?? "someone"}, {when(f.requestedAt)}{f.approvedAt ? ` · approved by ${f.approvedBy ?? "someone"}${f.selfApproved ? " (no second approver was available)" : ""}, ${when(f.approvedAt)}` : ""}
              {f.processedAt ? ` · refunded ${when(f.processedAt)}${f.bankReference ? `, reference ${f.bankReference}` : ""}` : ""}</p>
            {f.decisionNote && <p className="mt-1 text-ink/70">{f.status === "rejected" ? `Not approved by ${f.rejectedBy ?? "someone"}` : "Note"}: {f.decisionNote}</p>}
            {f.legs.length > 0 && <p className="mt-1 text-ink/70">Paystack: {f.legs.map((l) => `${naira(l.naira)} ${l.status}${l.error ? ` (${l.error})` : ""}`).join(" · ")}</p>}
            {f.failureReason && <p className="mt-1 text-brand-red">{f.failureReason}</p>}
            {canWrite && <div className="mt-3 flex flex-wrap gap-2">
              {f.status === "requested" && <Btn small disabled={act.busy} onClick={() => post(f, "approve", { note: prompt("Note for the record (optional):") ?? "" }, "Approved. The learner has been told.")}>Approve</Btn>}
              {f.status === "approved" && f.method === "paystack" && <Btn small disabled={act.busy} onClick={() => confirm(`Send ${naira(f.amountNaira)} back through Paystack?`) && post(f, "process", {}, "")}>Send through Paystack</Btn>}
              {f.status === "failed" && f.method === "paystack" && <Btn small disabled={act.busy} onClick={() => post(f, "process", {}, "")}>Try Paystack again</Btn>}
              {f.status === "approved" && f.method === "bank" && <Btn small disabled={act.busy} onClick={() => { const ref = ask(`Bank transfer reference for ${naira(f.amountNaira)}:`); if (ref) post(f, "record", { bankReference: ref }, "Recorded as refunded. The learner has been told."); }}>Record bank transfer</Btn>}
              {["processing", "failed"].includes(f.status) && f.method === "paystack" && <Btn small kind="ghost" disabled={act.busy} onClick={() => post(f, "refresh", {}, "Checked with Paystack.")}>Check with Paystack</Btn>}
              {["requested", "approved", "failed"].includes(f.status) && <Btn small kind="ghost" disabled={act.busy} onClick={() => { const note = ask("Why is this refund not approved? (sent to the learner)"); if (note) post(f, "reject", { note }, "Declined. The learner has been told."); }}>Decline</Btn>}
            </div>}
          </li>
        ))}</ul>
        {d.data && !d.data.refunds.length && <Empty>No refunds.</Empty>}
        {info && <p className="mt-3 text-sm text-ink/75" role="status">{info}</p>}
        <Msg text={act.msg.text} kind={act.msg.kind} />
      </Card>
    </div>
  );
}

function NewRefund({ startRef, onDone }: { startRef: string; onDone: () => void }) {
  const [ref, setRef] = useState(startRef);
  const [askedOn, setAskedOn] = useState(today());
  const [q, setQ] = useState<Quote | null>(null);
  const [clause, setClause] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<"paystack" | "bank">("bank");
  const [endsPlace, setEndsPlace] = useState(true);
  const [reason, setReason] = useState("");
  const act = useAction();
  const load = (r = ref) => act.run(async () => {
    const x = await api<Quote>(`/api/app/admin/orders/${encodeURIComponent(r.trim())}/refund-quote?askedOn=${askedOn}`);
    setQ(x);
    const cl = x.suggestion.recommended ?? "4";
    pick(x, cl);
  }, "");
  const pick = (x: Quote, cl: string) => {
    setClause(cl);
    const a = x.suggestion.clauses.find((c) => c.clause === cl)?.amountNaira;
    setAmount(a != null ? String(a) : "");
    setEndsPlace(cl !== "7");
    setMethod(x.paystackMaxNaira > 0 && (a ?? 0) <= x.paystackMaxNaira ? "paystack" : "bank");
  };
  // Opened from "Refund…" on an order: calculate straight away (the component is keyed by the order reference).
  useEffect(() => { if (startRef) load(startRef); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const submit = () => act.run(async () => {
    await api("/api/app/admin/refunds", { method: "POST", body: { orderReference: q!.order.reference, clause, amountNaira: Number(amount), method, endsPlace, reason, askedOn } });
    setQ(null); setReason(""); setRef(""); onDone();
  }, "Refund requested. The learner has been told; a second person now approves it.");
  const f = q?.suggestion.facts;
  return (
    <Card title="Request a refund">
      <form className="grid gap-3 md:grid-cols-[1fr_auto_auto]" onSubmit={(e) => { e.preventDefault(); load(); }}>
        <Field label="Order reference"><input className={inputCls} value={ref} onChange={(e) => setRef(e.target.value)} placeholder="SMA-ABC123DEF456" required /></Field>
        <Field label="The learner asked on"><input type="date" className={inputCls} value={askedOn} max={today()} onChange={(e) => setAskedOn(e.target.value)} /></Field>
        <div className="flex items-end"><Btn type="submit" disabled={act.busy || !ref.trim()}>Calculate</Btn></div>
      </form>
      {q && f && <div className="mt-4 space-y-3 text-sm" data-refund-quote>
        <p><b>{q.order.name}</b> · {q.order.programme} · {q.order.reference} · fee {naira(f.totalNaira)} · paid {naira(f.paidNaira)}{f.refundedNaira ? ` · already refunded ${naira(f.refundedNaira)}` : ""}</p>
        <p className="text-ink/70">First payment {f.firstPaidOn ?? "none"} · first class {f.firstSessionOn ?? "not yet"} · classes delivered {f.delivered}{f.planned ? ` of ${f.planned}` : ""} · payment charges {naira(f.feesNaira)}{f.feesEstimated ? " (estimated from Paystack's published fee)" : ""}</p>
        <ul className="divide-y divide-ink/[0.07] rounded-md border border-ink/[0.07]">{q.suggestion.clauses.map((c) => (
          <li key={c.clause} className="flex flex-wrap items-start justify-between gap-2 px-3 py-2">
            <label className="flex items-start gap-2"><input type="radio" name="clause" className="mt-1 accent-indigo" checked={clause === c.clause} onChange={() => pick(q, c.clause)} />
              <span><b className="font-semibold">{c.label}</b>{c.clause === q.suggestion.recommended && " · applies"}<span className="block text-ink/70">{c.why}</span></span></label>
            <span className="font-semibold">{c.amountNaira != null ? naira(c.amountNaira) : "enter amount"}{!c.eligible && <span className="block text-xs font-normal text-ink/70">outside this section</span>}</span>
          </li>))}</ul>
        {!q.suggestion.recommended && <p className="text-ink/75">Sections 2 and 3 do not apply on this date, so the policy gives no cash refund. You can still use section 4 or 7 if it fits, with a clear reason.</p>}
        {q.openRefund ? <p className="text-brand-red">This order already has a refund in progress. Finish or decline it first.</p> : <>
          <div className="grid gap-3 md:grid-cols-3">
            <Field label={`Amount in naira (at most ${naira(q.suggestion.maxNaira)})`}><input type="number" min="0" step="0.01" className={inputCls} value={amount} onChange={(e) => setAmount(e.target.value)} required /></Field>
            <Field label="Refund method"><select className={inputCls} value={method} onChange={(e) => setMethod(e.target.value as "paystack" | "bank")}>
              <option value="paystack" disabled={q.paystackMaxNaira <= 0}>Through Paystack (up to {naira(q.paystackMaxNaira)})</option><option value="bank">Bank transfer (recorded by hand)</option></select></Field>
            <label className="flex items-end gap-2 pb-2.5"><input type="checkbox" className="accent-indigo" checked={endsPlace} onChange={(e) => setEndsPlace(e.target.checked)} /><span>The learner&apos;s place ends when refunded</span></label>
          </div>
          <Field label="Reason (kept in the audit log)"><textarea className={inputCls} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} required /></Field>
          <Btn disabled={act.busy || !reason.trim() || !(Number(amount) > 0)} onClick={submit}>Request refund</Btn>
        </>}
      </div>}
      <Msg text={act.msg.text} kind={act.msg.kind} />
    </Card>
  );
}
