// PROMPT 09: admissions and payments. Behaviour only: the real Worker (Miniflare), its D1, signed Paystack webhooks
// (mocked Paystack, nothing is ever charged), the scheduled job, and the admin API as each administrator group.
//   1. exception queue: short, wrong-currency, unknown-reference and duplicate charges are saved as "needs review",
//      Finance is emailed, and match / refund / dismiss work (authenticator code where money moves) and are audited;
//   2. abandoned orders: one reminder at day 7, expired at day 14, and an expired order's pay link is refused;
//   3. overdue parts: reminder at +3 days, banner at +7, learning content paused at +14, lifted by an extension;
//   4. reconciliation totals and CSV, bank statement suggestions;
//   5. children's enquiries: list, filter, status and notes (Admissions yes, Finance no), audited;
//   6. legacy Sheet checkout: with a live Paystack key the Worker only mirrors the registration (no Sheet email).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { SECRETS, learner, registration, startWorker } from "./worker-harness.ts";
import { signIn as helperSignIn, type Session } from "./lms-helpers.ts";
import { stepOf, totpAt } from "../src/server/lms/mfa-crypto.ts";
import { lagosDay } from "../src/server/payment-policy.ts";
import { parseCsv, suggestMatches, type OpenPart } from "../lib/bank-statement.ts";
import { reconciliationCsv, type ReconExport } from "../lib/reconciliation-csv.ts";

type W = Awaited<ReturnType<typeof startWorker>>;
type Reg = { reference: string; parts: { seq: number; naira: number; due: string }[] };
const OWNER = "p9-owner@example.com";
const FIN = "p9-finance@example.com";
const FIN_STRONG = "p9-finance-mfa@example.com";
const ADM = "p9-admissions@example.com";
const MFA_KEY = Buffer.alloc(32, 7).toString("base64");
let w: W;
let finance: Session, financeMfa: Session, admissions: Session;

const db = async () => w.db();
const resetLimits = async () => { await (await db()).prepare("DELETE FROM rate_limits").run(); };
const signIn = async (email: string) => { await resetLimits(); return helperSignIn(w, email); };
async function strong(email: string) {
  const s = await signIn(email);
  const secret = (await s.json<{ secret: string }>("POST", "/api/auth/mfa/setup")).secret;
  await s.json("POST", "/api/auth/mfa/enable", { code: await totpAt(secret, stepOf(Date.now())) });
  return s;
}
const sql = async <T = Record<string, unknown>>(q: string, ...v: unknown[]) => (await (await db()).prepare(q).bind(...v).all<T>()).results;
const audits = async (action: string) => (await sql<{ target_id: string; detail: string }>("SELECT target_id, detail FROM audit_log WHERE action = ?1 ORDER BY at", action));
const mails = (needle: string) => w.calls.filter((c) => c.url.includes("api.resend.com") && c.body.includes(needle));
const sign = (body: string, key = SECRETS.PAYSTACK_SECRET_KEY) => createHmac("sha512", key).update(body).digest("hex");
const webhook = (data: Record<string, unknown>) => {
  const body = JSON.stringify({ event: "charge.success", data: { status: "success", paid_at: new Date().toISOString(), ...data } });
  return w.fetchApi("/api/paystack/webhook", { method: "POST", headers: { "content-type": "application/json", "x-paystack-signature": sign(body), origin: "https://api.paystack.co" }, body });
};
let n = 0;
async function register(over: Record<string, unknown> = {}, email = `p9-${++n}-${Math.random().toString(36).slice(2, 7)}@example.com`) {
  await resetLimits();
  const r = await w.post("/api/register", registration({ plan: "parts", idempotencyKey: crypto.randomUUID(), learner: learner({ email, firstName: "Chidi", surname: `Okafor${n}` }), ...over }), { "cf-connecting-ip": `198.19.0.${n}` });
  assert.equal(r.status, 200, await r.clone().text());
  return { ...(await r.json() as Reg), email };
}
const attemptRef = (reg: Reg) => `${reg.reference}-P1-A001`;
const kobo = (naira: number) => naira * 100;
// The scheduled job's payment slot (06:00 UTC) on the given UTC date.
const sixAm = (d: Date) => new Date(`${d.toISOString().slice(0, 10)}T06:00:00Z`);
const runPayments = async (at: Date) => { await (await w.mf.getWorker()).scheduled({ cron: "*/5 * * * *", scheduledTime: at }); };
const exceptions = async (s: Session, status = "all") => (await s.json<{ exceptions: { id: string; kind: string; status: string; orderReference: string | null; amount: number; currency: string; providerRef: string }[]; counts: Record<string, number> }>("GET", `/api/app/admin/payments/exceptions?status=${status}`));

before(async () => {
  w = await startWorker({ env: { ...SECRETS, OWNER_EMAIL: OWNER, MFA_ENCRYPTION_KEY: MFA_KEY, MFA_ENFORCE_ADMINS: "false" } });
  const owner = await strong(OWNER);
  await owner.json("POST", "/api/app/owner/bootstrap");
  const mk = (email: string, adminRole: string) => owner.json("POST", "/api/app/admin/users", { email, role: "admin", adminRole, fullName: email.split("@")[0], sendInvite: false });
  await mk(FIN, "finance");
  await mk(FIN_STRONG, "finance");
  await mk(ADM, "admissions");
  finance = await signIn(FIN);
  financeMfa = await strong(FIN_STRONG);
  admissions = await signIn(ADM);
});
after(async () => { await w.dispose(); });

// ------------------------------------------------------------------------------------ 1. exception queue ----
test("exceptions: short, wrong-currency, unknown-reference and duplicate charges are queued once as needs review, and Finance is emailed", async () => {
  const short = await register();
  const usd = await register();
  const dup = await register();
  const p1 = (r: Reg) => kobo(r.parts[0].naira);
  const before = mails("Payment needs review").length;

  assert.equal((await webhook({ id: 9101, reference: attemptRef(short), amount: p1(short) - 100_000, currency: "NGN", customer: { email: short.email } })).status, 200);
  // Paystack retries the same event: still one exception, one email per recipient.
  assert.equal((await webhook({ id: 9101, reference: attemptRef(short), amount: p1(short) - 100_000, currency: "NGN" })).status, 200);
  assert.equal((await webhook({ id: 9102, reference: attemptRef(usd), amount: 15_000, currency: "USD" })).status, 200);
  assert.equal((await webhook({ id: 9103, reference: "SMA-NOSUCHORDER1-P1-A001", amount: 5_000_000, currency: "NGN" })).status, 200);
  // A part paid in full, then paid again under a second checkout reference: the money is kept on record, and queued.
  assert.equal((await webhook({ id: 9104, reference: attemptRef(dup), amount: p1(dup), currency: "NGN" })).status, 200);
  assert.equal((await webhook({ id: 9105, reference: `${dup.reference}-P1-A002`, amount: p1(dup), currency: "NGN" })).status, 200);

  const list = await exceptions(finance, "needs_review");
  const byKind = (k: string) => list.exceptions.filter((x) => x.kind === k);
  assert.equal(byKind("short").filter((x) => x.orderReference === short.reference).length, 1, "one short exception despite the retry");
  assert.equal(byKind("currency").find((x) => x.orderReference === usd.reference)?.currency, "USD");
  assert.ok(byKind("unknown_reference").some((x) => x.providerRef === "SMA-NOSUCHORDER1-P1-A001"));
  assert.ok(byKind("duplicate").some((x) => x.orderReference === dup.reference));
  assert.ok(list.counts.needs_review >= 4);
  // The short and wrong-currency payments did not admit anyone; the duplicate's money is recorded.
  const [o] = await sql<{ status: string }>("SELECT status FROM orders WHERE reference = ?1", short.reference);
  assert.equal(o.status, "pending");
  assert.equal((await sql("SELECT 1 FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.reference = ?1", dup.reference)).length, 2);

  assert.ok(await w.waitFor(() => mails("Payment needs review").length >= before + 4), "Finance emailed about each new exception");
  const sent = mails("Payment needs review").slice(before);
  assert.ok(sent.some((c) => c.body.includes(FIN)) && sent.some((c) => c.body.includes(FIN_STRONG)), "both finance administrators are told");
  assert.ok(!sent.some((c) => c.body.includes(ADM)), "admissions administrators are not");
  assert.equal(sent.filter((c) => c.body.includes(FIN) && c.body.includes("Less than the amount due")).length, 1, "the retry sends no second email");
});

test("exceptions: match credits a covering payment (authenticator code), refund needs the code, dismiss needs a reason; all audited; others refused", async () => {
  const target = await register();
  const amount = kobo(target.parts[0].naira);
  // Money with an unrecognised reference that is really this learner's first part.
  assert.equal((await webhook({ id: 9201, reference: "SMA-TYPOREF0001-P1-A001", amount, currency: "NGN" })).status, 200);
  const x = (await exceptions(finance, "needs_review")).exceptions.find((e) => e.providerRef === "SMA-TYPOREF0001-P1-A001")!;
  assert.ok(x);
  const body = { orderReference: target.reference, part: 1, reason: "Learner sent the receipt; reference mistyped" };

  const adm = await admissions.send("POST", `/api/app/admin/payments/exceptions/${x.id}/match`, body);
  assert.equal(adm.status, 403, "admissions cannot resolve payment exceptions");
  const weak = await finance.send("POST", `/api/app/admin/payments/exceptions/${x.id}/match`, body);
  assert.equal(weak.status, 403);
  assert.equal((await weak.json() as { error: string }).error, "mfa_step_required");
  assert.equal((await finance.send("POST", `/api/app/admin/payments/exceptions/${x.id}/match`, { ...body, reason: "" })).status, 400, "a reason is required");

  const m = await financeMfa.json<{ credited: boolean; exception: { status: string } }>("POST", `/api/app/admin/payments/exceptions/${x.id}/match`, body);
  assert.equal(m.credited, true);
  assert.equal(m.exception.status, "matched");
  const [o] = await sql<{ status: string }>("SELECT status FROM orders WHERE reference = ?1", target.reference);
  assert.equal(o.status, "part_paid", "matching admitted the learner exactly like a Paystack payment");
  assert.ok(await w.waitFor(() => mails("Admission confirmed").some((c) => c.body.includes(target.email))));
  assert.equal((await financeMfa.send("POST", `/api/app/admin/payments/exceptions/${x.id}/match`, body)).status, 409, "resolved once");
  assert.ok((await audits("payment_exception.matched")).some((a) => a.target_id === x.id && JSON.parse(a.detail).credited === true));
  assert.ok((await audits("admin.mfa_step_refused")).some((a) => JSON.parse(a.detail).action === "payment_exception.match"));

  const all = (await exceptions(finance, "needs_review")).exceptions;
  const usd = all.find((e) => e.kind === "currency")!;
  assert.equal((await finance.send("POST", `/api/app/admin/payments/exceptions/${usd.id}/refund`, { reason: "Refunded in Paystack" })).status, 403);
  const rf = await financeMfa.json<{ exception: { status: string } }>("POST", `/api/app/admin/payments/exceptions/${usd.id}/refund`, { reason: "Refunded in Paystack", refundReference: "RF-1" });
  assert.equal(rf.exception.status, "refunded");
  assert.ok((await audits("payment_exception.refunded")).some((a) => a.target_id === usd.id && JSON.parse(a.detail).refundReference === "RF-1"));

  const unk = all.find((e) => e.providerRef === "SMA-NOSUCHORDER1-P1-A001")!;
  assert.equal((await finance.send("POST", `/api/app/admin/payments/exceptions/${unk.id}/dismiss`, {})).status, 400);
  const ds = await finance.json<{ exception: { status: string } }>("POST", `/api/app/admin/payments/exceptions/${unk.id}/dismiss`, { reason: "Test charge by Paystack support" });
  assert.equal(ds.exception.status, "dismissed");
  assert.ok((await audits("payment_exception.dismissed")).some((a) => a.target_id === unk.id));

  // A short payment matched to its order is linked, not credited: the part stays unpaid.
  const short = all.find((e) => e.kind === "short")!;
  const sm = await financeMfa.json<{ credited: boolean }>("POST", `/api/app/admin/payments/exceptions/${short.id}/match`, { orderReference: short.orderReference, part: 1, reason: "Balance to follow by transfer" });
  assert.equal(sm.credited, false);
  const [so] = await sql<{ status: string }>("SELECT status FROM orders WHERE reference = ?1", short.orderReference);
  assert.equal(so.status, "pending");
});

// ------------------------------------------------------------------------------------ 2. abandoned orders ----
test("abandoned orders: one reminder at day 7, expired at day 14 (audited); an expired order's pay link and a late payment admit no one", async () => {
  const T = sixAm(new Date());
  const bank = await register({ method: "bank" });
  const card = await register();
  const age = async (r: Reg, days: number) => {
    const at = new Date(T.getTime() - days * 86_400_000).toISOString();
    await (await db()).batch([
      (await db()).prepare("UPDATE orders SET created_at = ?2 WHERE reference = ?1").bind(r.reference, at),
      (await db()).prepare("UPDATE payment_attempts SET updated_at = ?2, claimed_at = ?2 WHERE order_id = (SELECT id FROM orders WHERE reference = ?1)").bind(r.reference, at),
    ]);
  };
  await age(bank, 8); await age(card, 8);
  await runPayments(T);
  assert.ok(await w.waitFor(() => mails("is waiting").some((c) => c.body.includes(bank.email))));
  const bankMail = mails("is waiting").find((c) => c.body.includes(bank.email))!;
  assert.match(bankMail.body, /Account number/, "bank orders get the bank details");
  const cardMail = mails("is waiting").find((c) => c.body.includes(card.email))!;
  const link = JSON.parse(cardMail.body).html.match(/https:\/\/[^"]+\/api\/pay\?ref=[^"]+/)[0].replace(/&amp;/g, "&");
  await runPayments(T);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(mails("is waiting").filter((c) => c.body.includes(bank.email)).length, 1, "one reminder only");

  await age(bank, 15); await age(card, 15);
  await runPayments(T);
  const rows = await sql<{ reference: string; status: string; expired_at: string | null }>("SELECT reference, status, expired_at FROM orders WHERE reference IN (?1, ?2)", bank.reference, card.reference);
  assert.ok(rows.length === 2 && rows.every((r) => r.status === "cancelled" && r.expired_at), JSON.stringify(rows));
  assert.ok((await audits("order.expired")).some((a) => JSON.parse(a.detail).orders.includes(bank.reference)));

  const pay = await w.fetchApi(new URL(link).pathname + new URL(link).search, { redirect: "manual" });
  assert.equal(pay.status, 302);
  assert.match(pay.headers.get("location") ?? "", /notice=pay-unavailable/);
  // Money that still arrives for the expired order is queued for a person; the order stays expired.
  await webhook({ id: 9301, reference: attemptRef(card), amount: kobo(card.parts[0].naira), currency: "NGN" });
  assert.ok((await exceptions(finance, "needs_review")).exceptions.some((x) => x.kind === "expired_order" && x.orderReference === card.reference));
  assert.equal((await sql<{ status: string }>("SELECT status FROM orders WHERE reference = ?1", card.reference))[0].status, "cancelled");
});

// ----------------------------------------------------------------------- 3. overdue parts and the pause ----
test("overdue: reminder at +3 days, banner at +7, content paused at +14 until an extension; Finance only may extend", async () => {
  const reg = await register();
  await webhook({ id: 9401, reference: attemptRef(reg), amount: kobo(reg.parts[0].naira), currency: "NGN" });
  assert.ok(await w.waitFor(async () => (await sql("SELECT 1 FROM users WHERE email = ?1", reg.email)).length === 1), "student account created by the first payment");
  const student = await signIn(reg.email);
  const due = async (date: string) => { await (await db()).prepare("UPDATE instalments SET due_date = ?2 WHERE order_id = (SELECT id FROM orders WHERE reference = ?1) AND seq = 2").bind(reg.reference, date).run(); };
  const ov = async () => (await student.json<{ payment: { state: string; daysLate: number; part: { seq: number } | null } }>("GET", "/api/app/student/overview")).payment;

  assert.equal((await ov()).state, "ok");
  assert.equal((await student.send("GET", "/api/app/resources")).status, 200);

  const T = sixAm(new Date());
  await due(lagosDay(T, -3));
  await runPayments(T);
  assert.ok(await w.waitFor(() => mails("Overdue:").some((c) => c.body.includes(reg.email) && c.body.includes("part 2"))), "+3 day reminder");
  await runPayments(T);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(mails("Overdue:").filter((c) => c.body.includes(reg.email)).length, 1, "sent once");

  const today = lagosDay(new Date());
  await due(lagosDay(new Date(), -8));
  const banner = await ov();
  assert.equal(banner.state, "banner");
  assert.equal(banner.part?.seq, 2);
  assert.equal((await student.send("GET", "/api/app/resources")).status, 200, "content still open at +8");

  await due(lagosDay(new Date(), -15));
  assert.equal((await ov()).state, "paused");
  for (const p of ["/api/app/resources", "/api/app/programmes/cloud/courses"]) {
    const r = await student.send("GET", p);
    assert.equal(r.status, 403, p);
    assert.equal((await r.json() as { error: string }).error, "payment_hold", p);
  }

  const ext = { until: lagosDay(new Date(), 10), reason: "Salary delayed; agreed by phone" };
  assert.equal((await admissions.send("POST", `/api/app/admin/orders/${reg.reference}/parts/2/extension`, ext)).status, 403, "admissions cannot extend");
  assert.equal((await finance.send("POST", `/api/app/admin/orders/${reg.reference}/parts/2/extension`, { ...ext, until: today })).status, 400, "must be after today");
  assert.equal((await finance.send("POST", `/api/app/admin/orders/${reg.reference}/parts/2/extension`, { ...ext, until: lagosDay(new Date(), 61) })).status, 400, "at most 60 days");
  await finance.json("POST", `/api/app/admin/orders/${reg.reference}/parts/2/extension`, ext);
  assert.equal((await ov()).state, "ok", "the extension lifts the pause");
  assert.equal((await student.send("GET", "/api/app/resources")).status, 200);
  assert.ok((await audits("instalment.extended")).some((a) => JSON.parse(a.detail).to === ext.until));
});

// --------------------------------------------------------------------------- 4. reconciliation and statement ----
test("reconciliation: expected vs received totals add up, the CSV export needs the authenticator code; a bank statement gets suggested matches", async () => {
  const today = lagosDay(new Date());
  const from = lagosDay(new Date(), -30);
  const r = (await finance.json<{ reconciliation: { totals: Record<string, number>; expected: { naira: number; status: string }[]; received: { naira: number; provider: string; reference: string }[] } }>("GET", `/api/app/admin/payments/reconciliation?from=${from}&to=${today}`)).reconciliation;
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  assert.ok(r.received.length > 0 && r.expected.length > 0);
  assert.equal(r.totals.receivedNaira, sum(r.received.map((x) => x.naira)));
  assert.equal(r.totals.expectedNaira, sum(r.expected.map((x) => x.naira)));
  assert.equal(r.totals.expectedOutstandingNaira, r.totals.expectedNaira - r.totals.expectedPaidNaira);
  assert.equal(r.totals.receivedPaystackNaira + r.totals.receivedManualNaira, r.totals.receivedNaira);
  assert.ok(r.received.some((x) => x.reference === "SMA-TYPOREF0001-P1-A001" && x.provider === "paystack"), "a matched exception counts as received, under its real provider");
  assert.equal((await finance.send("GET", `/api/app/admin/payments/reconciliation?from=${today}&to=${from}`)).status, 400);
  assert.equal((await admissions.send("GET", "/api/app/admin/payments/reconciliation")).status, 403);

  // Export: the authenticator code, an audit entry, then the browser builds the CSV from the same figures.
  const exportUrl = `/api/app/admin/payments/reconciliation/export?from=${from}&to=${today}`;
  const weak = await finance.send("GET", exportUrl);
  assert.equal(weak.status, 403);
  assert.equal((await weak.json() as { error: string }).error, "mfa_step_required");
  const ex = (await financeMfa.json<{ reconciliation: ReconExport }>("GET", exportUrl)).reconciliation;
  assert.deepEqual(ex.totals, { ...ex.totals, receivedNaira: r.totals.receivedNaira, expectedNaira: r.totals.expectedNaira });
  const textCsv = reconciliationCsv(ex);
  assert.match(textCsv, /^Reconciliation /);
  assert.match(textCsv, /"Totals","Expected","\d+/);
  assert.equal(textCsv.split("\r\n").filter((l) => l.startsWith('"Received"')).length, ex.received.length);
  assert.ok((await audits("payments.reconciliation_exported")).some((a) => a.target_id === `${from}..${today}`));
  // A learner's name that a spreadsheet would run as a formula is neutralised.
  assert.match(reconciliationCsv({ ...ex, expected: [{ ...ex.expected[0], name: "=HYPERLINK(\"x\")" }], received: [] }), /"'=HYPERLINK\(""x""\)"/);

  const open = await register({ method: "bank" }, "p9-transfer@example.com");
  const amount = open.parts[0].naira;
  const statement = [
    "Statement for account 0123456789",
    "Trans Date,Value Date,Narration,Debit,Credit,Balance",
    `03/12/2026,03/12/2026,"TRF FROM CHIDI ${open.reference}",,"${amount.toLocaleString("en-NG")}.00","9,000,000.00"`,
    `03/12/2026,03/12/2026,"POS PURCHASE",5000.00,,"8,995,000.00"`,
    `04/12/2026,04/12/2026,"UNKNOWN SENDER",,"1234.00","8,996,234.00"`,
  ].join("\n");
  // The statement is read in the browser; only the unpaid parts come from the server (audited).
  assert.equal((await admissions.send("GET", "/api/app/admin/payments/open-parts")).status, 403);
  const { parts } = await finance.json<{ parts: OpenPart[] }>("GET", "/api/app/admin/payments/open-parts");
  assert.ok(parts.some((p) => p.orderReference === open.reference && p.seq === 1 && p.amountKobo === amount * 100));
  assert.ok(!parts.some((p) => p.orderReference === "SMA-NOSUCHORDER1"), "only real unpaid parts");
  const credits = suggestMatches(parseCsv(statement), parts);
  assert.equal(credits.length, 2, "debits are skipped");
  assert.equal(credits[0].date, "2026-12-03");
  assert.deepEqual(credits[0].suggestions[0], { ...credits[0].suggestions[0], orderReference: open.reference, part: 1, confidence: "high" });
  assert.equal(credits[1].suggestions.length, 0);
  assert.throws(() => suggestMatches(parseCsv("a,b\n1,2"), parts), /date column/);
  assert.ok((await audits("payments.statement_checked")).length >= 1);
  assert.equal((await sql("SELECT 1 FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.reference = ?1", open.reference)).length, 0, "suggestions record nothing");
});

// ------------------------------------------------------------------------------- 5. children's enquiries ----
test("children's enquiries: Admissions lists, filters, searches, changes status and adds notes (audited); Finance cannot", async () => {
  await resetLimits();
  const e = await w.post("/api/children-enquiry", { parentName: "Ngozi Eze", email: "ngozi@example.com", phone: "08030000000", childAge: 10, programme: "Not sure yet", consent: true, turnstileToken: "good-token" });
  assert.equal(e.status, 200, await e.clone().text());
  type L = { enquiries: { id: string; parentName: string; status: string; notes: { text: string; status?: string; byName: string | null }[] }[]; counts: Record<string, number> };
  const list = await admissions.json<L>("GET", "/api/app/admin/children-enquiries?status=new");
  const item = list.enquiries.find((x) => x.parentName === "Ngozi Eze")!;
  assert.ok(item && item.status === "new");
  assert.equal((await admissions.json<L>("GET", "/api/app/admin/children-enquiries?q=ngozi")).enquiries.length, 1);
  assert.equal((await finance.send("GET", "/api/app/admin/children-enquiries")).status, 403, "finance cannot see children's enquiries");
  assert.equal((await finance.send("PATCH", `/api/app/admin/children-enquiries/${item.id}`, { status: "contacted" })).status, 403);
  assert.equal((await admissions.send("PATCH", `/api/app/admin/children-enquiries/${item.id}`, { status: "maybe" })).status, 400);
  assert.equal((await admissions.send("PATCH", `/api/app/admin/children-enquiries/${item.id}`, {})).status, 400, "nothing to change");

  const up = await admissions.json<{ enquiry: L["enquiries"][number] }>("PATCH", `/api/app/admin/children-enquiries/${item.id}`, { status: "contacted", note: "Called; sending the timetable" });
  assert.equal(up.enquiry.status, "contacted");
  assert.deepEqual(up.enquiry.notes.map((x) => [x.text, x.status]), [["Called; sending the timetable", "contacted"]]);
  await admissions.json("PATCH", `/api/app/admin/children-enquiries/${item.id}`, { note: "Parent will decide next week" });
  const closed = await admissions.json<{ enquiry: L["enquiries"][number] }>("PATCH", `/api/app/admin/children-enquiries/${item.id}`, { status: "closed" });
  assert.equal(closed.enquiry.notes.length, 3, "notes are append-only");
  assert.equal((await admissions.json<L>("GET", "/api/app/admin/children-enquiries?status=closed")).enquiries.filter((x) => x.id === item.id).length, 1);
  const a = (await audits("children_enquiry.updated")).filter((x) => x.target_id === item.id).map((x) => JSON.parse(x.detail));
  assert.deepEqual(a.map((x) => [x.from, x.to]), [["new", "contacted"], ["contacted", "contacted"], ["contacted", "closed"]]);
});

// ------------------------------------------------------------------------- 6. legacy Sheet checkout retired ----
test("legacy Sheet checkout: with a live Paystack key the Worker sends the Sheet a log-only registration (no Sheet email); in test mode, unchanged", async () => {
  const sheetCalls = (x: W) => x.calls.filter((c) => c.url.startsWith(SECRETS.SHEET_WEBHOOK_URL)).map((c) => JSON.parse(c.body) as { action: string; notify?: boolean });
  const live = await startWorker({ env: { ...SECRETS, PAYSTACK_SECRET_KEY: "sk_live_fake" } });
  try {
    const r = await live.post("/api/register", registration({ method: "bank", idempotencyKey: crypto.randomUUID(), learner: learner({ email: "p9-live@example.com" }) }));
    assert.equal(r.status, 200, await r.clone().text());
    assert.ok(await live.waitFor(() => sheetCalls(live).length > 0));
    const call = sheetCalls(live).at(-1)!;
    assert.equal(call.action, "registration");
    assert.equal(call.notify, false);
  } finally { await live.dispose(); }
  const testMode = await startWorker();
  try {
    const r = await testMode.post("/api/register", registration({ method: "bank", idempotencyKey: crypto.randomUUID(), learner: learner({ email: "p9-testmode@example.com" }) }));
    assert.equal(r.status, 200, await r.clone().text());
    assert.ok(await testMode.waitFor(() => sheetCalls(testMode).length > 0));
    assert.equal(sheetCalls(testMode).at(-1)!.action, "apply");
  } finally { await testMode.dispose(); }
});
