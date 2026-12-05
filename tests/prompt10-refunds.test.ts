// PROMPT 10: refunds. Behaviour only: the Refund Policy calculator, then the real Worker (Miniflare) with its D1, signed
// Paystack webhooks and a mocked Paystack refund API (nothing is ever charged or refunded), as each administrator group.
//   1. the calculator follows the Refund Policy (lib/legal.ts sections 2, 3, 4, 7);
//   2. a Paystack refund: quote, request, second-person approval with the authenticator code, sent through the Paystack
//      refund API, confirmed by Paystack's refund.processed event; order cancelled, enrolment withdrawn, content closed;
//      the learner sees it in Payment history and is emailed at each step; every step audited; reports include it;
//   3. a bank refund under section 3 (classes delivered), recorded by hand; future classes cancelled;
//   4. Paystack refusing, then a retry, a refund.failed event (Finance told) and a status check;
//   5. declining a request; a sole administrator may approve their own request (flagged); a duplicate refund keeps the place.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { SECRETS, learner, registration, startWorker } from "./worker-harness.ts";
import { signIn as helperSignIn, type Session } from "./lms-helpers.ts";
import { stepOf, totpAt } from "../src/server/lms/mfa-crypto.ts";
import { paystackFeeEstimate, suggestRefund, type RefundFacts } from "../lib/refund-policy.ts";
import { reconciliationCsv, type ReconExport } from "../lib/reconciliation-csv.ts";

type W = Awaited<ReturnType<typeof startWorker>>;
type Reg = { reference: string; parts: { seq: number; naira: number; due: string }[]; email: string };
type RefundOut = { id: string; reference: string; status: string; amountNaira: number; selfApproved: boolean; endsPlace: boolean; legs: { paystackRefundId: string | null; status: string }[]; failureReason: string | null };
const OWNER = "p10-owner@example.com";
const FIN = "p10-finance@example.com";
const FIN_MFA = "p10-finance-mfa@example.com";
const ADM = "p10-admissions@example.com";
const MFA_KEY = Buffer.alloc(32, 9).toString("base64");

// The mocked Paystack refund API: "ok" queues the refund, "refuse" answers 400.
let paystackMode: "ok" | "refuse" = "ok";
let nextRefundId = 5000;
let statusAnswer = "processed";
const mock = (req: Request, body: string) => {
  const u = new URL(req.url);
  if (u.host !== "api.paystack.co") return undefined;
  if (u.pathname === "/refund" && req.method === "POST") {
    if (paystackMode === "refuse") return Response.json({ status: false, message: "Transaction has been fully reversed" }, { status: 400 });
    const j = JSON.parse(body);
    return Response.json({ status: true, message: "Refund has been queued for processing", data: { id: ++nextRefundId, status: "pending", amount: j.amount, transaction: { reference: j.transaction } } });
  }
  if (u.pathname.startsWith("/refund/")) return Response.json({ status: true, message: "Refund retrieved", data: { id: Number(u.pathname.split("/")[2]), status: statusAnswer } });
  return undefined;
};

let w: W;
let owner: Session, finance: Session, financeMfa: Session, admissions: Session;
const db = async () => w.db();
const resetLimits = async () => { await (await db()).prepare("DELETE FROM rate_limits").run(); };
const signIn = async (x: W, email: string) => { await (await x.db()).prepare("DELETE FROM rate_limits").run(); return helperSignIn(x, email); };
async function strong(x: W, email: string) {
  const s = await signIn(x, email);
  const secret = (await s.json<{ secret: string }>("POST", "/api/auth/mfa/setup")).secret;
  await s.json("POST", "/api/auth/mfa/enable", { code: await totpAt(secret, stepOf(Date.now())) });
  return s;
}
const sql = async <T = Record<string, unknown>>(q: string, ...v: unknown[]) => (await (await db()).prepare(q).bind(...v).all<T>()).results;
const audits = async (action: string) => sql<{ actor_id: string | null; target_id: string; detail: string }>("SELECT actor_id, target_id, detail FROM audit_log WHERE action = ?1 ORDER BY at", action);
const mails = (x: W, needle: string, to?: string) => x.calls.filter((c) => c.url.includes("api.resend.com") && c.body.includes(needle) && (!to || c.body.includes(to)));
const sign = (body: string) => createHmac("sha512", SECRETS.PAYSTACK_SECRET_KEY).update(body).digest("hex");
const event = (x: W, name: string, data: Record<string, unknown>) => {
  const body = JSON.stringify({ event: name, data });
  return x.fetchApi("/api/paystack/webhook", { method: "POST", headers: { "content-type": "application/json", "x-paystack-signature": sign(body), origin: "https://api.paystack.co" }, body });
};
let n = 0;
async function paidOrder(x: W, over: Record<string, unknown> = {}, feeKobo: number | null = 150_000): Promise<Reg> {
  await (await x.db()).prepare("DELETE FROM rate_limits").run();
  const email = `p10-${++n}-${Math.random().toString(36).slice(2, 7)}@example.com`;
  const r = await x.post("/api/register", registration({ plan: "full", idempotencyKey: crypto.randomUUID(), learner: learner({ email, firstName: "Amaka", surname: `Obi${n}` }), ...over }), { "cf-connecting-ip": `198.18.1.${n}` });
  assert.equal(r.status, 200, await r.clone().text());
  const reg = { ...(await r.json() as Omit<Reg, "email">), email };
  const amount = reg.parts[0].naira * 100;
  const e = await event(x, "charge.success", { id: 70_000 + n, status: "success", reference: `${reg.reference}-P1-A001`, amount, currency: "NGN", paid_at: new Date().toISOString(), ...(feeKobo == null ? {} : { fees: feeKobo }) });
  assert.equal(e.status, 200);
  assert.ok(await x.waitFor(async () => ((await (await x.db()).prepare("SELECT status FROM orders WHERE reference = ?1").bind(reg.reference).first<{ status: string }>())?.status) === "paid"));
  return reg;
}
const quote = (s: Session, ref: string, askedOn?: string) => s.json<{ suggestion: { recommended: string | null; amountNaira: number; maxNaira: number; clauses: { clause: string; eligible: boolean; amountNaira: number | null }[];
  facts: { feesNaira: number; feesEstimated: boolean; delivered: number; planned: number | null; firstSessionOn: string | null } }; paystackMaxNaira: number; openRefund: boolean }>("GET", `/api/app/admin/orders/${ref}/refund-quote${askedOn ? `?askedOn=${askedOn}` : ""}`);
const lagos = (days = 0) => new Date(Date.now() + 3600_000 + days * 86_400_000).toISOString().slice(0, 10);

before(async () => {
  w = await startWorker({ env: { ...SECRETS, OWNER_EMAIL: OWNER, MFA_ENCRYPTION_KEY: MFA_KEY, MFA_ENFORCE_ADMINS: "false" }, mock });
  owner = await strong(w, OWNER);
  await owner.json("POST", "/api/app/owner/bootstrap");
  const mk = (email: string, adminRole: string) => owner.json("POST", "/api/app/admin/users", { email, role: "admin", adminRole, fullName: email.split("@")[0], sendInvite: false });
  await mk(FIN, "finance"); await mk(FIN_MFA, "finance"); await mk(ADM, "admissions");
  finance = await signIn(w, FIN);
  financeMfa = await strong(w, FIN_MFA);
  admissions = await signIn(w, ADM);
});
after(async () => { await w.dispose(); });

// ------------------------------------------------------------------------------- 1. the calculator ----
test("calculator: sections 2, 3, 4 and 7 of the Refund Policy, with Paystack's fee", () => {
  assert.equal(paystackFeeEstimate(200_000), 3_000, "under ₦2,500: 1.5%, no ₦100");
  assert.equal(paystackFeeEstimate(1_000_000), 25_000, "1.5% + ₦100");
  assert.equal(paystackFeeEstimate(45_000_000), 200_000, "capped at ₦2,000");
  const base: RefundFacts = { totalKobo: 45_000_000, paidKobo: 45_000_000, refundedKobo: 0, feesKobo: 200_000, feesEstimated: false, firstPaidOn: "2026-12-01", firstSessionOn: null, delivered: 0, planned: null, askedOn: "2026-12-05" };
  const a = suggestRefund(base);
  assert.equal(a.recommended, "2");
  assert.equal(a.amountKobo, 44_800_000, "full fee less the payment charges");
  // Day 8: outside section 2; no class yet, so section 3 cannot apply either: no cash refund suggested.
  const b = suggestRefund({ ...base, askedOn: "2026-12-09" });
  assert.equal(b.recommended, null);
  assert.equal(b.amountKobo, 0);
  assert.equal(b.clauses.find((c) => c.clause === "4")!.amountKobo, 45_000_000, "section 4 with nothing delivered: everything paid");
  // After the first class: section 3 refunds the classes not delivered, measured against the fee.
  const c = suggestRefund({ ...base, firstSessionOn: "2026-12-03", delivered: 4, planned: 40, askedOn: "2026-12-10" });
  assert.equal(c.recommended, "3");
  assert.equal(c.amountKobo, 40_500_000);
  assert.equal(c.clauses.find((x) => x.clause === "2")!.eligible, false, "asked after the first class");
  // Paid half so far, a quarter delivered: what was paid above the delivered value comes back.
  assert.equal(suggestRefund({ ...base, paidKobo: 22_500_000, firstSessionOn: "2026-12-03", delivered: 10, planned: 40, askedOn: "2026-12-10" }).amountKobo, 11_250_000);
  // 15 days after the first class: no cash refund.
  assert.equal(suggestRefund({ ...base, firstSessionOn: "2026-12-03", delivered: 4, planned: 40, askedOn: "2026-12-19" }).recommended, null);
  assert.equal(c.clauses.find((x) => x.clause === "7")!.amountKobo, null, "section 7: Finance enters the duplicate's amount");
  assert.equal(suggestRefund({ ...base, refundedKobo: 45_000_000 }).maxKobo, 0, "nothing left to refund");
});

// ------------------------------------------------------------------------- 2. a Paystack refund ----
test("Paystack refund: quote, request, second-person approval, Paystack refund API, refund.processed; place ends; learner sees it; audited", async () => {
  const reg = await paidOrder(w);
  const paid = reg.parts[0].naira;
  assert.equal((await admissions.send("GET", `/api/app/admin/orders/${reg.reference}/refund-quote`)).status, 403, "admissions cannot see refund figures");
  const q = await quote(finance, reg.reference);
  assert.equal(q.suggestion.recommended, "2");
  assert.equal(q.suggestion.facts.feesNaira, 1500);
  assert.equal(q.suggestion.facts.feesEstimated, false, "the fee came from the Paystack charge");
  assert.equal(q.suggestion.amountNaira, paid - 1500);
  assert.equal(q.paystackMaxNaira, paid);

  const body = { orderReference: reg.reference, clause: "2", amountNaira: q.suggestion.amountNaira, method: "paystack", reason: "Changed her mind on day 1", askedOn: lagos() };
  assert.equal((await admissions.send("POST", "/api/app/admin/refunds", body)).status, 403);
  assert.equal((await financeMfa.send("POST", "/api/app/admin/refunds", { ...body, amountNaira: paid + 1 })).status, 400, "never more than was paid");
  assert.equal((await financeMfa.send("POST", "/api/app/admin/refunds", { ...body, reason: "" })).status, 400);
  const { refund } = await financeMfa.json<{ refund: RefundOut }>("POST", "/api/app/admin/refunds", body);
  assert.equal(refund.status, "requested");
  assert.equal(refund.endsPlace, true);
  assert.equal((await finance.send("POST", "/api/app/admin/refunds", body)).status, 409, "one open refund per order");
  assert.ok(await w.waitFor(() => mails(w, "We have your refund request", reg.email).length === 1));

  // The requester cannot approve (others can); a plain session cannot approve; the owner (strong) can.
  const self = await financeMfa.send("POST", `/api/app/admin/refunds/${refund.id}/approve`, {});
  assert.equal(self.status, 403);
  assert.equal((await self.json() as { error: string }).error, "second_person");
  const weak = await finance.send("POST", `/api/app/admin/refunds/${refund.id}/approve`, {});
  assert.equal((await weak.json() as { error: string }).error, "mfa_step_required");
  const ap = await owner.json<{ refund: RefundOut }>("POST", `/api/app/admin/refunds/${refund.id}/approve`, { note: "Within 7 days" });
  assert.equal(ap.refund.status, "approved");
  assert.equal(ap.refund.selfApproved, false);
  assert.ok(await w.waitFor(() => mails(w, "Your refund has been approved", reg.email).length === 1));

  assert.equal((await finance.send("POST", `/api/app/admin/refunds/${refund.id}/process`, {})).status, 403, "sending money needs the authenticator code");
  const pr = await financeMfa.json<{ refund: RefundOut }>("POST", `/api/app/admin/refunds/${refund.id}/process`, {});
  assert.equal(pr.refund.status, "processing");
  const call = w.calls.filter((c) => c.url === "https://api.paystack.co/refund").at(-1)!;
  assert.deepEqual({ ...JSON.parse(call.body), merchant_note: undefined, customer_note: undefined },
    { transaction: `${reg.reference}-P1-A001`, amount: q.suggestion.amountNaira * 100, currency: "NGN", merchant_note: undefined, customer_note: undefined });
  assert.equal(call.headers.authorization, `Bearer ${SECRETS.PAYSTACK_SECRET_KEY}`);
  const refundId = pr.refund.legs[0].paystackRefundId!;
  assert.ok(await w.waitFor(() => mails(w, "Your refund is on its way", reg.email).length === 1));
  assert.equal((await sql<{ status: string }>("SELECT status FROM orders WHERE reference = ?1", reg.reference))[0].status, "paid", "nothing changes until Paystack confirms");

  // Paystack confirms (twice: the second delivery changes nothing).
  for (let i = 0; i < 2; i++) assert.equal((await event(w, "refund.processed", { id: Number(refundId), status: "processed", transaction_reference: `${reg.reference}-P1-A001`, amount: q.suggestion.amountNaira * 100 })).status, 200);
  assert.ok(await w.waitFor(async () => (await sql<{ status: string }>("SELECT status FROM refunds WHERE id = ?1", refund.id))[0].status === "processed"));
  const [o] = await sql<{ status: string; refunded_kobo: number; refunded_at: string | null }>("SELECT status, refunded_kobo, refunded_at FROM orders WHERE reference = ?1", reg.reference);
  assert.equal(o.status, "cancelled");
  assert.equal(o.refunded_kobo, q.suggestion.amountNaira * 100, "counted once");
  assert.equal((await sql<{ status: string }>("SELECT e.status FROM enrolments e JOIN users u ON u.id = e.student_id WHERE u.email = ?1", reg.email))[0].status, "withdrawn");
  assert.ok(await w.waitFor(() => mails(w, "Your refund has been paid", reg.email).some((m) => m.body.includes("has now ended"))));
  const processed = (await audits("refund.processed")).find((a) => a.target_id === refund.id)!;
  assert.equal(processed.actor_id, null, "confirmed by Paystack, not a person");
  for (const a of ["refund.requested", "refund.approved", "refund.sent", "admin.mfa_step_refused"]) assert.ok((await audits(a)).length >= 1, a);

  // The learner: refund in Payment history, a notice instead of the content.
  const student = await signIn(w, reg.email);
  const pay = await student.json<{ orders: { reference: string; refundedNaira: number; outstandingNaira: number }[]; refunds: { reference: string; status: string; naira: number }[] }>("GET", "/api/app/student/payments");
  assert.deepEqual(pay.refunds.map((r) => [r.reference, r.status, r.naira]), [[refund.reference, "processed", q.suggestion.amountNaira]]);
  assert.equal(pay.orders.find((x) => x.reference === reg.reference)?.refundedNaira, q.suggestion.amountNaira);
  assert.equal((await student.json<{ payment: { accessEnded: boolean } }>("GET", "/api/app/student/overview")).payment.accessEnded, true);
  const res = await student.send("GET", "/api/app/resources");
  assert.equal(res.status, 403);
  assert.equal((await res.json() as { error: string }).error, "access_ended");
  assert.equal((await student.send("GET", "/api/app/programmes/cloud/courses")).status, 403);

  // Reports.
  const fin = (await finance.json<{ finance: { refundedNaira: number; netRevenueNaira: number; revenueNaira: number } }>("GET", "/api/app/admin/finance")).finance;
  assert.ok(fin.refundedNaira >= q.suggestion.amountNaira);
  assert.equal(fin.netRevenueNaira, fin.revenueNaira - fin.refundedNaira);
  const rec = (await finance.json<{ reconciliation: ReconExport & { totals: { refundedNaira: number; netReceivedNaira: number } } }>("GET", `/api/app/admin/payments/reconciliation?from=${lagos(-1)}&to=${lagos(1)}`)).reconciliation;
  assert.ok(rec.refunds!.some((r) => r.reference === refund.reference));
  assert.equal(rec.totals.netReceivedNaira, rec.totals.receivedNaira - rec.totals.refundedNaira);
  assert.match(reconciliationCsv(rec), new RegExp(`"Refunded","${reg.reference}","${refund.reference}"`));
});

// --------------------------------------------------------------- 3. bank refund under section 3 ----
test("bank refund (section 3): classes delivered count against the fee; recorded with the bank reference; future classes cancelled", async () => {
  const reg = await paidOrder(w, {}, null);
  const [e] = await sql<{ id: string; student_id: string }>("SELECT e.id, e.student_id FROM enrolments e JOIN users u ON u.id = e.student_id WHERE u.email = ?1", reg.email);
  const at = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
  const d = await db();
  await d.batch([
    d.prepare("INSERT INTO timetables (id, enrolment_id, weekday, start_time, duration_min, effective_from, created_by, created_at) VALUES ('tt1', ?1, 1, '10:00', 60, ?2, 'x', ?3), ('tt2', ?1, 4, '10:00', 60, ?2, 'x', ?3)").bind(e.id, lagos(-6), at(-6)),
    ...[-5, -3, -1].map((n, i) => d.prepare("INSERT INTO class_sessions (id, enrolment_id, timetable_id, student_id, starts_at, ends_at, status, created_at) VALUES (?1, ?2, 'tt1', ?3, ?4, ?4, 'completed', ?4)").bind(`cs${i}`, e.id, e.student_id, at(n))),
    d.prepare("INSERT INTO class_sessions (id, enrolment_id, timetable_id, student_id, starts_at, ends_at, status, created_at) VALUES ('cs-future', ?1, 'tt2', ?2, ?3, ?3, 'scheduled', ?3)").bind(e.id, e.student_id, at(2)),
  ]);
  const q = await quote(finance, reg.reference);
  assert.equal(q.suggestion.recommended, "3");
  assert.equal(q.suggestion.facts.delivered, 3);
  assert.equal(q.suggestion.facts.planned, Math.round(2 * 4 * 52 / 12), "2 classes a week for 4 months");
  assert.equal(q.suggestion.facts.feesEstimated, true, "no fee recorded for this charge: Paystack's published fee is used");
  const total = reg.parts[0].naira * 100;
  const expected = Math.round(total - total * 3 / Math.round(2 * 4 * 52 / 12)) / 100;
  assert.equal(q.suggestion.amountNaira, expected);

  const { refund } = await finance.json<{ refund: RefundOut }>("POST", "/api/app/admin/refunds", { orderReference: reg.reference, clause: "3", amountNaira: expected, method: "bank", reason: "Relocating abroad", askedOn: lagos() });
  await financeMfa.json("POST", `/api/app/admin/refunds/${refund.id}/approve`, {});
  assert.equal((await financeMfa.send("POST", `/api/app/admin/refunds/${refund.id}/process`, {})).status, 400, "a bank refund is recorded, not sent");
  assert.equal((await financeMfa.send("POST", `/api/app/admin/refunds/${refund.id}/record`, {})).status, 400, "the transfer reference is required");
  const done = await financeMfa.json<{ refund: RefundOut & { bankReference: string } }>("POST", `/api/app/admin/refunds/${refund.id}/record`, { bankReference: "GTB-TRF-0091" });
  assert.equal(done.refund.status, "processed");
  assert.equal(done.refund.bankReference, "GTB-TRF-0091");
  assert.equal((await sql<{ status: string }>("SELECT status FROM class_sessions WHERE id = 'cs-future'"))[0].status, "cancelled");
  assert.equal((await sql<{ status: string }>("SELECT status FROM class_sessions WHERE id = 'cs0'"))[0].status, "completed", "delivered classes stay on record");
  assert.equal((await sql<{ n: number }>("SELECT COUNT(*) AS n FROM timetables WHERE enrolment_id = ?1 AND effective_to IS NULL", e.id))[0].n, 0, "the weekly timetable ends");
  assert.ok(await w.waitFor(() => mails(w, "GTB-TRF-0091", reg.email).length === 1), "the learner gets the transfer reference");
  assert.equal((await financeMfa.send("POST", `/api/app/admin/refunds/${refund.id}/record`, { bankReference: "AGAIN" })).status, 409, "recorded once");
});

// ------------------------------------------------- 4. Paystack refuses, retry, refund.failed, status check ----
test("Paystack trouble: a refusal is kept as failed (nothing resent), a retry works, refund.failed tells Finance, a status check finishes it", async () => {
  const reg = await paidOrder(w);
  const q = await quote(finance, reg.reference);
  const { refund } = await finance.json<{ refund: RefundOut }>("POST", "/api/app/admin/refunds", { orderReference: reg.reference, clause: "2", amountNaira: q.suggestion.amountNaira, method: "paystack", reason: "Changed mind", askedOn: lagos() });
  await financeMfa.json("POST", `/api/app/admin/refunds/${refund.id}/approve`, {});
  paystackMode = "refuse";
  const r1 = await financeMfa.json<{ refund: RefundOut; message: string }>("POST", `/api/app/admin/refunds/${refund.id}/process`, {});
  assert.equal(r1.refund.status, "failed");
  assert.match(r1.refund.failureReason ?? "", /Paystack refused \(400\)/);
  paystackMode = "ok";
  const r2 = await financeMfa.json<{ refund: RefundOut }>("POST", `/api/app/admin/refunds/${refund.id}/process`, {});
  assert.equal(r2.refund.status, "processing");
  assert.equal((await financeMfa.send("POST", `/api/app/admin/refunds/${refund.id}/reject`, { note: "x" })).status, 409, "money on its way cannot be declined");

  const before = mails(w, "Refund needs attention").length;
  await event(w, "refund.failed", { id: Number(r2.refund.legs[0].paystackRefundId), status: "failed" });
  assert.ok(await w.waitFor(async () => (await sql<{ status: string }>("SELECT status FROM refunds WHERE id = ?1", refund.id))[0].status === "failed"));
  assert.ok(await w.waitFor(() => mails(w, "Refund needs attention").length > before && mails(w, "Refund needs attention").some((m) => m.body.includes(FIN))));
  const r3 = await financeMfa.json<{ refund: RefundOut }>("POST", `/api/app/admin/refunds/${refund.id}/process`, {});
  assert.equal(r3.refund.status, "processing");
  const sends = w.calls.filter((c) => c.url === "https://api.paystack.co/refund" && JSON.parse(c.body).transaction === `${reg.reference}-P1-A001`);
  assert.equal(sends.length, 3, "refused once, sent, sent again after the failure");
  statusAnswer = "processed";
  const chk = await finance.json<{ refund: RefundOut; results: string[] }>("POST", `/api/app/admin/refunds/${refund.id}/refresh`, {});
  assert.deepEqual(chk.results, ["processed"]);
  assert.ok(await w.waitFor(async () => (await sql<{ status: string }>("SELECT status FROM refunds WHERE id = ?1", refund.id))[0].status === "processed"));
});

// ---------------------------------------------- 5. decline; sole approver; duplicate keeps the place ----
test("declining tells the learner the reason and frees the order; a duplicate refund (section 7) keeps the learner's place", async () => {
  const reg = await paidOrder(w);
  const { refund } = await finance.json<{ refund: RefundOut }>("POST", "/api/app/admin/refunds", { orderReference: reg.reference, clause: "3", amountNaira: 1000, method: "bank", reason: "Asked late", askedOn: lagos() });
  assert.equal((await finance.send("POST", `/api/app/admin/refunds/${refund.id}/reject`, {})).status, 400, "a reason is required");
  const rj = await finance.json<{ refund: RefundOut }>("POST", `/api/app/admin/refunds/${refund.id}/reject`, { note: "Outside the 14-day period after the first class" });
  assert.equal(rj.refund.status, "rejected");
  assert.ok(await w.waitFor(() => mails(w, "Outside the 14-day period", reg.email).length === 1));
  assert.ok((await audits("refund.rejected")).some((a) => a.target_id === refund.id));
  assert.equal((await quote(finance, reg.reference)).openRefund, false);

  // Section 7: refund ₦5,000 of a duplicate; the learner keeps their place and access.
  const dup = await finance.json<{ refund: RefundOut }>("POST", "/api/app/admin/refunds", { orderReference: reg.reference, clause: "7", amountNaira: 5000, method: "paystack", reason: "Charged twice", askedOn: lagos() });
  assert.equal(dup.refund.endsPlace, false);
  await financeMfa.json("POST", `/api/app/admin/refunds/${dup.refund.id}/approve`, {});
  const sent = await financeMfa.json<{ refund: RefundOut }>("POST", `/api/app/admin/refunds/${dup.refund.id}/process`, {});
  await event(w, "refund.processed", { id: Number(sent.refund.legs[0].paystackRefundId), status: "processed" });
  assert.ok(await w.waitFor(async () => (await sql<{ status: string }>("SELECT status FROM refunds WHERE id = ?1", dup.refund.id))[0].status === "processed"));
  const [o] = await sql<{ status: string; refunded_kobo: number }>("SELECT status, refunded_kobo FROM orders WHERE reference = ?1", reg.reference);
  assert.deepEqual([o.status, o.refunded_kobo], ["paid", 500_000]);
  const student = await signIn(w, reg.email);
  assert.equal((await student.send("GET", "/api/app/resources")).status, 200, "content stays open");
});

test("a sole administrator may approve their own request (flagged as self-approved)", async () => {
  const solo = await startWorker({ env: { ...SECRETS, OWNER_EMAIL: "solo-owner@example.com", MFA_ENCRYPTION_KEY: MFA_KEY, MFA_ENFORCE_ADMINS: "false" }, mock });
  try {
    const me = await strong(solo, "solo-owner@example.com");
    await me.json("POST", "/api/app/owner/bootstrap");
    const reg = await paidOrder(solo);
    const { refund } = await me.json<{ refund: RefundOut }>("POST", "/api/app/admin/refunds", { orderReference: reg.reference, clause: "4", amountNaira: reg.parts[0].naira, method: "bank", reason: "Programme cancelled", askedOn: lagos() });
    const ap = await me.json<{ refund: RefundOut }>("POST", `/api/app/admin/refunds/${refund.id}/approve`, {});
    assert.equal(ap.refund.status, "approved");
    assert.equal(ap.refund.selfApproved, true);
    const audit = await (await solo.db()).prepare("SELECT detail FROM audit_log WHERE action = 'refund.approved'").first<{ detail: string }>();
    assert.equal(JSON.parse(audit!.detail).selfApproved, true);
  } finally { await solo.dispose(); }
});
