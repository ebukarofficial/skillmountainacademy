// Repository layer: the ONLY place that talks to D1. Routes call these functions, so the database can be moved
// later by rewriting this one file. Every query is a prepared statement with bound values.
import { ApiError, notConfigured } from "./http";

export type RegistrationRow = {
  id: string; created_at: string; role: "learner" | "parent" | "child" | "group_member"; lead_id: string | null;
  programme_slug: string; first_name: string; middle_name: string | null; surname: string | null; email: string;
  phone: string | null; country: string | null; city: string | null; adult: string | null; education: string | null;
  english: string | null; computer_literate: string | null; background: string | null; background_detail: string | null;
  why: string | null; goals: string | null; industry: string | null; guardian_name: string | null; guardian_phone: string | null;
  terms: string | null; ip_hash: string | null;
};
export type OrderRow = {
  id: string; reference: string; created_at: string; registration_id: string; programme_slug: string; plan: "full" | "parts";
  method: "paystack" | "bank"; total_kobo: number; regular_kobo: number; hold_id: string | null; group_size: number;
  display_currency: string; fx_rate: number | null; fx_at: string | null; status: "pending" | "part_paid" | "paid" | "cancelled";
  expired_at?: string | null; abandon_reminder_at?: string | null; // Prompt 09 (migration 0022)
};
export type PaymentAttempt = {
  id: string; order_id: string; instalment_id: string; attempt: number; reference: string; state: "claimed" | "initialized" | "failed" | "uncertain" | "released";
  authorization_url: string | null; access_code: string | null; detail: string | null; claimed_at: string; updated_at: string; released_by: string | null; released_reason: string | null;
  // Stage E.4 (migration 0018)
  version: number; verified_status: string | null; verified_at: string | null; verified_version: number | null; first_verified_at: string | null; outcome: "paid" | "reconcile" | null;
};
export type InstalmentRow = {
  id: string; order_id: string; seq: number; amount_kobo: number; due_date: string; reference: string;
  status: "due" | "paid" | "overdue"; reminder_sent_at: string | null; link_sent_at: string | null; paid_at: string | null;
  overdue_reminder_at?: string | null; extended_to?: string | null; // Prompt 09 (migration 0022)
};
export type HoldRow = {
  id: string; visitor_hash: string; ip_hash: string | null; programme_slug: string; started_at: string; expires_at: string; cooldown_until: string;
};
export type EnquiryRow = {
  id: string; created_at: string; parent_name: string; email: string; phone: string; child_age: number;
  programme_interest: string; message: string | null; ip_hash: string | null;
};

const REG_COLS: (keyof RegistrationRow)[] = [
  "id", "created_at", "role", "lead_id", "programme_slug", "first_name", "middle_name", "surname", "email", "phone", "country", "city",
  "adult", "education", "english", "computer_literate", "background", "background_detail", "why", "goals", "industry",
  "guardian_name", "guardian_phone", "terms", "ip_hash",
];
const ORDER_COLS: (keyof OrderRow)[] = [
  "id", "reference", "created_at", "registration_id", "programme_slug", "plan", "method", "total_kobo", "regular_kobo", "hold_id",
  "group_size", "display_currency", "fx_rate", "fx_at", "status",
];
// Stage D/D.1 (migrations 0012, 0013): the pricing record written with every new order.
export type PricingRecord = {
  residence_country: string | null; ip_country: string | null; pricing_tier: string; tuition_currency: string; tuition_minor: number | null;
  charge_currency: "NGN"; pricing_snapshot: string; idempotency_key: string | null; request_fingerprint: string | null;
};
const PRICING_COLS: (keyof PricingRecord)[] = ["residence_country", "ip_country", "pricing_tier", "tuition_currency", "tuition_minor", "charge_currency", "pricing_snapshot", "idempotency_key", "request_fingerprint"];
let integrityColumns: boolean | null = null;
// Whether this database can hold the pricing record (0012 and 0013 applied). Checked once per Worker instance.
export async function orderIntegritySupported(db: D1Database): Promise<boolean> {
  if (integrityColumns) return true;
  try {
    const cols = (await db.prepare("SELECT name FROM pragma_table_info('orders')").all<{ name: string }>()).results.map((r) => r.name);
    const attempts = await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'payment_attempts'").first();
    integrityColumns = !!attempts && ["pricing_snapshot", "idempotency_key", "request_fingerprint", "payment_init"].every((c) => cols.includes(c));
  } catch { integrityColumns = false; }
  return integrityColumns;
}
const INST_COLS: (keyof InstalmentRow)[] = ["id", "order_id", "seq", "amount_kobo", "due_date", "reference", "status", "reminder_sent_at", "link_sent_at", "paid_at"];

const insert = (table: string, cols: string[]) => `INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols.map((_, i) => `?${i + 1}`).join(", ")})`;

// Turns "no such table" (migrations not applied yet) into a clear 503 instead of a crash.
async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    if (/no such table/i.test(msg)) throw notConfigured("The database");
    throw e;
  }
}

export class Repo {
  db: D1Database;
  constructor(db: D1Database | undefined) {
    if (!db) throw notConfigured("The database");
    this.db = db;
  }

  // ---------- rate limits ----------
  // Fixed window: returns true while the key is within `limit` hits per `windowSec`. One write per call.
  async hit(key: string, limit: number, windowSec: number): Promise<boolean> {
    const start = Math.floor(Date.now() / 1000 / windowSec) * windowSec;
    const row = await guard(() => this.db.prepare(
      `INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, 1) ON CONFLICT(key) DO UPDATE SET count = CASE WHEN window_start = ?2 THEN count + 1 ELSE 1 END, window_start = ?2 RETURNING count`).bind(key, start).first<{ count: number }>());
    return (row?.count ?? 1) <= limit;
  }
  async limitOrThrow(key: string, limit: number, windowSec: number): Promise<void> {
    if (!(await this.hit(key, limit, windowSec))) throw new ApiError(429, "rate_limited", "Too many attempts. Please wait a few minutes and try again.");
  }

  // ---------- registrations, orders, instalments: written together in one atomic batch ----------
  // One D1 batch = one SQL transaction (Cloudflare D1: "Batched statements are SQL transactions ... it aborts or rolls back
  // the entire sequence"). Stage D.1: the order's pricing record is part of the order row itself, so the registration,
  // the order WITH its pricing snapshot, and the instalments are written together or not at all.
  async createRegistration(b: { people: RegistrationRow[]; order: OrderRow; instalments: InstalmentRow[]; pricing?: PricingRecord }): Promise<void> {
    const orderCols = [...ORDER_COLS, ...(b.pricing ? PRICING_COLS : [])];
    const orderVals = [...ORDER_COLS.map((c) => b.order[c] ?? null), ...(b.pricing ? PRICING_COLS.map((c) => b.pricing![c] ?? null) : [])];
    const stmts = [
      ...b.people.map((r) => this.db.prepare(insert("registrations", REG_COLS)).bind(...REG_COLS.map((c) => r[c] ?? null))),
      this.db.prepare(insert("orders", orderCols as string[])).bind(...orderVals),
      ...b.instalments.map((i) => this.db.prepare(insert("instalments", INST_COLS)).bind(...INST_COLS.map((c) => i[c] ?? null))),
    ];
    await guard(() => this.db.batch(stmts));
  }

  getOrderByIdempotencyKey(key: string) {
    return guard(() => this.db.prepare("SELECT * FROM orders WHERE idempotency_key = ?1").bind(key).first<OrderRow & { request_fingerprint: string | null; payment_init: string | null }>());
  }
  pricingSummary(orderId: string) {
    return guard(() => this.db.prepare("SELECT pricing_tier, residence_country, ip_country FROM orders WHERE id = ?1").bind(orderId).first<{ pricing_tier: string | null; residence_country: string | null; ip_country: string | null }>());
  }
  // ---------- Stage D.1.1: Paystack checkout attempts (migration 0014) ----------
  activeAttempt(instalmentId: string) {
    return guard(() => this.db.prepare("SELECT * FROM payment_attempts WHERE instalment_id = ?1 AND state IN ('claimed', 'initialized', 'uncertain')").bind(instalmentId).first<PaymentAttempt>());
  }
  // Whether an order may be paid online: it has its pricing record, or it predates the first order that has one
  // (a historical order, made before Stage D). Anything else is an order created outside the integrity path.
  async paymentIntegrity(orderId: string) {
    const r = await guard(() => this.db.prepare(`SELECT o.created_at, o.pricing_snapshot IS NOT NULL AS has_snapshot, (SELECT MIN(created_at) FROM orders WHERE pricing_snapshot IS NOT NULL) AS boundary FROM orders o WHERE o.id = ?1`).bind(orderId).first<{ created_at: string; has_snapshot: number; boundary: string | null }>());
    if (!r) return { ok: false, historical: false };
    if (r.has_snapshot) return { ok: true, historical: false };
    const historical = !r.boundary || r.created_at < r.boundary;
    return { ok: historical, historical };
  }
  getAttempt(id: string) {
    return guard(() => this.db.prepare("SELECT * FROM payment_attempts WHERE id = ?1").bind(id).first<PaymentAttempt>());
  }
  async nextAttemptNo(instalmentId: string) {
    const r = await guard(() => this.db.prepare("SELECT COALESCE(MAX(attempt), 0) AS n FROM payment_attempts WHERE instalment_id = ?1").bind(instalmentId).first<{ n: number }>());
    return (r?.n ?? 0) + 1;
  }
  // The claim: a single INSERT. The partial unique index rejects it when another attempt is active, so only one request
  // can ever hold the right to call Paystack for an instalment. Returns false when someone else holds it.
  // Stage E.4: null when the part may not get a new checkout at all (paid, or an attempt needs reconciliation; trigger).
  async claimAttempt(a: { id: string; order_id: string; instalment_id: string; attempt: number; reference: string; at: string }): Promise<boolean | null> {
    try {
      await this.db.prepare("INSERT INTO payment_attempts (id, order_id, instalment_id, attempt, reference, state, claimed_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, 'claimed', ?6, ?6)")
        .bind(a.id, a.order_id, a.instalment_id, a.attempt, a.reference, a.at).run();
      return true;
    } catch (e) {
      const m = String((e as Error)?.message);
      if (/checkout_blocked/.test(m)) return null;
      if (/UNIQUE/i.test(m)) return false;
      throw e;
    }
  }
  // Moves an attempt between states only from the expected state (compare-and-set). Returns whether it changed.
  async moveAttempt(id: string, from: PaymentAttempt["state"][], to: PaymentAttempt["state"], f: { authorization_url?: string; access_code?: string; detail?: string } = {}) {
    const r = await guard(() => this.db.prepare(`UPDATE payment_attempts SET state = ?2, authorization_url = COALESCE(?3, authorization_url), access_code = COALESCE(?4, access_code), detail = COALESCE(?5, detail), updated_at = ?6 WHERE id = ?1 AND state IN (SELECT value FROM json_each(?7))`)
      .bind(id, to, f.authorization_url ?? null, f.access_code ?? null, f.detail ?? null, new Date().toISOString(), JSON.stringify(from)).run());
    return (r.meta.changes ?? 0) > 0;
  }
  // Stage E.4: only the version this worker verified (a trigger also refuses unless the evidence is definite and settled).
  releaseStmt(id: string, by: string, reason: string, at: string, version: number) {
    return this.db.prepare("UPDATE payment_attempts SET state = 'released', released_by = ?2, released_reason = ?3, updated_at = ?4 WHERE id = ?1 AND state IN ('uncertain', 'claimed') AND version = ?5")
      .bind(id, by, reason, at, version);
  }
  // Stage E.4: stores Paystack's answer for the version that was read (compare-and-set); null if the attempt changed or
  // already has an outcome. A definite non-success answer extends the run; anything else ends it.
  evidence(id: string, version: number, status: string, at: string) {
    return guard(() => this.db.prepare(`UPDATE payment_attempts SET verified_status = ?3, verified_at = ?4, version = version + 1, verified_version = version + 1, first_verified_at = CASE WHEN ?3 IN ('failed', 'abandoned') THEN CASE WHEN verified_status IN ('failed', 'abandoned') THEN COALESCE(first_verified_at, ?4) ELSE ?4 END END WHERE id = ?1 AND version = ?2 AND outcome IS NULL RETURNING *`).bind(id, version, status, at).first<PaymentAttempt>());
  }
  // A successful charge that cannot be recorded as a normal payment (wrong amount or currency): a person must look at it.
  flagAttempt(reference: string) {
    return this.db.prepare("UPDATE payment_attempts SET outcome = 'reconcile' WHERE reference = ?1 AND outcome IS NULL").bind(reference).run();
  }
  async listAttempts(states: string[]) {
    const r = await guard(() => this.db.prepare(`SELECT a.*, o.reference AS order_reference, i.seq, i.amount_kobo, i.status AS instalment_status FROM payment_attempts a JOIN orders o ON o.id = a.order_id JOIN instalments i ON i.id = a.instalment_id WHERE a.state IN (SELECT value FROM json_each(?1)) ORDER BY a.updated_at DESC LIMIT 200`).bind(JSON.stringify(states)).all());
    return r.results;
  }
  getOrderByReference(ref: string) {
    return guard(() => this.db.prepare("SELECT * FROM orders WHERE reference = ?1").bind(ref).first<OrderRow>());
  }
  getOrder(id: string) {
    return guard(() => this.db.prepare("SELECT * FROM orders WHERE id = ?1").bind(id).first<OrderRow>());
  }
  getRegistration(id: string) {
    return guard(() => this.db.prepare("SELECT * FROM registrations WHERE id = ?1").bind(id).first<RegistrationRow>());
  }
  async groupMembers(leadId: string) {
    const r = await guard(() => this.db.prepare("SELECT * FROM registrations WHERE lead_id = ?1 AND role = 'group_member'").bind(leadId).all<RegistrationRow>());
    return r.results;
  }
  getInstalmentByReference(ref: string) {
    return guard(() => this.db.prepare("SELECT * FROM instalments WHERE reference = ?1").bind(ref).first<InstalmentRow>());
  }
  getInstalment(id: string) {
    return guard(() => this.db.prepare("SELECT * FROM instalments WHERE id = ?1").bind(id).first<InstalmentRow>());
  }
  async instalments(orderId: string) {
    const r = await guard(() => this.db.prepare("SELECT * FROM instalments WHERE order_id = ?1 ORDER BY seq").bind(orderId).all<InstalmentRow>());
    return r.results;
  }

  // ---------- payments (idempotent) ----------
  // Records a successful payment exactly once. Returns false if this provider reference was already processed.
  // The payment row, the instalment status and the order status change together in one batch.
  async recordPayment(p: { id: string; orderId: string; instalmentId: string; providerRef: string; amountKobo: number; currency: string; paidAt: string; eventId: string; feeKobo?: number | null }): Promise<boolean> {
    const res = await guard(() => this.db.batch([
      this.db.prepare("INSERT INTO webhook_events (id, received_at) VALUES (?1, ?2) ON CONFLICT(id) DO NOTHING").bind(p.eventId, p.paidAt),
      // Prompt 10: the Paystack fee is saved when the charge carries it (column added by 0023). Without a fee the
      // statement is the one older schemas know.
      (p.feeKobo == null
        ? this.db.prepare(`INSERT INTO payments (id, order_id, instalment_id, provider, provider_ref, amount_kobo, currency, status, paid_at, created_at) VALUES (?1, ?2, ?3, 'paystack', ?4, ?5, ?6, 'success', ?7, ?7) ON CONFLICT(provider_ref) DO NOTHING`)
          .bind(p.id, p.orderId, p.instalmentId, p.providerRef, p.amountKobo, p.currency, p.paidAt)
        : this.db.prepare(`INSERT INTO payments (id, order_id, instalment_id, provider, provider_ref, amount_kobo, currency, status, paid_at, created_at, fee_kobo) VALUES (?1, ?2, ?3, 'paystack', ?4, ?5, ?6, 'success', ?7, ?7, ?8) ON CONFLICT(provider_ref) DO NOTHING`)
          .bind(p.id, p.orderId, p.instalmentId, p.providerRef, p.amountKobo, p.currency, p.paidAt, p.feeKobo)),
      this.db.prepare("UPDATE instalments SET status = 'paid', paid_at = ?2 WHERE id = ?1 AND status != 'paid'").bind(p.instalmentId, p.paidAt),
      this.db.prepare(`UPDATE orders SET status = CASE WHEN (SELECT COUNT(*) FROM instalments WHERE order_id = ?1 AND status != 'paid') = 0 THEN 'paid' ELSE 'part_paid' END WHERE id = ?1`).bind(p.orderId),
    ]));
    return (res[1].meta.changes ?? 0) > 0;
  }

  // ---------- instalment schedule (cron) ----------
  // Parts 2 and 3 that need their due-date notice (due today or earlier, not sent yet) or a reminder (due in 3 days,
  // not sent yet). One query with the learner's contact details. Prompt 09: bank-transfer orders are included (their
  // notice carries the bank details instead of a Paystack link), and a Finance extension moves the due date.
  async instalmentsToNotify(today: string, reminderDay: string, limit: number) {
    const r = await guard(() => this.db.prepare(
      `SELECT i.*, o.reference AS order_reference, o.programme_slug, o.method, r.email, r.first_name FROM instalments i JOIN orders o ON o.id = i.order_id JOIN registrations r ON r.id = o.registration_id WHERE i.status IN ('due', 'overdue') AND i.seq > 1 AND o.status != 'cancelled' AND o.status != 'pending' AND ((max(i.due_date, COALESCE(i.extended_to, i.due_date)) <= ?1 AND i.link_sent_at IS NULL) OR (max(i.due_date, COALESCE(i.extended_to, i.due_date)) = ?2 AND i.reminder_sent_at IS NULL)) ORDER BY i.due_date LIMIT ?3`).bind(today, reminderDay, limit).all<InstalmentRow & { order_reference: string; programme_slug: string; method: string; email: string; first_name: string }>());
    return r.results;
  }
  // Parts more than 14 days late (for the owner's daily digest). Prompt 10: never for a cancelled (expired or refunded) order.
  async longOverdue(beforeDate: string) {
    const r = await guard(() => this.db.prepare(
      `SELECT i.reference, i.amount_kobo, i.due_date, r.email, r.first_name, o.programme_slug FROM instalments i JOIN orders o ON o.id = i.order_id JOIN registrations r ON r.id = o.registration_id WHERE i.status = 'overdue' AND o.status != 'cancelled' AND max(i.due_date, COALESCE(i.extended_to, i.due_date)) < ?1 ORDER BY i.due_date LIMIT 100`).bind(beforeDate)
      .all<{ reference: string; amount_kobo: number; due_date: string; email: string; first_name: string; programme_slug: string }>());
    return r.results;
  }
  async markOverdue(beforeDate: string): Promise<number> {
    const r = await guard(() => this.db.prepare("UPDATE instalments SET status = 'overdue' WHERE status = 'due' AND seq > 1 AND max(due_date, COALESCE(extended_to, due_date)) < ?1 AND order_id NOT IN (SELECT id FROM orders WHERE status = 'cancelled')").bind(beforeDate).run());
    return r.meta.changes ?? 0;
  }

  // ---------- Prompt 09: overdue reminder (+3 days), abandoned orders, payment exceptions ----------
  async instalmentsOverdueReminder(cutoff: string, limit: number) {
    const r = await guard(() => this.db.prepare(
      `SELECT i.*, o.reference AS order_reference, o.programme_slug, o.method, r.email, r.first_name FROM instalments i JOIN orders o ON o.id = i.order_id JOIN registrations r ON r.id = o.registration_id WHERE i.status IN ('due', 'overdue') AND i.seq > 1 AND o.status IN ('part_paid', 'paid') AND i.overdue_reminder_at IS NULL AND max(i.due_date, COALESCE(i.extended_to, i.due_date)) <= ?1 ORDER BY i.due_date LIMIT ?2`)
      .bind(cutoff, limit).all<InstalmentRow & { order_reference: string; programme_slug: string; method: string; email: string; first_name: string }>());
    return r.results;
  }
  setOverdueReminded(id: string, at: string) {
    return guard(() => this.db.prepare("UPDATE instalments SET overdue_reminder_at = ?2 WHERE id = ?1").bind(id, at).run());
  }
  // Pending orders with no payment at all, no open exception and no Paystack page opened in the last day.
  private static ABANDONED = `FROM orders o JOIN registrations r ON r.id = o.registration_id JOIN instalments i ON i.order_id = o.id AND i.seq = 1 WHERE o.status = 'pending' AND o.expired_at IS NULL AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id) AND NOT EXISTS (SELECT 1 FROM payment_exceptions x WHERE x.order_id = o.id AND x.status = 'needs_review') AND NOT EXISTS (SELECT 1 FROM payment_attempts a WHERE a.order_id = o.id AND (a.state IN ('claimed', 'uncertain') OR (a.state = 'initialized' AND a.updated_at > ?2)))`;
  private static REMIND_SQL = "SELECT o.id, o.reference, o.programme_slug, o.method, o.created_at, i.reference AS inst_reference, i.amount_kobo, r.email, r.first_name "
    + Repo.ABANDONED + " AND o.abandon_reminder_at IS NULL AND o.created_at <= ?1 ORDER BY o.created_at LIMIT ?3";
  private static EXPIRE_SQL = "SELECT o.id, o.reference " + Repo.ABANDONED + " AND o.created_at <= ?1 ORDER BY o.created_at LIMIT ?3";
  async ordersToRemind(createdBefore: string, recentAttempt: string, limit: number) {
    const r = await guard(() => this.db.prepare(Repo.REMIND_SQL)
      .bind(createdBefore, recentAttempt, limit).all<{ id: string; reference: string; programme_slug: string; method: string; created_at: string; inst_reference: string; amount_kobo: number; email: string; first_name: string }>());
    return r.results;
  }
  setAbandonReminded(id: string, at: string) {
    return guard(() => this.db.prepare("UPDATE orders SET abandon_reminder_at = ?2 WHERE id = ?1 AND status = 'pending'").bind(id, at).run());
  }
  async ordersToExpire(createdBefore: string, recentAttempt: string, limit: number) {
    const r = await guard(() => this.db.prepare(Repo.EXPIRE_SQL).bind(createdBefore, recentAttempt, limit).all<{ id: string; reference: string }>());
    return r.results;
  }
  async expireOrder(id: string, at: string): Promise<boolean> {
    const r = await guard(() => this.db.prepare("UPDATE orders SET status = 'cancelled', expired_at = ?2 WHERE id = ?1 AND status = 'pending' AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id = ?1)").bind(id, at).run());
    return (r.meta.changes ?? 0) > 0;
  }
  async addException(e: { id: string; kind: string; provider: "paystack" | "bank"; provider_ref: string; charge_id: string | null; order_id: string | null; instalment_id: string | null; payment_id: string | null;
    amount_kobo: number | null; currency: string | null; expected_kobo: number | null; payer_email: string | null; paid_at: string | null; detail: string | null; created_at: string }): Promise<boolean> {
    const r = await guard(() => this.db.prepare(`INSERT INTO payment_exceptions (id, kind, provider, provider_ref, charge_id, order_id, instalment_id, payment_id, amount_kobo, currency, expected_kobo, payer_email, paid_at, detail, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15) ON CONFLICT(provider_ref) DO NOTHING`)
      .bind(e.id, e.kind, e.provider, e.provider_ref, e.charge_id, e.order_id, e.instalment_id, e.payment_id, e.amount_kobo, e.currency, e.expected_kobo, e.payer_email, e.paid_at, e.detail, e.created_at).run());
    return (r.meta.changes ?? 0) > 0;
  }
  setExceptionNotified(id: string, at: string) {
    return guard(() => this.db.prepare("UPDATE payment_exceptions SET notified_at = ?2 WHERE id = ?1").bind(id, at).run());
  }
  async financeRecipients(): Promise<string[]> {
    const r = await guard(() => this.db.prepare("SELECT email FROM users WHERE role = 'admin' AND admin_role IN ('finance', 'super') AND status = 'active' ORDER BY email LIMIT 10").all<{ email: string }>());
    return r.results.map((x) => x.email);
  }
  setInstalmentSent(id: string, field: "reminder_sent_at" | "link_sent_at", at: string) {
    const sql = field === "reminder_sent_at" ? "UPDATE instalments SET reminder_sent_at = ?2 WHERE id = ?1" : "UPDATE instalments SET link_sent_at = ?2 WHERE id = ?1";
    return guard(() => this.db.prepare(sql).bind(id, at).run());
  }

  // ---------- holds ----------
  getHold(visitorHash: string, slug: string) {
    return guard(() => this.db.prepare("SELECT * FROM holds WHERE visitor_hash = ?1 AND programme_slug = ?2").bind(visitorHash, slug).first<HoldRow>());
  }
  getHoldById(id: string) {
    return guard(() => this.db.prepare("SELECT * FROM holds WHERE id = ?1").bind(id).first<HoldRow>());
  }
  // The latest hold for this network address and programme, so clearing cookies does not restart an offer.
  latestHoldForIp(ipHash: string, slug: string) {
    return guard(() => this.db.prepare("SELECT * FROM holds WHERE ip_hash = ?1 AND programme_slug = ?2 ORDER BY started_at DESC LIMIT 1").bind(ipHash, slug).first<HoldRow>());
  }
  // Starts a hold, or restarts one whose 7-day cooldown has passed.
  async upsertHold(h: HoldRow): Promise<void> {
    await guard(() => this.db.prepare(
      `INSERT INTO holds (id, visitor_hash, ip_hash, programme_slug, started_at, expires_at, cooldown_until) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) ON CONFLICT(visitor_hash, programme_slug) DO UPDATE SET id = excluded.id, ip_hash = excluded.ip_hash, started_at = excluded.started_at, expires_at = excluded.expires_at, cooldown_until = excluded.cooldown_until WHERE holds.cooldown_until <= excluded.started_at`)
      .bind(h.id, h.visitor_hash, h.ip_hash, h.programme_slug, h.started_at, h.expires_at, h.cooldown_until).run());
  }

  // ---------- children's enquiries ----------
  createEnquiry(e: EnquiryRow) {
    const cols = Object.keys(e) as (keyof EnquiryRow)[];
    return guard(() => this.db.prepare(insert("children_enquiries", cols)).bind(...cols.map((c) => e[c] ?? null)).run());
  }

  // Health check used by GET /api/status: are the tables there?
  async tablesReady(): Promise<boolean> {
    try {
      await this.db.prepare("SELECT 1 FROM orders LIMIT 1").first();
      return true;
    } catch {
      return false;
    }
  }
}
