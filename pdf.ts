// A small PDF writer for documents the Worker generates (Prompt 13: transcripts). No dependency, a few KB of code, so the
// Worker stays well inside the Free plan's size limit. Text in the standard Helvetica fonts (no embedded fonts), lines
// and filled rectangles, A4 pages, automatic page breaks. Characters outside Windows-1252 are replaced.
const A4 = { w: 595.28, h: 841.89 };

// Helvetica widths (per 1000 em) for ASCII 32..126; used to wrap and right-align text.
const W = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const WB = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];
export function textWidth(s: string, size: number, bold = false) {
  const t = bold ? WB : W;
  let n = 0;
  for (const ch of s) { const c = ch.charCodeAt(0); n += c >= 32 && c <= 126 ? t[c - 32] : 556; }
  return (n * size) / 1000;
}
// Windows-1252 characters a transcript may use; anything else becomes "?". Typographic quotes and dashes are kept.
const CP1252: Record<string, number> = { "€": 0x80, "‚": 0x82, "„": 0x84, "…": 0x85, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "™": 0x99 };
function encode(s: string) {
  let out = "";
  for (const ch of s.normalize("NFC")) {
    const c = ch.codePointAt(0)!;
    const b = CP1252[ch] ?? ((c >= 32 && c <= 126) || (c >= 160 && c <= 255) ? c : 63);
    out += b === 40 || b === 41 || b === 92 ? `\\${String.fromCharCode(b)}` : b < 128 ? String.fromCharCode(b) : `\\${b.toString(8).padStart(3, "0")}`;
  }
  return out;
}
export function wrap(s: string, size: number, maxWidth: number, bold = false): string[] {
  const out: string[] = [];
  for (const para of s.split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (textWidth(next, size, bold) <= maxWidth || !line) line = next; else { out.push(line); line = word; }
    }
    out.push(line);
  }
  return out;
}

export class Pdf {
  private pages: string[][] = [];
  private cur: string[] = [];
  y = 0;
  readonly margin = 50;
  readonly width = A4.w - 100;
  private footer?: (page: number, total: number) => string;
  constructor(footer?: (page: number, total: number) => string) { this.footer = footer; this.newPage(); }
  newPage() { this.cur = []; this.pages.push(this.cur); this.y = A4.h - this.margin; }
  // Starts a new page when fewer than `need` points remain.
  ensure(need: number) { if (this.y - need < this.margin + 20) this.newPage(); }
  text(s: string, x: number, y: number, size = 10, bold = false, rgb: [number, number, number] = [0, 0, 0]) {
    this.cur.push(`BT ${rgb.map((v) => v.toFixed(3)).join(" ")} rg /${bold ? "F2" : "F1"} ${size} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td (${encode(s)}) Tj ET`);
  }
  right(s: string, xRight: number, y: number, size = 10, bold = false) { this.text(s, xRight - textWidth(s, size, bold), y, size, bold); }
  line(x1: number, y1: number, x2: number, y2: number, width = 0.5, grey = 0.6) { this.cur.push(`${grey} G ${width} w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`); }
  rect(x: number, y: number, w: number, h: number, grey = 0.94) { this.cur.push(`${grey} g ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f 0 g`); }
  // A paragraph at the current position; moves down.
  para(s: string, size = 10, bold = false, gap = 4, x = this.margin, width = this.width) {
    for (const l of wrap(s, size, width, bold)) { this.ensure(size + 2); this.y -= size + 2; this.text(l, x, this.y, size, bold); }
    this.y -= gap;
  }
  heading(s: string, size = 13) { this.ensure(size + 30); this.y -= 8; this.para(s, size, true, 4); this.line(this.margin, this.y + 1, this.margin + this.width, this.y + 1, 0.8, 0.3); this.y -= 6; }
  // A table: column widths in points, right-aligned columns by index; the header repeats on each new page.
  table(cols: { title: string; width: number; right?: boolean }[], rows: string[][], size = 9) {
    const head = () => {
      this.ensure(size + 10);
      this.rect(this.margin, this.y - size - 5, this.width, size + 7);
      let x = this.margin + 3;
      this.y -= size + 2;
      for (const c of cols) { if (c.right) this.right(c.title, x + c.width - 6, this.y, size, true); else this.text(c.title, x, this.y, size, true); x += c.width; }
      this.y -= 5;
    };
    head();
    for (const r of rows) {
      const cells = r.map((v, i) => wrap(v, size, cols[i].width - 8));
      const h = Math.max(...cells.map((c) => c.length)) * (size + 2) + 4;
      if (this.y - h < this.margin + 20) { this.newPage(); head(); }
      let x = this.margin + 3;
      cells.forEach((lines, i) => {
        lines.forEach((l, k) => { const yy = this.y - (k + 1) * (size + 2); if (cols[i].right) this.right(l, x + cols[i].width - 6, yy, size); else this.text(l, x, yy, size); });
        x += cols[i].width;
      });
      this.y -= h;
      this.line(this.margin, this.y + 1, this.margin + this.width, this.y + 1, 0.3, 0.8);
    }
    this.y -= 6;
  }
  bytes(): Uint8Array {
    const total = this.pages.length;
    if (this.footer) this.pages.forEach((p, i) => { const s = this.footer!(i + 1, total); p.push(`BT 0.400 0.400 0.400 rg /F1 8 Tf ${this.margin} 28 Td (${encode(s)}) Tj ET`); });
    const objs: string[] = [];
    const add = (s: string) => { objs.push(s); return objs.length; };
    const catalog = add(""), pagesId = add("");
    const f1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    const f2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    const kids: number[] = [];
    for (const p of this.pages) {
      const content = p.join("\n");
      const c = add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
      kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${A4.w} ${A4.h}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${c} 0 R >>`));
    }
    objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
    objs[pagesId - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;
    let out = "%PDF-1.4\n%âãÏÓ\n";
    const offsets: number[] = [];
    objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
    out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    // Every character is a single byte (Latin-1), so string length is the byte offset used above.
    const bytes = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
    return bytes;
  }
}
