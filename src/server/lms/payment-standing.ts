// Prompt 09: a learner's payment standing, and the learning-content pause for parts more than PAUSE_DAYS overdue.
// Paused: lessons and courses, learning materials (list and files) and the Revision Assistant. Still open: payments,
// messages, notifications, profile, timetable and records, so the learner can pay or ask for an extension.
import { accessEndedByRefund } from "./data/refunds";
import { ApiError } from "../http";
import type { Ctx } from "./api";
import { unpaidParts } from "./data/payment-ops";
import { BANNER_DAYS, PAUSE_DAYS, effectiveDue, lagosDay, standing, type Standing } from "../payment-policy";
import { payLink } from "../routes/payments";

export type LearnerStanding = { state: Standing; daysLate: number; bannerFrom: number; pauseFrom: number;
  part: { orderReference: string; seq: number; amountNaira: number; due: string; method: string; payUrl: string | null } | null };

export async function learnerStanding(c: Ctx, withLink = false): Promise<LearnerStanding> {
  const parts = await unpaidParts(c.db, c.user.id, c.user.email).catch(() => []);
  const today = lagosDay(new Date());
  const s = standing(parts, today);
  const worst = parts.filter((p) => effectiveDue(p) <= today).sort((a, b) => effectiveDue(a).localeCompare(effectiveDue(b)))[0];
  const payUrl = withLink && worst && worst.method !== "bank" && c.env.PAYSTACK_SECRET_KEY ? await payLink(c.env, worst.reference) : null;
  return { state: s.state, daysLate: s.worst, bannerFrom: BANNER_DAYS, pauseFrom: PAUSE_DAYS,
    part: worst ? { orderReference: worst.order_reference, seq: worst.seq, amountNaira: worst.amount_kobo / 100, due: effectiveDue(worst), method: worst.method, payUrl } : null };
}

export const PAUSED_MESSAGE = `Your learning content is paused because a payment is more than ${PAUSE_DAYS} days overdue. Pay the outstanding part (see Payments), or contact Admissions to agree a new date, and it reopens at once.`;
// Prompt 10: after a refund that ended the learner's place, learning content is closed (sign-in and Payments still work).
export const ENDED_MESSAGE = "Your place on this programme has ended after your refund, so the learning content is closed. Your payment history is still under Profile.";
export async function assertContentOpen(c: Ctx, slug: string | null = null) {
  if (c.user.role !== "student") return;
  if (await accessEndedByRefund(c.db, c.user.email, slug)) throw new ApiError(403, "access_ended", ENDED_MESSAGE);
  if ((await learnerStanding(c)).state === "paused") throw new ApiError(403, "payment_hold", PAUSED_MESSAGE);
}
