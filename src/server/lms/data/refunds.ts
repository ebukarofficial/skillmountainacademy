// Refunds (Prompt 10, migration 0023). All SQL for refunds lives here; routes call these functions.
import { all, batch, insert, one, run, stmt, type DB } from "./base";

export type RefundStatus = "requested" | "approved" | "processing" | "processed" | "rejected" | "failed";
export type Leg = { paymentId: string; providerRef: string; amountKobo: number; refundId: string | null; status: string; error?: string | null };
export type RefundRow = {
  id: string; reference: string; order_id: string; payment_id: string | null; amount_kobo: number; suggested_kobo: number | null; currency: string;
  clause: string; calculation_json: string | null; reason: string; asked_on: string; ends_place: number; method: "paystack" | "bank"; status: RefundStatus;
  legs_json: string; bank_reference: string | null; requested_by: string; requested_at: string; approved_by: string | null; approved_at: string | null;
  self_approved: number; decision_note: string | null; rejected_by: string | null; rejected_at: string | null; processed_by: string | null;
  processing_at: string | null; processed_at: string | null; failed_at: string | null; failure_reason: string | null; updated_at: string;
};
export type RefundView = RefundRow & {
  order_reference: string; programme_slug: string; order_status: string; first_name: string; surname: string | null; email: string;
  requester_name: string | null; approver_name: string | null; rejecter_name: string | null; processor_name: string | null;
};
export const OPEN: RefundStatus[] = ["requested", "approved", "processing", "failed"];

const VIEW = `SELECT f.*, o.reference AS order_reference, o.programme_slug, o.status AS order_status, r.first_name, r.surname, r.email,
  rq.full_name AS requester_name, ap.full_name AS approver_name, rj.full_name AS rejecter_name, pr.full_name AS processor_name
  FROM refunds f JOIN orders o ON o.id = f.order_id JOIN registrations r ON r.id = o.registration_id
  LEFT JOIN users rq ON rq.id = f.requested_by LEFT JOIN users ap ON ap.id = f.approved_by LEFT JOIN users rj ON rj.id = f.rejected_by LEFT JOIN users pr ON pr.id = f.processed_by`;

export const getRefund = (db: DB, id: string) => one<RefundView>(db, `${VIEW} WHERE f.id = ?1`, id);
export const listRefunds = (db: DB, status: string | null, limit: number, offset: number) =>
  all<RefundView>(db, `${VIEW} WHERE (?1 IS NULL OR f.status = ?1) ORDER BY CASE WHEN f.status IN ('requested', 'approved', 'processing', 'failed') THEN 0 ELSE 1 END, f.requested_at DESC LIMIT ?2 OFFSET ?3`, status, limit, offset);
export const refundCounts = (db: DB) => all<{ status: string; n: number }>(db, "SELECT status, COUNT(*) AS n FROM refunds GROUP BY status");
export const orderRefunds = (db: DB, orderIds: string[]) => orderIds.length
  ? all<RefundRow>(db, "SELECT * FROM refunds WHERE order_id IN (SELECT value FROM json_each(?1)) ORDER BY requested_at", JSON.stringify(orderIds)) : Promise.resolve([] as RefundRow[]);
export const refundsInRange = (db: DB, from: string, to: string) => all<RefundView>(db, `${VIEW} WHERE f.status = 'processed' AND substr(f.processed_at, 1, 10) BETWEEN ?1 AND ?2 ORDER BY f.processed_at`, from, to);

// ---------- the figures behind the Refund Policy calculation ----------
export type OrderForRefund = { id: string; reference: string; programme_slug: string; method: string; status: string; total_kobo: number; refunded_kobo: number;
  refunded_at: string | null; created_at: string; first_name: string; surname: string | null; email: string };
export const orderForRefund = (db: DB, reference: string) => one<OrderForRefund>(db,
  "SELECT o.id, o.reference, o.programme_slug, o.method, o.status, o.total_kobo, o.refunded_kobo, o.refunded_at, o.created_at, r.first_name, r.surname, r.email FROM orders o JOIN registrations r ON r.id = o.registration_id WHERE o.reference = ?1", reference);
export type PaymentForRefund = { id: string; provider: string; provider_ref: string; amount_kobo: number; fee_kobo: number | null; currency: string; paid_at: string; instalment_id: string | null };
export const orderPayments = (db: DB, orderId: string) => all<PaymentForRefund>(db,
  "SELECT id, provider, provider_ref, amount_kobo, fee_kobo, currency, paid_at, instalment_id FROM payments WHERE order_id = ?1 AND status = 'success' ORDER BY paid_at DESC", orderId);
// The learner's enrolment for this order (linked by order, or by the learner's email and the programme), with the
// classes so far: the first that took place (or was due to, if not marked yet), and how many were delivered
// (held, or missed by the learner). Cancelled and rescheduled classes do not count.
export const enrolmentClasses = (db: DB, orderId: string, now: string) => one<{ enrolment_id: string; status: string; training_months: number | null;
  first_session: string | null; delivered: number; weekly: number }>(db,
  `SELECT e.id AS enrolment_id, e.status, e.training_months,
    (SELECT MIN(starts_at) FROM class_sessions s WHERE s.enrolment_id = e.id AND (s.status IN ('completed', 'missed') OR (s.status = 'scheduled' AND s.starts_at <= ?2))) AS first_session,
    (SELECT COUNT(*) FROM class_sessions s WHERE s.enrolment_id = e.id AND s.status IN ('completed', 'missed')) AS delivered,
    (SELECT COUNT(*) FROM timetables t WHERE t.enrolment_id = e.id AND t.effective_to IS NULL) AS weekly
   FROM enrolments e JOIN orders o ON o.id = ?1 JOIN registrations r ON r.id = o.registration_id
   WHERE e.order_id = o.id OR (e.programme_slug = o.programme_slug AND e.student_id = (SELECT u.id FROM users u WHERE u.email = lower(r.email)))
   ORDER BY CASE WHEN e.order_id = o.id THEN 0 ELSE 1 END LIMIT 1`, orderId, now);

// ---------- changes ----------
export const createRefund = (db: DB, row: Omit<RefundRow, "approved_by" | "approved_at" | "self_approved" | "decision_note" | "rejected_by" | "rejected_at" | "processed_by" | "processing_at" | "processed_at" | "failed_at" | "failure_reason" | "bank_reference">) =>
  insert(db, "refunds", row);
export const refundCountForOrder = async (db: DB, orderId: string) => (await one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM refunds WHERE order_id = ?1", orderId))?.n ?? 0;

// Compare-and-set: each change applies only if the refund is still in one of the expected statuses (two people
// clicking at once cannot both act). Returns true when this call made the change.
export async function moveRefund(db: DB, id: string, from: RefundStatus[], patch: Partial<RefundRow>, at: string): Promise<boolean> {
  const cols = Object.keys(patch).filter((k) => (patch as Record<string, unknown>)[k] !== undefined);
  const sets = [...cols.map((c, i) => `${c} = ?${i + 4}`), "updated_at = ?3"];
  return (await run(db, `UPDATE refunds SET ${sets.join(", ")} WHERE id = ?1 AND status IN (SELECT value FROM json_each(?2))`,
    id, JSON.stringify(from), at, ...cols.map((c) => (patch as Record<string, string | number | null>)[c]))) > 0;
}
// Saves the Paystack legs (sent, queued, processed or failed) without changing anything else.
export const saveLegs = (db: DB, id: string, legs: Leg[], at: string) => run(db, "UPDATE refunds SET legs_json = ?2, updated_at = ?3 WHERE id = ?1", id, JSON.stringify(legs), at);
export const refundByPaystackId = (db: DB, refundId: string) => one<RefundRow>(db,
  "SELECT * FROM refunds WHERE status IN ('processing', 'failed') AND EXISTS (SELECT 1 FROM json_each(refunds.legs_json) WHERE json_extract(value, '$.refundId') = ?1) LIMIT 1", refundId);

// Other administrators who could approve: Finance or Super Administrators, the owner, and existing administrators
// without a group (who keep full day-to-day access unless the owner restricted them to read-only). When there is at
// least one, the requester may not approve their own request.
export const otherApprovers = async (db: DB, requesterId: string, ownerEmail: string, unassignedMay: boolean) => (await one<{ n: number }>(db,
  `SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND status = 'active' AND removed_at IS NULL AND id != ?1
    AND (admin_role IN ('finance', 'super') OR (admin_role IS NULL AND (?3 = 1 OR (?2 != '' AND lower(email) = ?2))))`, requesterId, ownerEmail, unassignedMay ? 1 : 0))?.n ?? 0;

// The money is back with the learner. One batch:
//   - the refund is processed (only if it was still processing/approved: safe to call twice);
//   - the order records what was refunded; a full refund marks the paid parts refunded;
//   - when the refund ends the learner's place: the order is cancelled, unpaid parts are cancelled (no more reminders),
//     the enrolment is withdrawn, its future classes are cancelled and its weekly timetable ends today.
export async function completeRefund(db: DB, f: RefundRow, o: { paidKobo: number; by: string | null; bankReference?: string | null; at: string; today: string }): Promise<boolean> {
  const full = f.amount_kobo >= o.paidKobo - (await refundedSoFar(db, f.order_id));
  const s = [
    stmt(db, "UPDATE refunds SET status = 'processed', processed_at = ?2, processed_by = COALESCE(?3, processed_by), bank_reference = COALESCE(?4, bank_reference), failure_reason = NULL, updated_at = ?2 WHERE id = ?1 AND status IN ('approved', 'processing', 'failed')",
      f.id, o.at, o.by, o.bankReference ?? null),
    // Counted once: only by the call whose processed_at was just written.
    stmt(db, "UPDATE orders SET refunded_kobo = refunded_kobo + ?2, refunded_at = ?3 WHERE id = ?1 AND EXISTS (SELECT 1 FROM refunds WHERE id = ?4 AND status = 'processed' AND processed_at = ?3)", f.order_id, f.amount_kobo, o.at, f.id),
  ];
  if (full) s.push(stmt(db, "UPDATE instalments SET refunded_at = ?2 WHERE order_id = ?1 AND status = 'paid' AND refunded_at IS NULL", f.order_id, o.at));
  if (f.ends_place) s.push(
    stmt(db, "UPDATE orders SET status = 'cancelled' WHERE id = ?1", f.order_id),
    stmt(db, "UPDATE instalments SET cancelled_at = ?2 WHERE order_id = ?1 AND status != 'paid' AND cancelled_at IS NULL", f.order_id, o.at),
    stmt(db, `UPDATE class_sessions SET status = 'cancelled', notes = COALESCE(notes || ' ', '') || '(cancelled: refund)' WHERE status = 'scheduled' AND starts_at > ?2
      AND enrolment_id IN (SELECT e.id FROM enrolments e JOIN orders o ON o.id = ?1 JOIN registrations r ON r.id = o.registration_id WHERE e.order_id = o.id OR (e.programme_slug = o.programme_slug AND e.student_id = (SELECT u.id FROM users u WHERE u.email = lower(r.email))))`, f.order_id, o.at),
    stmt(db, `UPDATE timetables SET effective_to = ?2 WHERE effective_to IS NULL
      AND enrolment_id IN (SELECT e.id FROM enrolments e JOIN orders o ON o.id = ?1 JOIN registrations r ON r.id = o.registration_id WHERE e.order_id = o.id OR (e.programme_slug = o.programme_slug AND e.student_id = (SELECT u.id FROM users u WHERE u.email = lower(r.email))))`, f.order_id, o.today),
    stmt(db, `UPDATE enrolments SET status = 'withdrawn' WHERE status IN ('active', 'paused')
      AND id IN (SELECT e.id FROM enrolments e JOIN orders o ON o.id = ?1 JOIN registrations r ON r.id = o.registration_id WHERE e.order_id = o.id OR (e.programme_slug = o.programme_slug AND e.student_id = (SELECT u.id FROM users u WHERE u.email = lower(r.email))))`, f.order_id),
  );
  const res = await batch(db, s);
  return (res[0].meta.changes ?? 0) > 0;
}
const refundedSoFar = async (db: DB, orderId: string) => (await one<{ k: number }>(db, "SELECT refunded_kobo AS k FROM orders WHERE id = ?1", orderId))?.k ?? 0;

// ---------- learner access ----------
// After a refund that ended the learner's place, learning content is closed: the learner has an order cancelled by a
// refund and no other admitted (part-paid or paid) order. With `slug`, only that programme is checked.
export const accessEndedByRefund = async (db: DB, email: string, slug: string | null) => !!(await one<{ x: number }>(db,
  `SELECT 1 AS x FROM orders o JOIN registrations r ON r.id = o.registration_id WHERE lower(r.email) = lower(?1) AND o.status = 'cancelled' AND o.refunded_at IS NOT NULL AND (?2 IS NULL OR o.programme_slug = ?2)
    AND NOT EXISTS (SELECT 1 FROM orders o2 JOIN registrations r2 ON r2.id = o2.registration_id WHERE lower(r2.email) = lower(?1) AND o2.status IN ('part_paid', 'paid') AND (?2 IS NULL OR o2.programme_slug = ?2)) LIMIT 1`, email, slug));
