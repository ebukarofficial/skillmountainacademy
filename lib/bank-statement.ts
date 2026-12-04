// Bank statement matching (Prompt 09), run in the browser on Admin > Payments > Reconciliation, so the statement file
// never leaves the Finance administrator's computer. The unpaid parts come from GET /api/app/admin/payments/open-parts.
export type OpenPart = { orderReference: string; seq: number; amountKobo: number; method: string; firstName: string; surname: string | null; due: string };
export type Credit = { date: string | null; naira: number; description: string;
  suggestions: { orderReference: string; part: number; naira: number; method: string; name: string; due: string; confidence: "high" | "medium" | "low"; why: string[] }[] };
// Parses a bank statement CSV (date, description, credit/amount columns, found by their headings) and suggests which
// unpaid part each credit could be paying: the order reference in the description is the strongest signal, then the
// exact amount together with the payer's name, then the exact amount alone. Nothing is stored or recorded: Finance
// confirms each suggestion with "Record bank transfer" (which is audited).
export function parseCsv(textIn: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cur = "", q = false;
  for (let i = 0; i < textIn.length; i++) {
    const ch = textIn[i];
    if (q) { if (ch === '"') { if (textIn[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === ",") { row.push(cur); cur = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && textIn[i + 1] === "\n") i++; row.push(cur); if (row.some((x) => x.trim())) rows.push(row); row = []; cur = ""; }
    else cur += ch;
  }
  row.push(cur); if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}
const amountOf = (s: string) => { const n = Number(s.replace(/[₦,\s]|NGN/gi, "")); return Number.isFinite(n) ? n : NaN; };
const dateOf = (s: string) => {
  const t = s.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/.exec(t); if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`; // DD/MM/YYYY (Nigerian banks)
  m = /^(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ -](\d{4})/.exec(t);
  if (m) { const mi = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(m[2].toLowerCase()); if (mi >= 0) return `${m[3]}-${String(mi + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`; }
  return null;
};
export function suggestMatches(rows: string[][], parts: OpenPart[]): Credit[] {
  const head = rows.findIndex((r) => r.some((x) => /date/i.test(x)) && r.some((x) => /credit|amount|deposit|lodg/i.test(x)));
  if (head < 0) throw new Error("The file needs a heading row with a date column and a credit (or amount) column.");
  const h = rows[head].map((x) => x.trim().toLowerCase());
  const col = (re: RegExp) => h.findIndex((x) => re.test(x));
  const cDate = col(/date/), cCredit = col(/credit|deposit|lodg/) >= 0 ? col(/credit|deposit|lodg/) : col(/amount/), cDesc = col(/desc|narr|detail|remark|particular|reference|memo/);
  const out: Credit[] = [];
  for (const r of rows.slice(head + 1).slice(0, 1000)) {
    const amount = amountOf(r[cCredit] ?? "");
    if (!(amount > 0)) continue; // debits and empty lines
    const date = dateOf(r[cDate] ?? "");
    const desc = (cDesc >= 0 ? r[cDesc] : r.filter((_, i) => i !== cDate && i !== cCredit).join(" ")).replace(/\s+/g, " ").trim().slice(0, 300);
    const up = desc.toUpperCase();
    const kobo = Math.round(amount * 100);
    const scored = parts.map((p) => {
      let score = 0; const why: string[] = [];
      if (up.includes(p.orderReference)) { score += 3; why.push("order reference in the description"); }
      if (p.amountKobo === kobo) { score += 2; why.push("exact amount"); }
      const names = [p.firstName, p.surname].filter((n): n is string => !!n && n.length >= 3).map((n) => n.toUpperCase());
      if (names.some((n) => up.includes(n))) { score += 1; why.push("payer's name in the description"); }
      return { p, score, why };
    }).filter((s) => s.score >= 2).sort((a, b) => b.score - a.score).slice(0, 3);
    out.push({ date, naira: amount, description: desc, suggestions: scored.map((s) => ({ orderReference: s.p.orderReference, part: s.p.seq, naira: s.p.amountKobo / 100, method: s.p.method,
      name: `${s.p.firstName} ${s.p.surname ?? ""}`.trim(), due: s.p.due, confidence: (s.score >= 4 ? "high" : s.score === 3 ? "medium" : "low") as Credit["suggestions"][number]["confidence"], why: s.why })) });
  }
  return out;
}
