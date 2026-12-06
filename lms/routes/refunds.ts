// Prompt 10: refunds (Admin > Payments > Refunds). Area "finance": Finance and Super Administrators (and the owner, and
// existing administrators without a group); Reporting can read.
//   GET  /api/app/admin/refunds?status                        the list (open first) with counts
//   GET  /api/app/admin/orders/:reference/refund-quote?askedOn the Refund Policy calculation for one order (lib/refund-policy.ts)
//   POST /api/app/admin/refunds                               {orderReference, clause, amountNaira, reason, askedOn, method, endsPlace?}
//   POST /api/app/admin/refunds/:id/approve                   {note?}  authenticator code; not the requester when someone else can approve
//   POST /api/app/admin/refunds/:id/reject                    {note}
//   POST /api/app/admin/refunds/:id/process                   Paystack: sends the refund through the Paystack refund API (authenticator code)
//   POST /api/app/admin/refunds/:id/record                    bank: {bankReference} the transfer was made by hand (authenticator code)
//   POST /api/app/admin/refunds/:id/refresh                   asks Paystack for the status of a refund on its way
// Every step is in audit_log and the learner is emailed at each step. The learner sees refunds under Profile > Payments.
import { ApiError, nowIso } from "../../http";
import { Checker, text } from "../../validate";
import { Repo } from "../../repo";
import { PROGRAMMES, programmeName } from "../../../../lib/config.ts";
import { CLAUSE_LABEL, paystackFeeEstimate, suggestRefund, type RefundClause, type Suggestion } from "../../../../lib/refund-policy.ts";
import { notFound, ok, page, requireStrongAuth, route, type Ctx } from "../api";
import { lagosDay } from "../../payment-policy";
import { ownerEmail } from "../permissions";
import { getOwnerPolicy } from "../data/owner";
import {
  createRefund, enrolmentClasses, getRefund, listRefunds, moveRefund, orderForRefund, orderPayments, orderRefunds, otherApprovers, refundCountForOrder, refundCounts,
  saveLegs, type OrderForRefund, type RefundView,
} from "../data/refunds";
import { finishRefund, legsOf, planLegs, refreshFromPaystack, sendLegs, tellLearner } from "../../refunds";

const naira = (k: number | null) => (k == null ? null : k / 100);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const CLAUSES = ["2", "3", "4", "7"] as const;
const limit = (c: Ctx, key: string, n: number, sec: number) => new Repo(c.db).limitOrThrow(`${key}:${c.user.id}`, n, sec);
const STATUS_LABEL: Record<string, string> = { requested: "Awaiting approval", approved: "Approved", processing: "On its way", processed: "Refunded", rejected: "Not approved", failed: "Needs attention" };

export const refundView = (f: RefundView) => ({
  id: f.id, reference: f.reference, orderReference: f.order_reference, programme: programmeName(f.programme_slug), name: `${f.first_name} ${f.surname ?? ""}`.trim(), email: f.email,
  amountNaira: f.amount_kobo / 100, suggestedNaira: naira(f.suggested_kobo), clause: f.clause, clauseLabel: CLAUSE_LABEL[f.clause as RefundClause] ?? f.clause, reason: f.reason,
  askedOn: f.asked_on, endsPlace: !!f.ends_place, method: f.method, status: f.status, statusLabel: STATUS_LABEL[f.status] ?? f.status,
  legs: legsOf(f).map((l) => ({ naira: l.amountKobo / 100, paystackRefundId: l.refundId, status: l.status, error: l.error ?? null })),
  bankReference: f.bank_reference, requestedBy: f.requester_name, requestedAt: f.requested_at, approvedBy: f.approver_name, approvedAt: f.approved_at, selfApproved: !!f.self_approved,
  decisionNote: f.decision_note, rejectedBy: f.rejecter_name, rejectedAt: f.rejected_at, processedBy: f.processor_name, processingAt: f.processing_at, processedAt: f.processed_at,
  failedAt: f.failed_at, failureReason: f.failure_reason, calculation: f.calculation_json ? JSON.parse(f.calculation_json) : null,
});

// The Refund Policy calculation for an order, as of the day the learner asked.
async function quote(c: Ctx, o: OrderForRefund, askedOn: string): Promise<{ suggestion: Suggestion; paystackRoom: number; payments: Awaited<ReturnType<typeof orderPayments>> }> {
  const payments = await orderPayments(c.db, o.id);
  const ngnPay = payments.filter((p) => p.currency === "NGN");
  let estimated = false;
  const fees = ngnPay.reduce((n, p) => {
    if (p.provider !== "paystack") return n;            // a bank transfer has no Paystack fee to deduct
    if (p.fee_kobo == null) estimated = true;
    return n + (p.fee_kobo ?? paystackFeeEstimate(p.amount_kobo));
  }, 0);
  const cls = await enrolmentClasses(c.db, o.id, nowIso()).catch(() => null);
  const months = cls?.training_months ?? PROGRAMMES.find((p) => p.slug === o.programme_slug)?.trainingMonths ?? null;
  const planned = cls && cls.weekly > 0 && months ? Math.round(cls.weekly * months * 52 / 12) : null;
  const firstPaid = ngnPay.map((p) => p.paid_at).sort()[0] ?? null;
  const suggestion = suggestRefund({
    totalKobo: o.total_kobo, paidKobo: ngnPay.reduce((n, p) => n + p.amount_kobo, 0), refundedKobo: o.refunded_kobo, feesKobo: fees, feesEstimated: estimated,
    firstPaidOn: firstPaid ? lagosDay(new Date(firstPaid)) : null, firstSessionOn: cls?.first_session ? lagosDay(new Date(cls.first_session)) : null,
    delivered: cls?.delivered ?? 0, planned, askedOn,
  });
  // The most the Paystack payments can still take back: their total less what earlier refunds sent through them.
  let taken = 0;
  for (const r of await orderRefunds(c.db, [o.id])) if (["processing", "processed", "failed"].includes(r.status)) for (const l of legsOf(r)) if (l.status !== "failed" || l.refundId) taken += l.amountKobo;
  const room = Math.max(0, ngnPay.filter((p) => p.provider === "paystack").reduce((n, p) => n + p.amount_kobo, 0) - taken);
  return { suggestion, paystackRoom: room, payments };
}
const suggestionView = (s: Suggestion) => ({
  recommended: s.recommended, recommendedLabel: s.recommended ? CLAUSE_LABEL[s.recommended] : null, amountNaira: s.amountKobo / 100, maxNaira: s.maxKobo / 100,
  clauses: s.clauses.map((x) => ({ clause: x.clause, label: CLAUSE_LABEL[x.clause], eligible: x.eligible, amountNaira: naira(x.amountKobo), why: x.why })),
  facts: { totalNaira: s.facts.totalKobo / 100, paidNaira: s.facts.paidKobo / 100, refundedNaira: s.facts.refundedKobo / 100, feesNaira: s.facts.feesKobo / 100, feesEstimated: s.facts.feesEstimated,
    firstPaidOn: s.facts.firstPaidOn, firstSessionOn: s.facts.firstSessionOn, delivered: s.facts.delivered, planned: s.facts.planned, askedOn: s.facts.askedOn },
});
const askedOnOf = (v: unknown, o: OrderForRefund) => {
  const d = text(v, 10) || lagosDay(new Date());
  if (!DATE.test(d) || d > lagosDay(new Date()) || d < o.created_at.slice(0, 10)) throw new ApiError(400, "invalid", "The date the learner asked must be between the order date and today.");
  return d;
};
async function loadRefund(c: Ctx) {
  const f = await getRefund(c.db, c.params.id);
  if (!f) throw notFound("That refund");
  return f;
}
const changed = () => new ApiError(409, "changed", "This refund has changed since you opened it. Reload to see its current status.");
const reload = async (c: Ctx, id: string) => refundView((await getRefund(c.db, id))!);

// ---------------- list and quote ----------------
route("GET", "/api/app/admin/refunds", ["admin"], async (c) => {
  const st = c.url.searchParams.get("status");
  const status = st && Object.keys(STATUS_LABEL).includes(st) ? st : null;
  const { limit: l, offset } = page(c.url, 200);
  return ok({ refunds: (await listRefunds(c.db, status, l, offset)).map(refundView), counts: Object.fromEntries((await refundCounts(c.db)).map((r) => [r.status, r.n])) });
});

route("GET", "/api/app/admin/orders/:reference/refund-quote", ["admin"], async (c) => {
  await limit(c, "refund-quote", 120, 3600);
  const o = await orderForRefund(c.db, c.params.reference);
  if (!o) throw notFound("That order");
  const askedOn = askedOnOf(c.url.searchParams.get("askedOn"), o);
  const q = await quote(c, o, askedOn);
  const refunds = await orderRefunds(c.db, [o.id]);
  return ok({
    order: { reference: o.reference, programme: programmeName(o.programme_slug), name: `${o.first_name} ${o.surname ?? ""}`.trim(), email: o.email, status: o.status, method: o.method,
      totalNaira: o.total_kobo / 100, refundedNaira: o.refunded_kobo / 100 },
    payments: q.payments.map((p) => ({ provider: p.provider, naira: p.amount_kobo / 100, currency: p.currency, feeNaira: naira(p.fee_kobo), paidAt: p.paid_at })),
    suggestion: suggestionView(q.suggestion), paystackMaxNaira: c.env.PAYSTACK_SECRET_KEY ? q.paystackRoom / 100 : 0,
    openRefund: refunds.some((r) => ["requested", "approved", "processing", "failed"].includes(r.status)),
  });
});

// ---------------- request ----------------
route("POST", "/api/app/admin/refunds", ["admin"], async (c) => {
  await limit(c, "refund-request", 30, 3600);
  const b = await c.body();
  const ch = new Checker();
  const ref = ch.req(b.orderReference, "The order reference", 40);
  const clause = ch.oneOf(b.clause, CLAUSES, "a Refund Policy section");
  const reason = ch.req(b.reason, "A reason", 1000);
  const method = ch.oneOf(b.method, ["paystack", "bank"] as const, "a refund method");
  const amount = Math.round(Number(b.amountNaira) * 100);
  if (!Number.isFinite(amount) || amount <= 0) ch.errors.push("Enter the amount to refund in naira.");
  ch.done();
  const o = await orderForRefund(c.db, ref);
  if (!o) throw notFound("That order");
  const askedOn = askedOnOf(b.askedOn, o);
  const q = await quote(c, o, askedOn);
  if (amount > q.suggestion.maxKobo) throw new ApiError(400, "invalid", `The most that can be refunded on this order is ₦${(q.suggestion.maxKobo / 100).toLocaleString("en-NG")}.`);
  const earlier = await orderRefunds(c.db, [o.id]);
  if (earlier.some((r) => ["requested", "approved", "processing", "failed"].includes(r.status))) throw new ApiError(409, "open", "This order already has a refund in progress. Finish or decline it first.");
  let legs: ReturnType<typeof legsOf> = [];
  if (method === "paystack") {
    if (!c.env.PAYSTACK_SECRET_KEY) throw new ApiError(400, "invalid", "Paystack is not set up: choose bank transfer.");
    const planned = await planLegs(c.env, { order_id: o.id, amount_kobo: amount }, earlier);
    if (!planned) throw new ApiError(400, "invalid", "The Paystack payments on this order cannot cover that amount: choose bank transfer, or a smaller amount.");
    legs = planned;
  }
  const endsPlace = typeof b.endsPlace === "boolean" ? b.endsPlace : clause !== "7";
  const at = nowIso();
  const id = crypto.randomUUID();
  const reference = `RF-${o.reference.replace(/^SMA-/, "")}-${(await refundCountForOrder(c.db, o.id)) + 1}`;
  const suggested = clause === q.suggestion.recommended ? q.suggestion.amountKobo : q.suggestion.clauses.find((x) => x.clause === clause)?.amountKobo ?? null;
  try {
    await createRefund(c.db, { id, reference, order_id: o.id, payment_id: legs[0]?.paymentId ?? q.payments[0]?.id ?? null, amount_kobo: amount, suggested_kobo: suggested, currency: "NGN",
      clause, calculation_json: JSON.stringify(suggestionView(q.suggestion)), reason, asked_on: askedOn, ends_place: endsPlace ? 1 : 0, method, status: "requested",
      legs_json: JSON.stringify(legs), requested_by: c.user.id, requested_at: at, updated_at: at });
  } catch (e) {
    if (/UNIQUE/i.test(String((e as Error)?.message))) throw new ApiError(409, "open", "This order already has a refund in progress. Finish or decline it first.");
    throw e;
  }
  await c.audit("refund.requested", "refund", id, { reference, order: o.reference, naira: amount / 100, suggestedNaira: naira(suggested), clause, method, endsPlace, askedOn });
  const f = (await getRefund(c.db, id))!;
  c.exec.waitUntil(tellLearner(c.env, f, "requested").catch(() => undefined));
  return ok({ refund: refundView(f) });
});

// ---------------- approve / reject ----------------
route("POST", "/api/app/admin/refunds/:id/approve", ["admin"], async (c) => {
  await limit(c, "refund-decide", 60, 3600);
  const f = await loadRefund(c);
  if (f.status !== "requested") throw changed();
  const b = await c.body();
  const note = text(b.note, 500) || null;
  await requireStrongAuth(c, "refund.approve", f.id);
  const self = f.requested_by === c.user.id;
  if (self && (await otherApprovers(c.db, c.user.id, ownerEmail(c.env), !(await getOwnerPolicy(c.db)).restrictUnassigned)) > 0)
    throw new ApiError(403, "second_person", "A different Finance or Super Administrator must approve a refund you requested.");
  const at = nowIso();
  if (!(await moveRefund(c.db, f.id, ["requested"], { status: "approved", approved_by: c.user.id, approved_at: at, self_approved: self ? 1 : 0, decision_note: note }, at))) throw changed();
  await c.audit("refund.approved", "refund", f.id, { reference: f.reference, naira: f.amount_kobo / 100, selfApproved: self, note });
  const now = (await getRefund(c.db, f.id))!;
  c.exec.waitUntil(tellLearner(c.env, now, "approved").catch(() => undefined));
  return ok({ refund: refundView(now) });
});

route("POST", "/api/app/admin/refunds/:id/reject", ["admin"], async (c) => {
  await limit(c, "refund-decide", 60, 3600);
  const f = await loadRefund(c);
  const b = await c.body();
  const ch = new Checker();
  const note = ch.req(b.note, "A reason", 500);
  ch.done();
  // Money already accepted by Paystack cannot be declined here.
  if (!["requested", "approved", "failed"].includes(f.status) || legsOf(f).some((l) => l.refundId && l.status !== "failed")) throw changed();
  const at = nowIso();
  if (!(await moveRefund(c.db, f.id, ["requested", "approved", "failed"], { status: "rejected", rejected_by: c.user.id, rejected_at: at, decision_note: note }, at))) throw changed();
  await c.audit("refund.rejected", "refund", f.id, { reference: f.reference, from: f.status, note });
  const now = (await getRefund(c.db, f.id))!;
  c.exec.waitUntil(tellLearner(c.env, now, "rejected").catch(() => undefined));
  return ok({ refund: refundView(now) });
});

// ---------------- pay it back ----------------
route("POST", "/api/app/admin/refunds/:id/process", ["admin"], async (c) => {
  await limit(c, "refund-process", 30, 3600);
  const f = await loadRefund(c);
  if (f.method !== "paystack") throw new ApiError(400, "invalid", "This is a bank-transfer refund: record the transfer instead.");
  if (!["approved", "failed"].includes(f.status)) throw changed();
  if (!c.env.PAYSTACK_SECRET_KEY) throw new ApiError(503, "not_configured", "Paystack is not set up.");
  await requireStrongAuth(c, "refund.process", f.id);
  const at = nowIso();
  const first = !f.processing_at;
  if (!(await moveRefund(c.db, f.id, ["approved", "failed"], { status: "processing", processed_by: c.user.id, processing_at: f.processing_at ?? at, failure_reason: null }, at))) throw changed();
  const sent = await sendLegs(c.env, { ...f, status: "processing" });
  if (sent.error) {
    await moveRefund(c.db, f.id, ["processing"], { status: "failed", failed_at: nowIso(), failure_reason: sent.error }, nowIso());
    await c.audit("refund.send_failed", "refund", f.id, { reference: f.reference, error: sent.error });
    return ok({ refund: await reload(c, f.id), message: "Paystack did not accept the refund. Nothing more was sent; check the reason and try again." });
  }
  await c.audit("refund.sent", "refund", f.id, { reference: f.reference, legs: sent.legs.map((l) => ({ naira: l.amountKobo / 100, refundId: l.refundId, status: l.status })) });
  if (sent.legs.every((l) => l.status === "processed")) await finishRefund(c.env, f.id, c.user.id);
  else if (first) c.exec.waitUntil(getRefund(c.db, f.id).then((now) => now && tellLearner(c.env, now, "on_its_way")).catch(() => undefined));
  return ok({ refund: await reload(c, f.id), message: "Sent to Paystack. The status updates when Paystack confirms the refund." });
});

route("POST", "/api/app/admin/refunds/:id/record", ["admin"], async (c) => {
  await limit(c, "refund-process", 30, 3600);
  const f = await loadRefund(c);
  if (f.method !== "bank") throw new ApiError(400, "invalid", "This refund goes through Paystack: send it instead.");
  if (f.status !== "approved") throw changed();
  const b = await c.body();
  const ch = new Checker();
  const bankRef = ch.req(b.bankReference, "The bank transfer reference", 100);
  ch.done();
  await requireStrongAuth(c, "refund.record", f.id);
  await saveLegs(c.db, f.id, [], nowIso());
  if (!(await finishRefund(c.env, f.id, c.user.id, bankRef))) throw changed();
  return ok({ refund: await reload(c, f.id) });
});

route("POST", "/api/app/admin/refunds/:id/refresh", ["admin"], async (c) => {
  await limit(c, "refund-refresh", 60, 3600);
  const f = await loadRefund(c);
  if (!["processing", "failed"].includes(f.status) || f.method !== "paystack") throw changed();
  const results = await refreshFromPaystack(c.env, f);
  await c.audit("refund.checked", "refund", f.id, { reference: f.reference, results });
  return ok({ refund: await reload(c, f.id), results });
});
