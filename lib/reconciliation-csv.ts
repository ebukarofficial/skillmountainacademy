// The reconciliation CSV (Prompt 09), built in the browser from GET /api/app/admin/payments/reconciliation/export.
// Every cell is quoted, and a value that a spreadsheet would run as a formula (= + - @, tab, carriage return) is
// prefixed with an apostrophe.
export type ReconExport = {
  from: string; to: string;
  totals: { expectedNaira: number; expectedPaidNaira: number; expectedOutstandingNaira: number; receivedNaira: number; receivedPaystackNaira: number; receivedManualNaira: number; refundedNaira?: number; netReceivedNaira?: number };
  expected: { orderReference: string; part: number; programme: string; method: string; due: string; naira: number; status: string; paidAt: string | null; paidNaira: number | null; name: string; email: string }[];
  received: { provider: string; orderReference: string; part: number | null; programme: string; paidAt: string; naira: number; name: string; email: string }[];
  refunds?: { reference: string; orderReference: string; programme: string; method: string; refundedAt: string; naira: number; clause: string; bankReference: string | null; name: string; email: string }[];
};
export const csvCell = (v: unknown) => {
  const s = String(v ?? "");
  return /^[=+\-@\t\r]/.test(s) ? `"'${s.replace(/"/g, '""')}"` : `"${s.replace(/"/g, '""')}"`;
};
export function reconciliationCsv(r: ReconExport): string {
  const row = (xs: unknown[]) => xs.map(csvCell).join(",");
  return [
    `Reconciliation ${r.from} to ${r.to}`,
    "Section,Order reference,Part,Programme,Method or provider,Due or paid date,Amount (NGN),Status,Paid on,Paid (NGN),Name,Email",
    ...r.expected.map((e) => row(["Expected", e.orderReference, e.part, e.programme, e.method, e.due, e.naira, e.status, e.paidAt ?? "", e.paidNaira ?? "", e.name, e.email])),
    ...r.received.map((x) => row(["Received", x.orderReference, x.part ?? "", x.programme, x.provider, x.paidAt.slice(0, 10), x.naira, "received", "", "", x.name, x.email])),
    // Prompt 10: refunds paid back in the range (negative amounts, so a column total gives the net figure).
    ...(r.refunds ?? []).map((x) => row(["Refunded", x.orderReference, x.reference, x.programme, x.method, x.refundedAt.slice(0, 10), -x.naira, `refund (section ${x.clause})`, x.bankReference ?? "", "", x.name, x.email])),
    "",
    row(["Totals", "Expected", r.totals.expectedNaira, "Of which paid", r.totals.expectedPaidNaira, "Outstanding", r.totals.expectedOutstandingNaira, "Received", r.totals.receivedNaira,
      "Paystack", r.totals.receivedPaystackNaira, "Manual", r.totals.receivedManualNaira, "Refunded", r.totals.refundedNaira ?? 0, "Net received", r.totals.netReceivedNaira ?? r.totals.receivedNaira]),
  ].join("\r\n");
}
