// Prompt 09: admissions and payments operations.
//
// Finance (area "finance"; reads also for Reporting and Super Administrators):
//   GET  /api/app/admin/payments/exceptions                 the exception queue (needs review first)
//   POST /api/app/admin/payments/exceptions/:id/match       {orderReference, part, reason}: link it; when the money covers the
//                                                           part in naira, it is recorded as that part's payment (authenticator code)
//   POST /api/app/admin/payments/exceptions/:id/refund      {reason, refundReference?}: refunded outside the platform (authenticator code)
//   POST /api/app/admin/payments/exceptions/:id/dismiss     {reason}
//   GET  /api/app/admin/payments/reconciliation?from&to     expected vs received, with totals
//   GET  /api/app/admin/payments/reconciliation/export      the same for the CSV download (authenticator code; audited)
//   GET  /api/app/admin/payments/open-parts                 unpaid parts, for matching a bank statement in the browser
//   POST /api/app/admin/orders/:reference/parts/:part/extension {until, reason}: a new due date for one unpaid part
// Admissions (area "admissions"):
//   GET   /api/app/admin/children-enquiries                 list, filter by status, search
//   PATCH /api/app/admin/children-enquiries/:id             {status?, note?}: new / contacted / closed, notes append-only
// Every change is in audit_log. Error messages are generic; validation messages say what to fix.
import { ApiError, nowIso } from "../../http";
import { Checker, text } from "../../validate";
import { Repo } from "../../repo";
import { programmeName } from "../../../../lib/config.ts";
import { notFound, ok, page, parseJsonCol, requireStrongAuth, route, type Ctx } from "../api";
import { afterPayment, EXCEPTION_LABEL, type ExceptionKind } from "../../routes/payments";
import { MAX_EXTENSION_DAYS, lagosDay } from "../../payment-policy";
import {
  childEnquiryCounts, exceptionCounts, exceptionsInRange, expectedInRange, extendInstalment, getChildEnquiry, getException, listChildEnquiries, listExceptions,
  openParts, receivedInRange, recordExceptionPayment, resolveException, updateChildEnquiry, type ExceptionRow,
} from "../data/payment-ops";
import { refundsInRange } from "../data/refunds";

const resolved = () => new ApiError(409, "resolved", "This exception was already resolved. Reload to see who resolved it.");
const naira = (k: number | null) => (k == null ? null : k / 100);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const limit = (c: Ctx, key: string, n: number, sec: number) => new Repo(c.db).limitOrThrow(`${key}:${c.user.id}`, n, sec);

const exceptionView = (x: ExceptionRow) => ({
  id: x.id, kind: x.kind, label: EXCEPTION_LABEL[x.kind as ExceptionKind] ?? x.kind, provider: x.provider, providerRef: x.provider_ref, status: x.status,
  amount: x.amount_kobo == null ? null : x.amount_kobo / 100, currency: x.currency, expectedNaira: naira(x.expected_kobo), payerEmail: x.payer_email, paidAt: x.paid_at, detail: x.detail,
  orderReference: x.order_reference, part: x.seq, programme: x.programme_slug ? programmeName(x.programme_slug) : null,
  resolution: x.resolved_at ? { note: x.resolution_note, by: x.resolver_name, at: x.resolved_at } : null, notifiedAt: x.notified_at, createdAt: x.created_at,
});
async function openException(c: Ctx) {
  const x = await getException(c.db, c.params.id);
  if (!x) throw notFound("That payment exception");
  if (x.status !== "needs_review") throw resolved();
  return x;
}
const reasonOf = (b: Record<string, unknown>) => {
  const ch = new Checker();
  const reason = ch.req(b.reason, "A reason", 500);
  ch.done();
  return reason;
};

// ---------------- exceptions ----------------
route("GET", "/api/app/admin/payments/exceptions", ["admin"], async (c) => {
  const st = c.url.searchParams.get("status");
  const status = st && ["needs_review", "matched", "refunded", "dismissed"].includes(st) ? st : st === "all" ? null : "needs_review";
  const { limit: l, offset } = page(c.url, 200);
  const counts = Object.fromEntries((await exceptionCounts(c.db)).map((r) => [r.status, r.n]));
  return ok({ exceptions: (await listExceptions(c.db, status, l, offset)).map(exceptionView), counts });
});

route("POST", "/api/app/admin/payments/exceptions/:id/match", ["admin"], async (c) => {
  await limit(c, "exc-act", 60, 3600);
  const x = await openException(c);
  const b = await c.body();
  const ch = new Checker();
  const ref = ch.req(b.orderReference, "The order reference", 40).toUpperCase();
  const part = ch.int(b.part ?? 1, 1, 3, "Part");
  const reason = ch.req(b.reason, "A reason", 500);
  ch.done();
  await requireStrongAuth(c, "payment_exception.match", x.id);
  if (x.kind === "duplicate") throw new ApiError(409, "duplicate", "This money is already recorded. Mark it refunded, or dismiss it.");
  const repo = new Repo(c.db);
  const order = await repo.getOrderByReference(ref);
  if (!order) throw new ApiError(400, "invalid", "No order has that reference.");
  if (order.status === "cancelled") throw new ApiError(409, "cancelled", "That order expired or was cancelled. Match the payment to the learner's new order.");
  const inst = (await repo.instalments(order.id)).find((i) => i.seq === part);
  if (!inst) throw new ApiError(400, "invalid", "That part does not exist for this order.");
  const at = nowIso();
  // The money is credited to the part only when it covers it, in naira, and the part is still unpaid. Otherwise the
  // exception is linked for the record and the part stays unpaid (Finance collects the balance as a bank transfer).
  const credits = (x.currency ?? "NGN") === "NGN" && (x.amount_kobo ?? 0) >= inst.amount_kobo && inst.status !== "paid";
  let paymentId: string | null = null;
  if (credits) {
    paymentId = crypto.randomUUID();
    const recorded = await recordExceptionPayment(c.db, { id: paymentId, orderId: order.id, instalmentId: inst.id, provider: x.provider, providerRef: x.provider_ref, amountKobo: x.amount_kobo!, paidAt: x.paid_at ?? at });
    if (!recorded) throw new ApiError(409, "exists", "A payment with this reference is already recorded.");
  }
  if (!(await resolveException(c.db, x.id, "matched", reason, c.user.id, at, { order_id: order.id, instalment_id: inst.id, payment_id: paymentId })))
    throw resolved();
  await c.audit("payment_exception.matched", "payment_exception", x.id, { order: order.reference, part, credited: credits, naira: naira(x.amount_kobo), reason });
  if (credits) await afterPayment(c.env, repo, inst, x.amount_kobo!, x.provider_ref);
  return ok({ exception: exceptionView((await getException(c.db, x.id))!), credited: credits,
    message: credits ? "Matched and recorded as the payment for this part." : "Linked to the order. The part stays unpaid: the money does not cover it in naira." });
});

route("POST", "/api/app/admin/payments/exceptions/:id/refund", ["admin"], async (c) => {
  await limit(c, "exc-act", 60, 3600);
  const x = await openException(c);
  const b = await c.body();
  const reason = reasonOf(b);
  const refundRef = text(b.refundReference, 80) || null;
  await requireStrongAuth(c, "payment_exception.refund", x.id);
  const note = refundRef ? `${reason} (refund reference ${refundRef})` : reason;
  if (!(await resolveException(c.db, x.id, "refunded", note, c.user.id, nowIso()))) throw resolved();
  await c.audit("payment_exception.refunded", "payment_exception", x.id, { naira: naira(x.amount_kobo), currency: x.currency, reason, refundReference: refundRef });
  return ok({ exception: exceptionView((await getException(c.db, x.id))!) });
});

route("POST", "/api/app/admin/payments/exceptions/:id/dismiss", ["admin"], async (c) => {
  await limit(c, "exc-act", 60, 3600);
  const x = await openException(c);
  const reason = reasonOf(await c.body());
  if (!(await resolveException(c.db, x.id, "dismissed", reason, c.user.id, nowIso()))) throw resolved();
  await c.audit("payment_exception.dismissed", "payment_exception", x.id, { reason });
  return ok({ exception: exceptionView((await getException(c.db, x.id))!) });
});

// ---------------- reconciliation ----------------
function range(c: Ctx) {
  const today = lagosDay(new Date());
  const from = c.url.searchParams.get("from") ?? `${today.slice(0, 8)}01`;
  const to = c.url.searchParams.get("to") ?? today;
  if (!DATE.test(from) || !DATE.test(to) || from > to) throw new ApiError(400, "invalid", "Choose a valid date range (from must not be after to).");
  if (Date.parse(to) - Date.parse(from) > 366 * 86_400_000) throw new ApiError(400, "invalid", "Choose a range of at most one year.");
  return { from, to };
}
async function reconciliation(c: Ctx, from: string, to: string) {
  const [expected, received, exc, refunds] = await Promise.all([expectedInRange(c.db, from, to), receivedInRange(c.db, from, to), exceptionsInRange(c.db, from, to), refundsInRange(c.db, from, to).catch(() => [])]);
  const refundedKobo = refunds.reduce((n, f) => n + f.amount_kobo, 0);
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const expectedKobo = sum(expected.map((e) => e.amount_kobo));
  const expectedPaidKobo = sum(expected.filter((e) => e.status === "paid").map((e) => e.amount_kobo));
  const byProvider = (p: string) => sum(received.filter((r) => r.provider === p).map((r) => r.amount_kobo));
  const review = exc.find((e) => e.status === "needs_review");
  return {
    from, to,
    totals: {
      expectedNaira: expectedKobo / 100, expectedPaidNaira: expectedPaidKobo / 100, expectedOutstandingNaira: (expectedKobo - expectedPaidKobo) / 100,
      receivedNaira: sum(received.map((r) => r.amount_kobo)) / 100, receivedPaystackNaira: byProvider("paystack") / 100, receivedManualNaira: (sum(received.map((r) => r.amount_kobo)) - byProvider("paystack")) / 100,
      payments: received.length, expectedParts: expected.length, exceptionsNeedingReview: review?.n ?? 0, exceptionsNeedingReviewNaira: (review?.kobo ?? 0) / 100,
      // Prompt 10: refunds paid back in the range, and what was received after them.
      refundedNaira: refundedKobo / 100, refunds: refunds.length, netReceivedNaira: (sum(received.map((r) => r.amount_kobo)) - refundedKobo) / 100,
    },
    expected: expected.map((e) => ({ orderReference: e.order_reference, part: e.seq, programme: programmeName(e.programme_slug), method: e.method, due: e.due, naira: e.amount_kobo / 100, status: e.status,
      paidAt: e.paid_at, paidNaira: naira(e.paid_kobo), provider: e.provider, name: e.name, email: e.email })),
    received: received.map((r) => ({ provider: r.provider === "paystack" ? "paystack" : "manual", reference: r.provider_ref, naira: r.amount_kobo / 100, paidAt: r.paid_at, orderReference: r.order_reference, part: r.seq,
      programme: programmeName(r.programme_slug), name: r.name, email: r.email })),
    refunds: refunds.map((f) => ({ reference: f.reference, orderReference: f.order_reference, programme: programmeName(f.programme_slug), method: f.method, refundedAt: f.processed_at, naira: f.amount_kobo / 100,
      clause: f.clause, bankReference: f.bank_reference, name: `${f.first_name} ${f.surname ?? ""}`.trim(), email: f.email })),
  };
}
route("GET", "/api/app/admin/payments/reconciliation", ["admin"], async (c) => {
  await limit(c, "recon", 120, 3600);
  const { from, to } = range(c);
  return ok({ reconciliation: await reconciliation(c, from, to) });
});
// The export: the same figures, after the authenticator code, audited. The browser turns them into the CSV file
// (lib/reconciliation-csv.ts), so the download needs no second request and shows a readable error when refused.
route("GET", "/api/app/admin/payments/reconciliation/export", ["admin"], async (c) => {
  await limit(c, "recon-csv", 30, 3600);
  const { from, to } = range(c);
  await requireStrongAuth(c, "payments.reconciliation_export");
  const r = await reconciliation(c, from, to);
  await c.audit("payments.reconciliation_exported", "report", `${from}..${to}`, { expected: r.expected.length, received: r.received.length });
  return ok({ reconciliation: r });
});

// ---------------- bank statement matching ----------------
// The statement CSV never leaves the browser: the page reads it and compares each credit with the unpaid parts listed
// here (lib/bank-statement.ts). Nothing is stored or recorded; Finance confirms a suggestion with "Record bank transfer"
// (audited).
route("GET", "/api/app/admin/payments/open-parts", ["admin"], async (c) => {
  await limit(c, "stmt", 20, 3600);
  const parts = await openParts(c.db);
  await c.audit("payments.statement_checked", "report", "bank_statement", { openParts: parts.length });
  return ok({ parts: parts.map((p) => ({ orderReference: p.order_reference, seq: p.seq, amountKobo: p.amount_kobo, method: p.method, firstName: p.first_name, surname: p.surname, due: p.due })) });
});

// ---------------- extensions ----------------
route("POST", "/api/app/admin/orders/:reference/parts/:part/extension", ["admin"], async (c) => {
  await limit(c, "extend", 60, 3600);
  const repo = new Repo(c.db);
  const order = await repo.getOrderByReference(c.params.reference);
  if (!order) throw notFound("That order");
  const part = Number(c.params.part);
  const inst = (await repo.instalments(order.id)).find((i) => i.seq === part);
  if (!inst) throw notFound("That part");
  if (inst.status === "paid") throw new ApiError(409, "paid", "That part is already paid.");
  const b = await c.body();
  const ch = new Checker();
  const until = text(b.until, 10);
  const reason = ch.req(b.reason, "A reason", 500);
  const today = lagosDay(new Date());
  if (!DATE.test(until) || until <= today || until > lagosDay(new Date(), MAX_EXTENSION_DAYS)) ch.errors.push(`Choose a new due date after today and at most ${MAX_EXTENSION_DAYS} days ahead.`);
  if (DATE.test(until) && until <= inst.due_date) ch.errors.push("The new date must be later than the original due date.");
  ch.done();
  if (!(await extendInstalment(c.db, inst.id, until, reason, c.user.id, nowIso()))) throw new ApiError(409, "changed", "That part changed. Reload and try again.");
  await c.audit("instalment.extended", "order", order.id, { reference: order.reference, part, from: inst.extended_to ?? inst.due_date, to: until, reason });
  return ok({ part: { seq: part, due: inst.due_date, extendedTo: until } });
});

// ---------------- children's enquiries ----------------
type Note = { at: string; by: string; byName: string | null; text: string; status?: string };
const childView = (e: Awaited<ReturnType<typeof getChildEnquiry>> & object) => ({
  id: e.id, createdAt: e.created_at, parentName: e.parent_name, email: e.email, phone: e.phone, childAge: e.child_age, programme: e.programme_interest, message: e.message,
  status: e.status, notes: parseJsonCol<Note[]>(e.notes_json, []), updatedAt: e.updated_at, updatedBy: e.updater_name,
});
route("GET", "/api/app/admin/children-enquiries", ["admin"], async (c) => {
  await limit(c, "children-view", 240, 3600);
  const st = c.url.searchParams.get("status");
  const { limit: l, offset } = page(c.url, 200);
  const rows = await listChildEnquiries(c.db, { status: st && ["new", "contacted", "closed"].includes(st) ? st : null, q: text(c.url.searchParams.get("q"), 80) || null, limit: l, offset });
  return ok({ enquiries: rows.map((r) => childView(r)), counts: Object.fromEntries((await childEnquiryCounts(c.db)).map((r) => [r.status, r.n])) });
});
route("PATCH", "/api/app/admin/children-enquiries/:id", ["admin"], async (c) => {
  await limit(c, "children-edit", 120, 3600);
  const e = await getChildEnquiry(c.db, c.params.id);
  if (!e) throw notFound("That enquiry");
  const b = await c.body();
  const ch = new Checker();
  const status = b.status === undefined ? e.status : ch.oneOf(b.status, ["new", "contacted", "closed"] as const, "a status");
  const note = text(b.note, 1000);
  if (status === e.status && !note) ch.errors.push("Change the status or write a note.");
  ch.done();
  const at = nowIso();
  const notes = parseJsonCol<Note[]>(e.notes_json, []);
  if (note || status !== e.status) notes.push({ at, by: c.user.id, byName: c.user.full_name ?? null, text: note, ...(status !== e.status ? { status } : {}) });
  if (notes.length > 100) throw new ApiError(400, "invalid", "This enquiry has too many notes.");
  if (!(await updateChildEnquiry(c.db, e.id, status, JSON.stringify(notes), c.user.id, at, e.updated_at))) throw new ApiError(409, "changed", "Someone else updated this enquiry. Reload and try again.");
  await c.audit("children_enquiry.updated", "children_enquiry", e.id, { from: e.status, to: status, noted: !!note });
  return ok({ enquiry: childView((await getChildEnquiry(c.db, e.id))!) });
});
