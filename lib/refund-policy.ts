// Refund Policy calculator (Prompt 10). Pure: the server calls it with figures from the database, and the tests call it
// directly. It follows the Refund Policy in lib/legal.ts (REFUNDS):
//   section 2  within 7 days of paying AND before the first session: the full fee, less payment-processing charges
//              that cannot be recovered (Paystack keeps its fee on a refund);
//   section 3  within 14 days after the first session: the part of the fee for the sessions not yet delivered;
//   section 4  the Academy cannot deliver: the fee for the part not delivered (no time limit, no fee deducted);
//   section 7  a duplicate or failed payment: that payment (Finance enters the amount).
// The result is a SUGGESTION. Finance can request a different amount with a reason; a second person approves it.
// All amounts are kobo. Dates are Africa/Lagos calendar dates (YYYY-MM-DD).
export type RefundClause = "2" | "3" | "4" | "7";
export const CLAUSE_LABEL: Record<RefundClause, string> = {
  "2": "Section 2: changed mind (within 7 days, before the first session)",
  "3": "Section 3: after training started (within 14 days of the first session)",
  "4": "Section 4: we cannot deliver",
  "7": "Section 7: duplicate or failed payment",
};
export const CHANGE_OF_MIND_DAYS = 7;
export const AFTER_START_DAYS = 14;

export type RefundFacts = {
  totalKobo: number;            // the order's fee
  paidKobo: number;             // successful payments on the order
  refundedKobo: number;         // already refunded on the order
  feesKobo: number;             // payment-processing charges that cannot be recovered
  feesEstimated: boolean;       // true when at least one fee is our estimate (no fee recorded for that payment)
  firstPaidOn: string | null;   // date of the first payment
  firstSessionOn: string | null;// date of the first class that took place (or was due to), if any
  delivered: number;            // classes delivered (held, or missed by the learner)
  planned: number | null;       // classes in the programme (weekly classes x weeks of training), null when unknown
  askedOn: string;              // the date the learner asked
};
export type ClauseResult = { clause: RefundClause; eligible: boolean; amountKobo: number | null; why: string };
export type Suggestion = { recommended: RefundClause | null; amountKobo: number; maxKobo: number; clauses: ClauseResult[]; facts: RefundFacts };

const dayDiff = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const naira = (k: number) => `₦${(k / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 })}`;

// Paystack's published fee for local (Nigerian) payments: 1.5% + ₦100, the ₦100 waived under ₦2,500, capped at ₦2,000.
// Used only when the charge data did not include the fee (payments recorded before Prompt 10).
export function paystackFeeEstimate(amountKobo: number): number {
  const fee = Math.round(amountKobo * 0.015) + (amountKobo < 250_000 ? 0 : 10_000);
  return Math.min(fee, 200_000);
}

export function suggestRefund(f: RefundFacts): Suggestion {
  const maxKobo = Math.max(0, f.paidKobo - f.refundedKobo);
  const cap = (k: number) => Math.max(0, Math.min(maxKobo, Math.round(k)));
  // The value of the classes already delivered, as a share of the fee; what was paid above that comes back.
  const undelivered = f.planned && f.planned > 0 ? cap(f.paidKobo - f.totalKobo * Math.min(f.delivered, f.planned) / f.planned - f.refundedKobo) : null;
  const beforeStart = !f.firstSessionOn || f.askedOn < f.firstSessionOn;

  const c2: ClauseResult = (() => {
    if (!f.firstPaidOn) return { clause: "2", eligible: false, amountKobo: null, why: "Nothing has been paid yet." };
    const d = dayDiff(f.firstPaidOn, f.askedOn);
    const ok = d <= CHANGE_OF_MIND_DAYS && beforeStart;
    const why = !beforeStart ? `Asked after the first session (${f.firstSessionOn}).`
      : d > CHANGE_OF_MIND_DAYS ? `Asked ${d} days after paying (the limit is ${CHANGE_OF_MIND_DAYS}).`
      : `Asked ${d} day${d === 1 ? "" : "s"} after paying, before the first session. Full fee less ${f.feesEstimated ? "an estimated " : ""}${naira(f.feesKobo)} payment charges.`;
    return { clause: "2", eligible: ok, amountKobo: cap(f.paidKobo - f.refundedKobo - f.feesKobo), why };
  })();

  const c3: ClauseResult = (() => {
    if (!f.firstSessionOn) return { clause: "3", eligible: false, amountKobo: null, why: "No class has taken place yet." };
    const d = dayDiff(f.firstSessionOn, f.askedOn);
    const sessions = f.planned ? `${f.delivered} of ${f.planned} classes delivered.` : "The number of classes in the programme is not known: enter the amount.";
    if (d > AFTER_START_DAYS) return { clause: "3", eligible: false, amountKobo: undelivered, why: `Asked ${d} days after the first session (the limit is ${AFTER_START_DAYS}). No cash refund; the learner can pause or move programme. ${sessions}` };
    return { clause: "3", eligible: d >= 0, amountKobo: undelivered, why: `Asked ${d} day${d === 1 ? "" : "s"} after the first session. ${sessions}` };
  })();

  const c4: ClauseResult = {
    clause: "4", eligible: true,
    amountKobo: f.delivered === 0 ? maxKobo : undelivered,
    why: f.delivered === 0 ? "No class delivered: the full amount paid." : f.planned ? `${f.delivered} of ${f.planned} classes delivered; the rest is refunded.` : "Enter the amount for the part not delivered.",
  };
  const c7: ClauseResult = { clause: "7", eligible: true, amountKobo: null, why: "Enter the amount of the duplicate or failed payment." };

  const recommended: RefundClause | null = c2.eligible ? "2" : c3.eligible ? "3" : null;
  const amountKobo = recommended === "2" ? c2.amountKobo ?? 0 : recommended === "3" ? c3.amountKobo ?? 0 : 0;
  return { recommended, amountKobo, maxKobo, clauses: [c2, c3, c4, c7], facts: f };
}
