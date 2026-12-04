// PROMPT 07: design consistency. Checks the BUILT site (out/: every static page and the JavaScript that renders the
// dashboards), so it sees exactly what visitors and staff get:
//   - every faded text colour meets WCAG AA (4.5:1) against every background it can sit on, computed from the real
//     colour tokens in app/globals.css (which this prompt does not change);
//   - one corner radius per element type: buttons and badges are pills, cards and inputs 8 px, nested panels 6 px;
//   - no text smaller than 12 px;
//   - the floating "Ask Admissions" button is not on checkout and the footer leaves room for it on phones.
// The colour-token snapshot itself is checked by tests/site.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const OUT = "out";
const built = existsSync(join(OUT, "index.html"));
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const files = built ? walk(OUT).filter((f) => f.endsWith(".html") || (f.includes("_next") && f.endsWith(".js"))) : [];
const corpus = files.map((f) => readFileSync(f, "utf8")).join("\n");
// Class tokens with their variant prefixes (hover:, sm:, disabled: …).
const tokens = (re: RegExp) => new Set([...corpus.matchAll(re)].map((m) => m[0]));

// ---- colour maths (WCAG 2.x relative luminance) ----
const css = readFileSync("app/globals.css", "utf8");
const token = (name: string) => css.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, "i"))![1];
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lin = (c: number) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const lum = (c: number[]) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
const mix = (fg: number[], bg: number[], a: number) => fg.map((v, i) => v * a + bg[i] * (1 - a));
const ratio = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const WHITE = [255, 255, 255];
const C = { ink: rgb(token("ink")), cream: rgb(token("cream")), paper: rgb(token("paper")), navy: rgb(token("navy")), indigo: rgb(token("indigo")), plum: rgb(token("plum")), orange: rgb(token("orange")) };
// Light surfaces used behind text: the page, cards, and the light tints panels use (up to 15% of a brand colour).
const LIGHT = [C.cream, C.paper, WHITE, mix(C.orange, C.cream, 0.15), mix(C.indigo, WHITE, 0.06), mix(C.ink, C.cream, 0.05)];
const DARK = [C.ink, C.navy, C.indigo, C.plum];

test("contrast: every faded ink and white text colour in the built site meets WCAG AA on every surface it can sit on", { skip: !built && "needs the build" }, () => {
  const found = tokens(/(?<![\w/-])(?:[a-z-]+:)*text-(?:ink|white)\/\d+(?![\w\]])/g);
  assert.ok(found.size > 5, "found the text colours in the build");
  const failures: string[] = [];
  for (const t of found) {
    if (/(^|:)disabled:/.test(t)) continue; // inactive controls are exempt (WCAG 1.4.3)
    const [, colour, a] = t.match(/text-(ink|white)\/(\d+)$/)!;
    const alpha = Number(a) / 100;
    const worst = colour === "ink" ? Math.min(...LIGHT.map((bg) => ratio(mix(C.ink, bg, alpha), bg))) : Math.min(...DARK.map((bg) => ratio(mix(WHITE, bg, alpha), bg)));
    if (worst < 4.5) failures.push(`${t} (${worst.toFixed(2)}:1)`);
  }
  assert.deepEqual(failures, [], "text below 4.5:1");
});

test("radii: one radius per element type across the site and the dashboards", { skip: !built && "needs the build" }, () => {
  const R = "rounded";
  const used = [...tokens(new RegExp(`(?<![\\w/-])(?:[a-z-]+:)*${R}(?:-[a-z0-9]+)*(?:-\\[[^\\]]+\\])?(?![\\w\\]-])`, "g"))];
  // pills: buttons, badges, chips, avatars, dots, progress bars; 8 px: cards, dialogs, inputs; 6 px: panels inside cards.
  // The two directional ones are the top of a phone bottom-sheet dialog (rounded-t-lg, square bottom edge) and the
  // active-tab marker in the dashboard sidebar.
  const allowed = new Set([`${R}-full`, `${R}-lg`, `${R}-md`, `${R}-t-lg`, `sm:${R}-lg`, `${R}-r-full`, `focus:${R}-full`]);
  assert.deepEqual(used.filter((t) => !allowed.has(t)).sort(), [], "radius classes outside the system");
  // Element types in the static pages: buttons are pills (list-row buttons that act as panels are 6 px), inputs 8 px.
  const html = files.filter((f) => f.endsWith(".html")).map((f) => readFileSync(f, "utf8")).join("\n");
  const radiusOf = (tag: string) => [...html.matchAll(new RegExp(`<${tag}\\b[^>]*class="([^"]*)"`, "g"))].map((m) => m[1].match(new RegExp(`(?:^|\\s)(${R}-[a-z]+)(?=\\s|$)`))?.[1]).filter(Boolean);
  for (const tag of ["input", "select", "textarea"]) for (const r of radiusOf(tag)) assert.equal(r, `${R}-lg`, `${tag}: ${r}`);
  const buttons = radiusOf("button");
  assert.ok(buttons.length > 10);
  for (const r of buttons) assert.ok(r === `${R}-full` || r === `${R}-md`, `button: ${r}`);
});

test("text size: nothing in the site or dashboards is set below 12 px", { skip: !built && "needs the build" }, () => {
  const small = [...tokens(/(?<![\w/-])(?:[a-z-]+:)*text-\[(\d+(?:\.\d+)?)(px|rem)\]/g)].filter((t) => {
    const [, n, unit] = t.match(/text-\[(\d+(?:\.\d+)?)(px|rem)\]$/)!;
    return (unit === "px" ? Number(n) : Number(n) * 16) < 12;
  });
  assert.deepEqual(small, []);
});

test("floating Ask Admissions button: not on checkout; on other pages the footer leaves room for it on phones", { skip: !built && "needs the build" }, () => {
  const read = (p: string) => readFileSync(join(OUT, p), "utf8");
  assert.doesNotMatch(read("checkout/index.html"), /aria-label="Ask Admissions"/);
  for (const p of ["index.html", "programmes/webdev/index.html", "admissions/index.html"]) {
    const h = read(p);
    assert.match(h, /aria-label="Ask Admissions"/, p);
    assert.match(h, /data-assistant-launcher="shown"/, p);
    // The footer's last row (copyright and legal links) has 6 rem of bottom padding on phones, back to 1.5 rem from 640 px.
    assert.match(h, /<div class="[^"]*\bpb-24\b[^"]*\bsm:pb-6\b[^"]*"><p>© Skill Mountain Academy/, p);
  }
});
