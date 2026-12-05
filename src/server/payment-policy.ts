// Payment operations policy (Prompt 09). The owner's decisions, in one place. Pure: no database access.
//
// Abandoned orders (decision: 14 days, reminder at day 7): a pending order with no payment at all gets one reminder
// ORDER_REMINDER_DAY days after it was made, and is cancelled as "expired" after ORDER_EXPIRE_DAYS. A payment that
// arrives later for an expired order goes to the exception queue; it never re-admits anyone automatically.
//
// Overdue instalments (decision: the defaults): the payment link or bank details on the due date (existing), a reminder
// OVERDUE_REMINDER_DAYS after it, a dashboard banner from BANNER_DAYS, and learning content (lessons, materials,
// Revision Assistant) paused from PAUSE_DAYS until the part is paid. Finance can extend a part's due date by up to
// MAX_EXTENSION_DAYS with a reason; every step then counts from the extended date.
//
// Review step (decision: no): admission stays equal to the first payment.
export const ORDER_REMINDER_DAY = 7;
export const ORDER_EXPIRE_DAYS = 14;
export const OVERDUE_REMINDER_DAYS = 3;
export const BANNER_DAYS = 7;
export const PAUSE_DAYS = 14;
export const MAX_EXTENSION_DAYS = 60;

const DAY = 86_400_000;
/** YYYY-MM-DD in Africa/Lagos (UTC+1, no daylight saving), shifted by `days`. */
export const lagosDay = (now: Date, days = 0) => new Date(now.getTime() + 3_600_000 + days * DAY).toISOString().slice(0, 10);
/** The date a part is really due: the extension when Finance granted one that is later than the original date. */
export const effectiveDue = (i: { due_date: string; extended_to?: string | null }) => (i.extended_to && i.extended_to > i.due_date ? i.extended_to : i.due_date);
/** Whole days late (0 when not yet due), counted on Lagos calendar dates. */
export const daysLate = (due: string, today: string) => Math.max(0, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${due}T00:00:00Z`)) / DAY));

export type Standing = "ok" | "due" | "overdue" | "banner" | "paused";
/** A learner's payment standing from their unpaid parts: the worst one decides. */
export function standing(parts: { due_date: string; extended_to?: string | null; status: string }[], today: string): { state: Standing; worst: number } {
  let worst = -1;
  for (const p of parts) {
    if (p.status === "paid") continue;
    const due = effectiveDue(p);
    if (due > today) continue;
    worst = Math.max(worst, daysLate(due, today));
  }
  if (worst < 0) return { state: "ok", worst: 0 };
  return { state: worst >= PAUSE_DAYS ? "paused" : worst >= BANNER_DAYS ? "banner" : worst >= 1 ? "overdue" : "due", worst };
}
