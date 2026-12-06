// Refunds (Prompt 10): the steps shared by the admin routes (src/server/lms/routes/refunds.ts) and the Paystack webhook.
//   sendLegs        asks Paystack to refund each leg not yet accepted (one leg per Paystack payment)
//   applyPaystackRefund  a refund event or status check from Paystack: updates the leg; all legs processed -> finished
//   finishRefund    the money is back: order, parts, enrolment and access updated (data/refunds.ts completeRefund), learner told
//   tellLearner     the learner's email at each step (received, approved, declined, on its way, paid)
import { money } from "../../lib/pricing.ts";
import { programmeName } from "../../lib/config.ts";
import type { AppEnv } from "./env";
import { siteUrl } from "./env";
import { nowIso } from "./http";
import { Repo } from "./repo";
import { button, esc, letter, notice, sendEmail, table } from "./email";
import { lagosDay } from "./payment-policy";
import { audit } from "./lms/data/users";
import { completeRefund, getRefund, moveRefund, orderPayments, refundByPaystackId, saveLegs, type Leg, type RefundRow, type RefundView } from "./lms/data/refunds";
import { paystackRefund, paystackRefundStatus, type PaystackRefund } from "./routes/payments";

const ngn = (k: number) => money(k / 100, "NGN");
export const legsOf = (f: Pick<RefundRow, "legs_json">): Leg[] => { try { const v = JSON.parse(f.legs_json); return Array.isArray(v) ? v : []; } catch { return []; } };

export type LearnerStep = "requested" | "approved" | "rejected" | "on_its_way" | "paid";
export async function tellLearner(env: AppEnv, f: RefundView, step: LearnerStep) {
  const prog = esc(programmeName(f.programme_slug));
  const rows: [string, string][] = [["Refund reference", esc(f.reference)], ["Programme", prog], ["Amount", ngn(f.amount_kobo)]];
  const how = f.method === "paystack" ? "to the card or account you paid from with Paystack" : "by bank transfer to the account the money came from";
  const body: Record<LearnerStep, [string, string, string]> = {
    requested: ["We have your refund request", "Refund request received",
      `<p>We have recorded your refund request for ${prog}. It will be checked against our Refund Policy and approved by a second member of our finance team. We will email you at each step, and reply within 7 working days.</p>`],
    approved: ["Your refund has been approved", "Refund approved",
      `<p>Your refund has been approved. We will pay it ${how} within 14 working days.</p>`],
    rejected: ["About your refund request", "Refund request not approved",
      `<p>We are sorry: we could not approve this refund request.</p>${f.decision_note ? `<p><b>Reason:</b> ${esc(f.decision_note)}</p>` : ""}<p>If you think we have made a mistake, reply to this email and a different member of the team will look at it again.</p>`],
    on_its_way: ["Your refund is on its way", "Refund sent to Paystack",
      `<p>We have sent your refund to Paystack. Depending on your bank, it can take a few working days to appear ${how.replace("to the card", "on the card")}.</p>`],
    paid: ["Your refund has been paid", "Refund paid",
      `<p>Your refund has been paid ${how}.${f.bank_reference ? ` The transfer reference is <b>${esc(f.bank_reference)}</b>.` : ""}</p>${f.ends_place ? `<p>Your place on ${prog} has now ended, so the learning content in your account is closed. You can still sign in to see your payment history.</p>` : ""}`],
  };
  const [subject, headline, text] = body[step];
  await sendEmail(env, { to: f.email, subject: `${subject} (${f.reference})`,
    html: letter(headline, `Dear ${esc(f.first_name)}`, `${text}${table(rows)}<p>Questions? Reply to this email and quote your refund reference.</p>`, "payment") });
}

async function tellFinance(env: AppEnv, subject: string, html: string) {
  const to = await new Repo(env.DB).financeRecipients().catch(() => [] as string[]);
  for (const addr of to.length ? to : [env.ADMIN_EMAIL || "admission@skillmountainacademy.com"]) await sendEmail(env, { to: addr, subject, html: notice(subject, html, "payment") });
}

// The Paystack legs for a refund: newest Paystack payments first, each up to what is still refundable on it (its amount
// less what earlier refunds already took from it). Returns null when the Paystack payments cannot cover the amount.
export async function planLegs(env: AppEnv, f: Pick<RefundRow, "order_id" | "amount_kobo">, earlier: RefundRow[]): Promise<Leg[] | null> {
  const taken = new Map<string, number>();
  for (const r of earlier) if (["processing", "processed", "failed"].includes(r.status)) for (const l of legsOf(r)) if (l.status !== "failed" || l.refundId) taken.set(l.paymentId, (taken.get(l.paymentId) ?? 0) + l.amountKobo);
  let left = f.amount_kobo;
  const legs: Leg[] = [];
  for (const p of await orderPayments(env.DB!, f.order_id)) {
    if (left <= 0) break;
    if (p.provider !== "paystack" || p.currency !== "NGN") continue;
    const room = p.amount_kobo - (taken.get(p.id) ?? 0);
    if (room <= 0) continue;
    const amt = Math.min(room, left);
    legs.push({ paymentId: p.id, providerRef: p.provider_ref, amountKobo: amt, refundId: null, status: "new" });
    left -= amt;
  }
  return left > 0 ? null : legs;
}

// Sends every leg that Paystack has not accepted yet (new, or failed). Stops at the first refusal so nothing is sent twice.
export async function sendLegs(env: AppEnv, f: RefundView): Promise<{ legs: Leg[]; error: string | null }> {
  const legs = legsOf(f);
  let error: string | null = null;
  for (const l of legs) {
    if (l.refundId && l.status !== "failed") continue;
    const r = await paystackRefund(env, { transaction: l.providerRef, amount: l.amountKobo, merchant_note: `${f.reference}: ${f.reason}`.slice(0, 200),
      customer_note: `Refund ${f.reference} from Skill Mountain Academy` });
    if (!r.ok) { l.error = r.detail; error = r.detail; break; }
    l.refundId = r.refund.id != null ? String(r.refund.id) : null;
    l.status = r.refund.status || "pending";
    l.error = null;
    await saveLegs(env.DB!, f.id, legs, nowIso()); // saved after each accepted leg, so a crash never resends it
  }
  return { legs, error };
}

// The money is back with the learner: update everything, tell the learner. Safe to call more than once.
export async function finishRefund(env: AppEnv, id: string, by: string | null, bankReference: string | null = null): Promise<boolean> {
  const f = await getRefund(env.DB!, id);
  if (!f || f.status === "processed") return false;
  const paid = (await orderPayments(env.DB!, f.order_id)).filter((p) => p.currency === "NGN").reduce((n, p) => n + p.amount_kobo, 0);
  const at = nowIso();
  const done = await completeRefund(env.DB!, f, { paidKobo: paid, by, bankReference, at, today: lagosDay(new Date()) });
  if (!done) return false;
  await audit(env.DB!, { actor_id: by, action: "refund.processed", target_type: "refund", target_id: f.id,
    detail: { reference: f.reference, order: f.order_reference, naira: f.amount_kobo / 100, method: f.method, bankReference, endsPlace: !!f.ends_place } });
  const now = await getRefund(env.DB!, id);
  if (now) await tellLearner(env, now, "paid").catch(() => undefined);
  return true;
}

// A Paystack refund event (webhook) or a status check. Finds the refund by Paystack's refund id.
export async function applyPaystackRefund(env: AppEnv, ctx: ExecutionContext | null, data: PaystackRefund): Promise<string> {
  if (data.id == null || !env.DB) return "ignored";
  const row = await refundByPaystackId(env.DB!, String(data.id));
  if (!row) return "unknown_refund";
  const legs = legsOf(row);
  const leg = legs.find((l) => l.refundId === String(data.id));
  if (!leg) return "unknown_refund";
  const status = String(data.status ?? "").toLowerCase();
  if (!status || leg.status === status) return "unchanged";
  leg.status = status;
  const at = nowIso();
  await saveLegs(env.DB!, row.id, legs, at);
  if (status === "processed" && legs.every((l) => l.status === "processed")) {
    const work = finishRefund(env, row.id, null);
    if (ctx) ctx.waitUntil(work.catch(() => undefined)); else await work;
    return "processed";
  }
  if (status === "failed" || status === "needs-attention") {
    const reason = status === "failed" ? "Paystack could not return the money; the amount is back in the Paystack balance." : "Paystack needs the learner's bank details to finish this refund (see the Paystack dashboard).";
    if (await moveRefund(env.DB!, row.id, ["processing"], { status: "failed", failed_at: at, failure_reason: reason }, at)) {
      await audit(env.DB!, { actor_id: null, action: "refund.failed", target_type: "refund", target_id: row.id, detail: { reference: row.reference, paystack: status } });
      const work = tellFinance(env, `Refund needs attention: ${row.reference}`, `${table([["Refund", esc(row.reference)], ["Amount", ngn(row.amount_kobo)], ["Paystack status", esc(status)]])}<p>${esc(reason)}</p><p>Open Admin &gt; Payments &gt; Refunds to retry it or decline it.</p>${button(`${siteUrl(env)}/app/?tab=payments`, "Open refunds")}`);
      if (ctx) ctx.waitUntil(work.catch(() => undefined)); else await work.catch(() => undefined);
    }
    return "failed";
  }
  return "updated";
}

// Finance's "Check with Paystack": reads each accepted leg's status and applies it.
export async function refreshFromPaystack(env: AppEnv, f: RefundRow): Promise<string[]> {
  const out: string[] = [];
  for (const l of legsOf(f)) {
    if (!l.refundId || l.status === "processed") continue;
    const r = await paystackRefundStatus(env, l.refundId);
    out.push(r.ok ? await applyPaystackRefund(env, null, { ...r.refund, id: l.refundId }) : r.detail);
  }
  return out;
}
