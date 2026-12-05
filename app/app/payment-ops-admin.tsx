"use client";
// Prompt 09: Admin > Payments > Exceptions and Reconciliation (with bank statement matching), the part extension
// dialog used in Orders, and Admin > Admissions > Children's enquiries. Every action is checked again on the server and
// written to the audit log; matching, refunds and the CSV export also need the authenticator code.
import { useState } from "react";
import { parseCsv, suggestMatches, type Credit, type OpenPart } from "../../lib/bank-statement";
import { reconciliationCsv, type ReconExport } from "../../lib/reconciliation-csv";
import { api, Badge, Btn, Card, Empty, Field, inputCls, Msg, naira, useAction, useLoad, when } from "./ui";

// ---------------- exceptions ----------------
type Exception = { id: string; kind: string; label: string; provider: string; providerRef: string; status: string; amount: number | null; currency: string | null; expectedNaira: number | null;
  payerEmail: string | null; paidAt: string | null; detail: string | null; orderReference: string | null; part: number | null; programme: string | null;
  resolution: { note: string | null; by: string | null; at: string } | null; createdAt: string };
const amountText = (x: Exception) => (x.amount == null ? "unknown amount" : x.currency && x.currency !== "NGN" ? `${x.amount.toLocaleString("en-GB")} ${x.currency}` : naira(x.amount));

export function PaymentExceptions() {
  const [status, setStatus] = useState("needs_review");
  const d = useLoad<{ exceptions: Exception[]; counts: Record<string, number> }>(`/api/app/admin/payments/exceptions?status=${status}&limit=200`);
  const act = useAction();
  const [open, setOpen] = useState<string | null>(null);
  const [info, setInfo] = useState("");
  const ask = (q: string) => { const r = prompt(q); return r && r.trim() ? r.trim() : null; };
  const match = (x: Exception) => {
    const ref = ask("Order reference to match this payment to (for example SMA-ABC123DEF456):"); if (!ref) return;
    const part = ask("Which part (1, 2 or 3)?") ?? "1";
    const reason = ask("Reason (kept in the audit log):"); if (!reason) return;
    setInfo("");
    act.run(async () => { const r = await api<{ message: string }>(`/api/app/admin/payments/exceptions/${x.id}/match`, { method: "POST", body: { orderReference: ref, part: Number(part), reason } }); setInfo(r.message); }, "", d.reload);
  };
  const refund = (x: Exception) => { const reason = ask("Reason for the refund (kept in the audit log):"); if (!reason) return; const refundReference = prompt("Refund reference from Paystack or your bank (optional):") ?? "";
    act.run(() => api(`/api/app/admin/payments/exceptions/${x.id}/refund`, { method: "POST", body: { reason, refundReference } }), "Marked as refunded.", d.reload); };
  const dismiss = (x: Exception) => { const reason = ask("Why can this be dismissed? (kept in the audit log)"); if (!reason) return;
    act.run(() => api(`/api/app/admin/payments/exceptions/${x.id}/dismiss`, { method: "POST", body: { reason } }), "Dismissed.", d.reload); };
  const c = d.data?.counts ?? {};
  return (
    <Card title="Payment exceptions" action={
      <select aria-label="Show" value={status} onChange={(e) => setStatus(e.target.value)} className={`${inputCls} mt-0 w-auto`}>
        <option value="needs_review">Needs review ({c.needs_review ?? 0})</option><option value="matched">Matched ({c.matched ?? 0})</option>
        <option value="refunded">Refunded ({c.refunded ?? 0})</option><option value="dismissed">Dismissed ({c.dismissed ?? 0})</option><option value="all">All</option>
      </select>}>
      <p className="mb-4 text-sm text-ink/70">Money that arrived but could not be applied automatically: less than the amount due, a currency other than naira, an unknown reference, a part that was already paid, or an order that had expired. Refunds are made in Paystack or at the bank; record them here afterwards.</p>
      {d.error && <Empty>{d.error}</Empty>}
      <ul className="space-y-2" data-exceptions>{d.data?.exceptions.map((x) => (
        <li key={x.id} className="rounded-md border border-ink/10 p-4 text-sm">
          <div className="flex flex-wrap justify-between gap-2">
            <span><b>{x.label}</b> · {amountText(x)}{x.expectedNaira != null ? ` (due ${naira(x.expectedNaira)})` : ""}
              <span className="block text-ink/70">{x.provider === "paystack" ? "Paystack" : "Bank"} · {x.providerRef}{x.orderReference ? ` · order ${x.orderReference}${x.part ? `, part ${x.part}` : ""}` : ""}{x.programme ? ` · ${x.programme}` : ""}</span>
              <span className="block text-ink/70">{x.payerEmail ?? "payer not known"} · {when(x.paidAt ?? x.createdAt)}</span></span>
            <Badge s={x.status === "needs_review" ? "pending" : x.status} />
          </div>
          {x.detail && <p className="mt-2 text-ink/75">{x.detail}</p>}
          {x.resolution && <p className="mt-2 text-ink/75">{x.status} by {x.resolution.by ?? "someone"}, {when(x.resolution.at)}: {x.resolution.note}</p>}
          {x.status === "needs_review" && (
            <div className="mt-3 flex flex-wrap gap-2">
              {x.kind !== "duplicate" && <Btn small disabled={act.busy} onClick={() => match(x)}>Match to an order</Btn>}
              <Btn small kind="ghost" disabled={act.busy} onClick={() => refund(x)}>Mark refunded</Btn>
              <Btn small kind="ghost" disabled={act.busy} onClick={() => dismiss(x)}>Dismiss</Btn>
              <button type="button" className="text-sm text-indigo underline" onClick={() => setOpen(open === x.id ? null : x.id)}>{open === x.id ? "Hide" : "What happens"}</button>
            </div>
          )}
          {open === x.id && <p className="mt-2 text-ink/70">Matching records this money as the payment for the part when it covers the part in naira; otherwise it is linked for the record and the part stays unpaid, so collect the balance by bank transfer. Matching and refunds need your authenticator code.</p>}
        </li>
      ))}</ul>
      {d.data && !d.data.exceptions.length && <Empty>Nothing here.</Empty>}
      <Msg text={act.msg.text || info} kind={act.msg.kind} />
    </Card>
  );
}

// ---------------- reconciliation ----------------
type Recon = { from: string; to: string; totals: { expectedNaira: number; expectedPaidNaira: number; expectedOutstandingNaira: number; receivedNaira: number; receivedPaystackNaira: number; receivedManualNaira: number; refundedNaira?: number; refunds?: number; netReceivedNaira?: number;
  payments: number; expectedParts: number; exceptionsNeedingReview: number; exceptionsNeedingReviewNaira: number };
  expected: { orderReference: string; part: number; programme: string; method: string; due: string; naira: number; status: string; paidAt: string | null; paidNaira: number | null; name: string }[];
  received: { provider: string; reference: string; naira: number; paidAt: string; orderReference: string; part: number | null; programme: string; name: string }[] };
const today = () => new Date(Date.now() + 3_600_000).toISOString().slice(0, 10);

export function Reconciliation() {
  const [from, setFrom] = useState(`${today().slice(0, 8)}01`);
  const [to, setTo] = useState(today());
  const d = useLoad<{ reconciliation: Recon }>(`/api/app/admin/payments/reconciliation?from=${from}&to=${to}`);
  const r = d.data?.reconciliation;
  const [view, setView] = useState<"expected" | "received">("expected");
  const exp = useAction();
  // The export needs the authenticator code and is audited on the server; the file itself is made here.
  const download = () => exp.run(async () => {
    const x = (await api<{ reconciliation: ReconExport }>(`/api/app/admin/payments/reconciliation/export?from=${from}&to=${to}`)).reconciliation;
    const url = URL.createObjectURL(new Blob([reconciliationCsv(x)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = `sma-reconciliation-${x.from}-to-${x.to}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }, "CSV downloaded.");
  return (
    <div className="space-y-6">
      <Card title="Expected and received" action={<Btn small kind="ghost" disabled={exp.busy} onClick={download}>Export CSV</Btn>}>
        <div className="flex flex-wrap gap-3">
          <Field label="From"><input type="date" className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="To"><input type="date" className={inputCls} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        </div>
        <Msg text={exp.msg.text} kind={exp.msg.kind} />
        {d.error && <Empty>{d.error}</Empty>}
        {r && <>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm md:grid-cols-4" data-recon-totals>
            {[["Expected", r.totals.expectedNaira, `${r.totals.expectedParts} parts`], ["Of which paid", r.totals.expectedPaidNaira, null], ["Outstanding", r.totals.expectedOutstandingNaira, null],
              ["Received", r.totals.receivedNaira, `${r.totals.payments} payments`], ["Paystack", r.totals.receivedPaystackNaira, null], ["Manual (bank)", r.totals.receivedManualNaira, null],
              ["Exceptions to review", r.totals.exceptionsNeedingReviewNaira, `${r.totals.exceptionsNeedingReview} open`],
              ["Refunded", r.totals.refundedNaira ?? 0, `${r.totals.refunds ?? 0} refunds · net ${naira(r.totals.netReceivedNaira ?? r.totals.receivedNaira)}`]].map(([k, v, n]) => (
              <div key={k as string} className="rounded-md border border-ink/10 p-3"><dt className="text-ink/70">{k}</dt><dd className="font-display text-lg font-semibold">{naira(v as number)}</dd>{n && <dd className="text-xs text-ink/70">{n}</dd>}</div>
            ))}
          </dl>
          <div className="mt-5 flex gap-2"><Btn small kind={view === "expected" ? "primary" : "ghost"} onClick={() => setView("expected")}>Expected ({r.expected.length})</Btn><Btn small kind={view === "received" ? "primary" : "ghost"} onClick={() => setView("received")}>Received ({r.received.length})</Btn></div>
          <div className="mt-3 overflow-x-auto">
            {view === "expected" ? (
              <table className="w-full text-left text-sm"><thead className="text-ink/70"><tr><th className="py-2 pr-3">Due</th><th className="pr-3">Order</th><th className="pr-3">Learner</th><th className="pr-3">Amount</th><th className="pr-3">Status</th><th>Paid</th></tr></thead>
                <tbody>{r.expected.map((e) => <tr key={`${e.orderReference}-${e.part}`} className="border-t border-ink/10"><td className="py-2 pr-3">{e.due}</td><td className="pr-3">{e.orderReference} · part {e.part}<span className="block text-xs text-ink/70">{e.programme} · {e.method}</span></td><td className="pr-3">{e.name}</td><td className="pr-3">{naira(e.naira)}</td><td className="pr-3"><Badge s={e.status} /></td><td>{e.paidAt ? `${naira(e.paidNaira ?? e.naira)}, ${e.paidAt.slice(0, 10)}` : "–"}</td></tr>)}</tbody></table>
            ) : (
              <table className="w-full text-left text-sm"><thead className="text-ink/70"><tr><th className="py-2 pr-3">Date</th><th className="pr-3">Provider</th><th className="pr-3">Order</th><th className="pr-3">Learner</th><th>Amount</th></tr></thead>
                <tbody>{r.received.map((x) => <tr key={x.reference} className="border-t border-ink/10"><td className="py-2 pr-3">{x.paidAt.slice(0, 10)}</td><td className="pr-3">{x.provider}</td><td className="pr-3">{x.orderReference}{x.part ? ` · part ${x.part}` : ""}</td><td className="pr-3">{x.name}</td><td>{naira(x.naira)}</td></tr>)}</tbody></table>
            )}
          </div>
        </>}
      </Card>
      <BankStatement />
    </div>
  );
}

function BankStatement() {
  const [credits, setCredits] = useState<Credit[] | null>(null);
  const act = useAction();
  const load = (f: File | undefined) => {
    if (!f) return;
    if (f.size > 400_000) { act.run(async () => { throw new Error("The statement can be up to 400 KB. Export a shorter date range."); }, ""); return; }
    // The file is read here and never uploaded: only the list of unpaid parts comes from the server.
    f.text().then((csv) => act.run(async () => {
      const rows = parseCsv(csv);
      const r = await api<{ parts: OpenPart[] }>("/api/app/admin/payments/open-parts");
      setCredits(suggestMatches(rows, r.parts));
      return r;
    }, "Statement checked."));
  };
  const record = (s: Credit["suggestions"][number], c: Credit) => {
    if (!confirm(`Record ${naira(s.naira)} for ${s.orderReference}, part ${s.part}, as a confirmed bank transfer?`)) return;
    act.run(() => api(`/api/app/admin/orders/${s.orderReference}/payments`, { method: "POST", body: { part: s.part, bankReference: c.description.slice(0, 60) } }), `Part ${s.part} of ${s.orderReference} recorded as paid.`);
  };
  return (
    <Card title="Match a bank statement">
      <p className="text-sm text-ink/70">Upload the CSV export of your bank statement. Each credit is compared with unpaid parts: the order reference in the description, the exact amount and the payer&apos;s name. Nothing is recorded until you confirm a suggestion, and the file is read on this computer only: it is never uploaded.</p>
      <label className="mt-3 inline-flex cursor-pointer rounded-full border border-ink/20 px-4 py-2 text-sm font-semibold hover:border-indigo">Choose CSV file<input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => load(e.target.files?.[0])} /></label>
      <Msg text={act.msg.text} kind={act.msg.kind} />
      {credits && <ul className="mt-4 space-y-2" data-statement>{credits.map((c, i) => (
        <li key={i} className="rounded-md border border-ink/10 p-3 text-sm">
          <p><b>{naira(c.naira)}</b> · {c.date ?? "date not read"} · <span className="text-ink/75">{c.description}</span></p>
          {c.suggestions.length ? c.suggestions.map((s) => (
            <div key={`${s.orderReference}-${s.part}`} className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md bg-ink/[0.03] p-2">
              <span>{s.orderReference} · part {s.part} · {s.name} · {naira(s.naira)} <span className="text-ink/70">({s.confidence}: {s.why.join(", ")})</span></span>
              <Btn small disabled={act.busy} onClick={() => record(s, c)}>Record bank transfer</Btn>
            </div>
          )) : <p className="mt-2 text-ink/70">No matching unpaid part. Check the narration with the learner, then record it on their order.</p>}
        </li>
      ))}</ul>}
      {credits && !credits.length && <Empty>No credits found in this file.</Empty>}
    </Card>
  );
}

// ---------------- extension (used in Orders) ----------------
export function extendPart(run: ReturnType<typeof useAction>["run"], reference: string, part: number, reload: () => void) {
  const until = prompt(`New due date for part ${part} (YYYY-MM-DD, at most 60 days ahead):`);
  if (!until) return;
  const reason = prompt("Reason (kept in the audit log):");
  if (!reason) return;
  run(() => api(`/api/app/admin/orders/${reference}/parts/${part}/extension`, { method: "POST", body: { until: until.trim(), reason } }), `Part ${part} is now due on ${until.trim()}.`, reload);
}

// ---------------- children's enquiries ----------------
type Enquiry = { id: string; createdAt: string; parentName: string; email: string; phone: string; childAge: number; programme: string; message: string | null; status: string;
  notes: { at: string; byName: string | null; text: string; status?: string }[]; updatedAt: string | null; updatedBy: string | null };
export function ChildrenEnquiries({ canEdit }: { canEdit: boolean }) {
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const d = useLoad<{ enquiries: Enquiry[]; counts: Record<string, number> }>(`/api/app/admin/children-enquiries?limit=200${status ? `&status=${status}` : ""}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ""}`);
  const act = useAction();
  const [note, setNote] = useState<Record<string, string>>({});
  const save = (e: Enquiry, next?: string) => act.run(() => api(`/api/app/admin/children-enquiries/${e.id}`, { method: "PATCH", body: { ...(next ? { status: next } : {}), note: note[e.id] ?? "" } }), "Saved.", () => { setNote((n) => ({ ...n, [e.id]: "" })); d.reload(); });
  const c = d.data?.counts ?? {};
  return (
    <Card title="Children's enquiries" action={
      <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} className={`${inputCls} mt-0 w-auto`}>
        <option value="">All</option><option value="new">New ({c.new ?? 0})</option><option value="contacted">Contacted ({c.contacted ?? 0})</option><option value="closed">Closed ({c.closed ?? 0})</option>
      </select>}>
      <Field label="Search name, email, phone or programme"><input className={inputCls} value={q} onChange={(e) => setQ(e.target.value)} /></Field>
      {d.error && <Empty>{d.error}</Empty>}
      <ul className="mt-4 space-y-2" data-children-enquiries>{d.data?.enquiries.map((e) => (
        <li key={e.id} className="rounded-md border border-ink/10 p-4 text-sm">
          <div className="flex flex-wrap justify-between gap-2">
            <span><b>{e.parentName}</b> · child aged {e.childAge} · {e.programme}<span className="block text-ink/70">{e.email} · {e.phone} · {when(e.createdAt)}</span></span>
            <Badge s={e.status === "new" ? "pending" : e.status === "contacted" ? "active" : "closed"} />
          </div>
          {e.message && <p className="mt-2 whitespace-pre-line text-ink/80">{e.message}</p>}
          {!!e.notes.length && <ul className="mt-2 space-y-1 rounded-md bg-ink/[0.03] p-2">{e.notes.map((n, i) => <li key={i} className="text-ink/80">{when(n.at)} · {n.byName ?? "staff"}{n.status ? ` · marked ${n.status}` : ""}{n.text ? `: ${n.text}` : ""}</li>)}</ul>}
          {canEdit && (
            <div className="mt-3 space-y-2">
              <textarea rows={2} className={inputCls} placeholder="Add a note (who you spoke to, what was agreed)" value={note[e.id] ?? ""} onChange={(ev) => setNote((n) => ({ ...n, [e.id]: ev.target.value }))} />
              <div className="flex flex-wrap gap-2">
                <Btn small disabled={act.busy || !(note[e.id] ?? "").trim()} onClick={() => save(e)}>Save note</Btn>
                {e.status !== "contacted" && <Btn small kind="ghost" disabled={act.busy} onClick={() => save(e, "contacted")}>Mark contacted</Btn>}
                {e.status !== "closed" && <Btn small kind="ghost" disabled={act.busy} onClick={() => save(e, "closed")}>Close</Btn>}
                {e.status !== "new" && <Btn small kind="ghost" disabled={act.busy} onClick={() => save(e, "new")}>Reopen as new</Btn>}
              </div>
            </div>
          )}
        </li>
      ))}</ul>
      {d.data && !d.data.enquiries.length && <Empty>No enquiries.</Empty>}
      <Msg text={act.msg.text} kind={act.msg.kind} />
    </Card>
  );
}
