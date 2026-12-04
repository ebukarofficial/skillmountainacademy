// Prompt 09: data access for payment exceptions, reconciliation, instalment extensions, the learner's payment standing
// and children's enquiries. SQL lives only in data-layer files.
import { all, one, run, type DB } from "./base";

// ---------- learner standing ----------
// Unpaid parts of the learner's ADMITTED orders (first payment made); part 1 of a pending order is an abandoned
// registration, not an overdue fee.
export type UnpaidPart = { id: string; order_id: string; reference: string; order_reference: string; method: string; programme_slug: string; seq: number; amount_kobo: number; due_date: string; extended_to: string | null; status: string };
export const unpaidParts = (db: DB, userId: string, email: string) => all<UnpaidPart>(db,
  `SELECT i.id, i.order_id, i.reference, o.reference AS order_reference, o.method, o.programme_slug, i.seq, i.amount_kobo, i.due_date, i.extended_to, i.status FROM instalments i JOIN orders o ON o.id = i.order_id JOIN registrations r ON r.id = o.registration_id WHERE (r.email = ?2 OR o.id IN (SELECT order_id FROM enrolments WHERE student_id = ?1 AND order_id IS NOT NULL)) AND o.status IN ('part_paid', 'paid') AND i.status != 'paid' ORDER BY i.due_date LIMIT 20`, userId, email);

// ---------- exceptions ----------
export type ExceptionRow = { id: string; kind: string; provider: string; provider_ref: string; charge_id: string | null; order_id: string | null; instalment_id: string | null; payment_id: string | null;
  amount_kobo: number | null; currency: string | null; expected_kobo: number | null; payer_email: string | null; paid_at: string | null; detail: string | null; status: string;
  resolution_note: string | null; resolved_by: string | null; resolved_at: string | null; notified_at: string | null; created_at: string;
  order_reference: string | null; seq: number | null; programme_slug: string | null; resolver_name: string | null };
const EXC = `SELECT x.*, o.reference AS order_reference, i.seq, o.programme_slug, u.full_name AS resolver_name FROM payment_exceptions x LEFT JOIN orders o ON o.id = x.order_id LEFT JOIN instalments i ON i.id = x.instalment_id LEFT JOIN users u ON u.id = x.resolved_by`;
export const listExceptions = (db: DB, status: string | null, limit: number, offset: number) =>
  all<ExceptionRow>(db, `${EXC} WHERE (?1 IS NULL OR x.status = ?1) ORDER BY x.status = 'needs_review' DESC, x.created_at DESC LIMIT ?2 OFFSET ?3`, status, limit, offset);
export const getException = (db: DB, id: string) => one<ExceptionRow>(db, `${EXC} WHERE x.id = ?1`, id);
export const exceptionCounts = (db: DB) => all<{ status: string; n: number }>(db, "SELECT status, COUNT(*) AS n FROM payment_exceptions GROUP BY status");
/** Compare-and-set: only an exception still awaiting review can be resolved, once. */
export const resolveException = (db: DB, id: string, status: "matched" | "refunded" | "dismissed", note: string, by: string, at: string, link?: { order_id: string; instalment_id: string; payment_id: string | null }) =>
  run(db, `UPDATE payment_exceptions SET status = ?2, resolution_note = ?3, resolved_by = ?4, resolved_at = ?5, order_id = COALESCE(?6, order_id), instalment_id = COALESCE(?7, instalment_id), payment_id = COALESCE(?8, payment_id) WHERE id = ?1 AND status = 'needs_review'`,
    id, status, note, by, at, link?.order_id ?? null, link?.instalment_id ?? null, link?.payment_id ?? null);
/** Records the money of a matched exception as the part's payment (same atomic update as a Paystack payment). */
export const recordExceptionPayment = async (db: DB, p: { id: string; orderId: string; instalmentId: string; provider: string; providerRef: string; amountKobo: number; paidAt: string }) => {
  const res = await db.batch([
    db.prepare(`INSERT INTO payments (id, order_id, instalment_id, provider, provider_ref, amount_kobo, currency, status, paid_at, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'NGN', 'success', ?7, ?7) ON CONFLICT(provider_ref) DO NOTHING`)
      .bind(p.id, p.orderId, p.instalmentId, p.provider, p.providerRef, p.amountKobo, p.paidAt),
    db.prepare("UPDATE instalments SET status = 'paid', paid_at = ?2 WHERE id = ?1 AND status != 'paid'").bind(p.instalmentId, p.paidAt),
    db.prepare(`UPDATE orders SET status = CASE WHEN (SELECT COUNT(*) FROM instalments WHERE order_id = ?1 AND status != 'paid') = 0 THEN 'paid' ELSE 'part_paid' END WHERE id = ?1`).bind(p.orderId),
  ]);
  return (res[0].meta.changes ?? 0) > 0;
};

// ---------- extensions ----------
export const extendInstalment = (db: DB, id: string, until: string, reason: string, by: string, at: string) =>
  run(db, "UPDATE instalments SET extended_to = ?2, extension_reason = ?3, extended_by = ?4, extended_at = ?5, status = CASE WHEN status = 'overdue' THEN 'due' ELSE status END, overdue_reminder_at = NULL WHERE id = ?1 AND status != 'paid'",
    id, until, reason, by, at);

// ---------- reconciliation ----------
// Expected: parts whose (possibly extended) due date falls in the range, for admitted orders, and first parts of orders
// made in the range. Received: every payment recorded in the range (Paystack and manual), with the part it paid.
export type ExpectedRow = { instalment_id: string; order_reference: string; method: string; programme_slug: string; seq: number; amount_kobo: number; due: string; status: string; paid_at: string | null; paid_kobo: number | null; provider: string | null; name: string; email: string };
export const expectedInRange = (db: DB, from: string, to: string) => all<ExpectedRow>(db,
  `SELECT i.id AS instalment_id, o.reference AS order_reference, o.method, o.programme_slug, i.seq, i.amount_kobo, CASE WHEN i.seq = 1 THEN substr(o.created_at, 1, 10) ELSE max(i.due_date, COALESCE(i.extended_to, i.due_date)) END AS due, i.status, i.paid_at, (SELECT SUM(p.amount_kobo) FROM payments p WHERE p.instalment_id = i.id) AS paid_kobo, (SELECT p.provider FROM payments p WHERE p.instalment_id = i.id ORDER BY p.created_at LIMIT 1) AS provider, trim(r.first_name || ' ' || COALESCE(r.surname, '')) AS name, r.email FROM instalments i JOIN orders o ON o.id = i.order_id JOIN registrations r ON r.id = o.registration_id WHERE o.status != 'cancelled' AND (CASE WHEN i.seq = 1 THEN substr(o.created_at, 1, 10) ELSE max(i.due_date, COALESCE(i.extended_to, i.due_date)) END) BETWEEN ?1 AND ?2 ORDER BY due, o.reference, i.seq LIMIT 2000`, from, to);
export type ReceivedRow = { id: string; provider: string; provider_ref: string; amount_kobo: number; currency: string; paid_at: string; order_reference: string; seq: number | null; programme_slug: string; name: string; email: string };
export const receivedInRange = (db: DB, from: string, to: string) => all<ReceivedRow>(db,
  `SELECT p.id, p.provider, p.provider_ref, p.amount_kobo, p.currency, COALESCE(p.paid_at, p.created_at) AS paid_at, o.reference AS order_reference, i.seq, o.programme_slug, trim(r.first_name || ' ' || COALESCE(r.surname, '')) AS name, r.email FROM payments p JOIN orders o ON o.id = p.order_id JOIN registrations r ON r.id = o.registration_id LEFT JOIN instalments i ON i.id = p.instalment_id WHERE substr(COALESCE(p.paid_at, p.created_at), 1, 10) BETWEEN ?1 AND ?2 ORDER BY paid_at LIMIT 2000`, from, to);
export const exceptionsInRange = (db: DB, from: string, to: string) => all<{ status: string; n: number; kobo: number | null }>(db,
  "SELECT status, COUNT(*) AS n, SUM(CASE WHEN currency IS NULL OR currency = 'NGN' THEN amount_kobo END) AS kobo FROM payment_exceptions WHERE substr(COALESCE(paid_at, created_at), 1, 10) BETWEEN ?1 AND ?2 GROUP BY status", from, to);

// Unpaid parts that a bank transfer could be paying (for statement matching): any unpaid part of a live order.
export type OpenPart = { instalment_id: string; order_reference: string; seq: number; amount_kobo: number; method: string; first_name: string; surname: string | null; due: string };
export const openParts = (db: DB) => all<OpenPart>(db,
  `SELECT i.id AS instalment_id, o.reference AS order_reference, i.seq, i.amount_kobo, o.method, r.first_name, r.surname, max(i.due_date, COALESCE(i.extended_to, i.due_date)) AS due FROM instalments i JOIN orders o ON o.id = i.order_id JOIN registrations r ON r.id = o.registration_id WHERE i.status != 'paid' AND o.status != 'cancelled' ORDER BY i.due_date LIMIT 3000`);

// ---------- children's enquiries ----------
export type ChildEnquiry = { id: string; created_at: string; parent_name: string; email: string; phone: string; child_age: number; programme_interest: string; message: string | null;
  status: string; notes_json: string; updated_at: string | null; updated_by: string | null; updater_name: string | null };
const CHILD = "SELECT e.*, u.full_name AS updater_name FROM children_enquiries e LEFT JOIN users u ON u.id = e.updated_by";
export const listChildEnquiries = (db: DB, f: { status: string | null; q: string | null; limit: number; offset: number }) => all<ChildEnquiry>(db,
  `${CHILD} WHERE (?1 IS NULL OR e.status = ?1) AND (?2 IS NULL OR lower(e.parent_name) LIKE ?2 OR lower(e.email) LIKE ?2 OR e.phone LIKE ?2 OR lower(e.programme_interest) LIKE ?2) ORDER BY e.status = 'new' DESC, e.created_at DESC LIMIT ?3 OFFSET ?4`, f.status, f.q ? `%${f.q.toLowerCase().replace(/[%_]/g, "")}%` : null, f.limit, f.offset);
export const childEnquiryCounts = (db: DB) => all<{ status: string; n: number }>(db, "SELECT status, COUNT(*) AS n FROM children_enquiries GROUP BY status");
export const getChildEnquiry = (db: DB, id: string) => one<ChildEnquiry>(db, `${CHILD} WHERE e.id = ?1`, id);
/** Compare-and-set on the previous updated_at, so two people editing at once cannot overwrite each other. */
export const updateChildEnquiry = (db: DB, id: string, status: string, notesJson: string, by: string, at: string, prevUpdatedAt: string | null) =>
  run(db, "UPDATE children_enquiries SET status = ?2, notes_json = ?3, updated_by = ?4, updated_at = ?5 WHERE id = ?1 AND updated_at IS ?6", id, status, notesJson, by, at, prevUpdatedAt);
