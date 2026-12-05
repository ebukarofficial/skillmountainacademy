-- Prompt 10 (refunds). Additive only: one new table and new nullable or defaulted columns. No existing value changes.
--
-- refunds: one row per refund request for an order. Requested by Finance, approved by a second Finance or Super
-- Administrator (when there is one), then paid back through the Paystack refund API (one "leg" per Paystack payment,
-- in legs_json) or by bank transfer recorded by hand with its reference.
--   status: requested -> approved -> processing (Paystack accepted it) -> processed (money returned)
--           requested/approved -> rejected;  processing -> failed (Paystack could not return it; can be retried)
-- At most one open refund (requested, approved, processing or failed) per order, so two people cannot refund the same money
-- twice; a failed refund is retried or rejected before a new one can be requested.
CREATE TABLE IF NOT EXISTS refunds (
  id               TEXT PRIMARY KEY,
  reference        TEXT NOT NULL UNIQUE,      -- RF-<order reference>-<n>, shown to the learner
  order_id         TEXT NOT NULL REFERENCES orders(id),
  payment_id       TEXT REFERENCES payments(id),  -- the (latest) payment the refund goes back to
  amount_kobo      INTEGER NOT NULL CHECK (amount_kobo > 0),
  suggested_kobo   INTEGER,                   -- what the Refund Policy calculation suggested at the time of the request
  currency         TEXT NOT NULL DEFAULT 'NGN',
  clause           TEXT NOT NULL CHECK (clause IN ('2', '3', '4', '7')),  -- Refund Policy section applied (lib/legal.ts)
  calculation_json TEXT,                      -- the figures behind the suggestion (dates, sessions, fees)
  reason           TEXT NOT NULL,
  asked_on         TEXT NOT NULL,             -- YYYY-MM-DD the learner asked (the policy's time limits count from it)
  ends_place       INTEGER NOT NULL DEFAULT 1 CHECK (ends_place IN (0, 1)),  -- 1 = the learner's place ends when refunded
  method           TEXT NOT NULL CHECK (method IN ('paystack', 'bank')),
  status           TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'approved', 'processing', 'processed', 'rejected', 'failed')),
  legs_json        TEXT NOT NULL DEFAULT '[]',  -- Paystack: [{paymentId, providerRef, amountKobo, refundId, status}]
  bank_reference   TEXT,
  requested_by     TEXT NOT NULL REFERENCES users(id),
  requested_at     TEXT NOT NULL,
  approved_by      TEXT REFERENCES users(id),
  approved_at      TEXT,
  self_approved    INTEGER NOT NULL DEFAULT 0 CHECK (self_approved IN (0, 1)),  -- 1 = no second approver existed
  decision_note    TEXT,
  rejected_by      TEXT REFERENCES users(id),
  rejected_at      TEXT,
  processed_by     TEXT REFERENCES users(id),
  processing_at    TEXT,
  processed_at     TEXT,
  failed_at        TEXT,
  failure_reason   TEXT,
  updated_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS refunds_order ON refunds(order_id);
CREATE INDEX IF NOT EXISTS refunds_status ON refunds(status, requested_at);
CREATE INDEX IF NOT EXISTS refunds_processed ON refunds(processed_at);
CREATE UNIQUE INDEX IF NOT EXISTS refunds_one_open ON refunds(order_id) WHERE status IN ('requested', 'approved', 'processing', 'failed');

-- The Paystack fee for each charge (from the charge data), so "less payment-processing charges" uses the real figure.
ALTER TABLE payments ADD COLUMN fee_kobo INTEGER;

-- What has been refunded on an order. orders.status cannot gain a new value additively: a refund that ends the
-- learner's place sets the order to 'cancelled' with refunded_at, and the parts not yet paid get cancelled_at.
ALTER TABLE orders ADD COLUMN refunded_kobo INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN refunded_at TEXT;
ALTER TABLE instalments ADD COLUMN cancelled_at TEXT;
ALTER TABLE instalments ADD COLUMN refunded_at TEXT;
