-- Prompt 09 (admissions and payments). Additive only: one new table and new nullable or defaulted columns.
--
-- payment_exceptions: money that arrived but could not be applied automatically (short, wrong currency, unknown
-- reference, duplicate, or for an expired/cancelled order). One row per provider reference (the idempotency key),
-- shown in Admin > Payments > Exceptions until Finance matches, refunds or dismisses it.
CREATE TABLE IF NOT EXISTS payment_exceptions (
  id               TEXT PRIMARY KEY,
  kind             TEXT NOT NULL CHECK (kind IN ('short', 'currency', 'unknown_reference', 'duplicate', 'expired_order')),
  provider         TEXT NOT NULL CHECK (provider IN ('paystack', 'bank')),
  provider_ref     TEXT NOT NULL UNIQUE,
  charge_id        TEXT,
  order_id         TEXT REFERENCES orders(id),
  instalment_id    TEXT REFERENCES instalments(id),
  payment_id       TEXT REFERENCES payments(id),
  amount_kobo      INTEGER,
  currency         TEXT,
  expected_kobo    INTEGER,
  payer_email      TEXT,
  paid_at          TEXT,
  detail           TEXT,
  status           TEXT NOT NULL DEFAULT 'needs_review' CHECK (status IN ('needs_review', 'matched', 'refunded', 'dismissed')),
  resolution_note  TEXT,
  resolved_by      TEXT,
  resolved_at      TEXT,
  notified_at      TEXT,
  created_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS payment_exceptions_status ON payment_exceptions(status, created_at);
CREATE INDEX IF NOT EXISTS payment_exceptions_order ON payment_exceptions(order_id);

-- Abandoned orders: a pending order with no payment gets one reminder, then is cancelled as expired. The orders.status
-- CHECK cannot change additively, so an expired order is status 'cancelled' with expired_at set.
ALTER TABLE orders ADD COLUMN abandon_reminder_at TEXT;
ALTER TABLE orders ADD COLUMN expired_at TEXT;

-- Overdue instalments: the "+3 days" reminder, and a Finance-granted extension of the effective due date.
ALTER TABLE instalments ADD COLUMN overdue_reminder_at TEXT;
ALTER TABLE instalments ADD COLUMN extended_to TEXT;
ALTER TABLE instalments ADD COLUMN extension_reason TEXT;
ALTER TABLE instalments ADD COLUMN extended_by TEXT;
ALTER TABLE instalments ADD COLUMN extended_at TEXT;

-- Admin > Admissions > Children's enquiries: a status and an append-only notes list (JSON array).
ALTER TABLE children_enquiries ADD COLUMN status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'closed'));
ALTER TABLE children_enquiries ADD COLUMN notes_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE children_enquiries ADD COLUMN updated_at TEXT;
ALTER TABLE children_enquiries ADD COLUMN updated_by TEXT;
