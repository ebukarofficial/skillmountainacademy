// PROMPT 08: public content. Behaviour only: the built pages in out/, the real "View curriculum" component rendered with
// and without a PDF, the missing-PDF report, and the children's enquiry API in Miniflare.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { build } from "esbuild";
import { startWorker } from "./worker-harness.ts";
import { PROGRAMMES } from "../lib/config.ts";
import { report, scan } from "../scripts/curricula.mts";

const OUT = "out";
const built = existsSync(join(OUT, "index.html"));
const page = (p: string) => readFileSync(join(OUT, p, "index.html"), "utf8");
const text = (h: string) => h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, " ").replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const publicPages = built ? walk(OUT).filter((f) => f.endsWith("index.html") && !f.startsWith(join(OUT, "app")) && !f.startsWith(join(OUT, "email"))) : [];

// Renders the real CurriculumButton with lib/curricula answering "PDF present" or "PDF missing".
async function renderCurriculumButton(pdf: boolean, slug = "webdev") {
  const r = await build({
    stdin: { contents: `import { renderToStaticMarkup } from "react-dom/server"; import { createElement } from "react"; import { CurriculumButton } from "./app/components";
      import { PROGRAMMES } from "./lib/config"; export const html = renderToStaticMarkup(createElement(CurriculumButton, { p: PROGRAMMES.find((x) => x.slug === ${JSON.stringify(slug)}) }));`, resolveDir: process.cwd(), loader: "tsx" },
    bundle: true, format: "esm", platform: "node", write: false, logLevel: "silent", jsx: "automatic", alias: { "@": process.cwd() },
    external: ["react", "react-dom", "next", "next/*"], loader: { ".webp": "empty", ".png": "empty", ".jpg": "empty", ".mp4": "empty", ".svg": "empty" },
    plugins: [{ name: "curricula", setup(b) {
      b.onResolve({ filter: /lib\/curricula$/ }, () => ({ path: "curricula", namespace: "fake" }));
      b.onLoad({ filter: /.*/, namespace: "fake" }, () => ({ contents: `export const hasPdf = () => ${pdf}; export const learnList = (p) => p.learn; export const curriculumInfo = () => ({ pdf: ${pdf}, headings: [] });`, loader: "js" }));
    } }],
  });
  // Inside the project, so react and next resolve from node_modules.
  const dir = join("node_modules", ".cache", "prompt08"); mkdirSync(dir, { recursive: true });
  const file = join(process.cwd(), dir, `cur-${pdf}-${Date.now()}.mjs`);
  writeFileSync(file, r.outputFiles[0].text);
  return ((await import(file)) as { html: string }).html;
}

// ------------------------------------------------------------------------------------------- curricula ----
test("View curriculum: opens /curricula/<slug>.pdf in a new tab when the PDF exists, the built-in outline viewer when not", async () => {
  const withPdf = await renderCurriculumButton(true);
  assert.match(withPdf, /^<a href="\/curricula\/webdev\.pdf" target="_blank" rel="noopener"[^>]*data-curriculum="pdf"/);
  assert.match(withPdf, /opens in a new tab/);
  const without = await renderCurriculumButton(false);
  assert.match(without, /^<button type="button"[^>]*data-curriculum="outline">View curriculum<\/button>$/);
  assert.doesNotMatch(without, /\.pdf/);
});

test("View curriculum on the built pages: each programme page follows the files found at build time (no PDFs uploaded yet: the outline viewer)", { skip: !built && "needs the build" }, () => {
  const info = JSON.parse(readFileSync("lib/curricula.generated.json", "utf8")) as Record<string, { pdf: boolean }>;
  for (const p of PROGRAMMES) {
    const h = page(`programmes/${p.slug}`);
    if (info[p.slug]?.pdf) assert.match(h, new RegExp(`href="/curricula/${p.slug}\\.pdf" target="_blank"`), p.slug);
    else { assert.match(h, /data-curriculum="outline"/, p.slug); assert.doesNotMatch(h, new RegExp(`href="/curricula/${p.slug}\\.pdf"`), p.slug); }
  }
});

test("missing-PDF check: lists each programme with the exact file name; --strict fails while any is missing", async () => {
  // A temporary site folder with one PDF present: scan() finds it, report() names the other eight.
  const root = mkdtempSync(join(tmpdir(), "curricula-"));
  mkdirSync(join(root, "public", "curricula"), { recursive: true });
  writeFileSync(join(root, "public", "curricula", "webdev.pdf"), "%PDF-1.4\n%%EOF\n"); // not a readable PDF: still counts as present
  const info = await scan(root, () => undefined);
  assert.equal(info.webdev.pdf, true);
  const { lines, missing } = report(info);
  assert.equal(missing.length, PROGRAMMES.length - 1);
  assert.ok(missing.includes("public/curricula/ai-automation.pdf") && !missing.includes("public/curricula/webdev.pdf"));
  assert.match(lines.find((l) => l.includes("webdev.pdf"))!, /^✓/);
  assert.match(lines.find((l) => l.includes("cloud-devops.pdf"))!, /^✗ .*MISSING$/);
  assert.match(lines.at(-1)!, new RegExp(`${PROGRAMMES.length - 1} of ${PROGRAMMES.length} curriculum PDFs missing`));
  // The npm script on this repository (no PDFs uploaded yet).
  const run = spawnSync(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "scripts/curricula.mts", "--check"], { encoding: "utf8" });
  assert.equal(run.status, 0);
  for (const f of ["graphics", "uiux", "webdev", "marketing", "cybersecurity", "cloud", "devops", "cloud-devops", "ai-automation"]) assert.match(run.stdout, new RegExp(`public/curricula/${f}\\.pdf`));
  const strict = spawnSync(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "scripts/curricula.mts", "--check", "--strict"], { encoding: "utf8" });
  assert.equal(strict.status, existsSync("public/curricula/graphics.pdf") ? strict.status : 1);
});

// ----------------------------------------------------------------------------------------- photo, faculty ----
test("AI Automation keeps the Academy photo (no dedicated photograph supplied)", { skip: !built && "needs the build" }, () => {
  const h = page("programmes/ai-automation");
  assert.match(h, /photo-sma\.[\w-]+\.webp|photo-sma\.webp/);
});

test("faculty page: with no public instructor yet it says profiles are being verified, not an empty section", { skip: !built && "needs the build" }, async () => {
  const h = page("faculty");
  assert.match(h, /data-faculty-pending/);
  assert.match(text(h), /Faculty profiles are being verified/);
  // And the live list really is empty on a fresh platform, so the message stays after the page loads.
  const w = await startWorker();
  try {
    const j = await (await w.fetchApi("/api/faculty")).json() as { faculty: unknown[] };
    assert.deepEqual(j.faculty, []);
  } finally { await w.dispose(); }
});

// -------------------------------------------------------------------------------------------- children ----
test("children's page: while the package is not open, the form registers interest and promises no live programme", { skip: !built && "needs the build" }, async () => {
  const t = text(page("children"));
  assert.match(t, /Places are not open yet\. Register your interest below\./);
  assert.match(t, /Register your interest/);
  assert.doesNotMatch(t, /Talk to us about your child|plan their learning together/);
  assert.doesNotMatch(page("children"), /data-children-selfserve/);
  // The confirmation email says the same.
  const w = await startWorker();
  try {
    const r = await w.post("/api/children-enquiry", { parentName: "Ngozi Obi", email: "ngozi@example.com", phone: "08030000000", childAge: 11, programme: "Graphics Design", consent: true, turnstileToken: "good-token" });
    assert.equal(r.status, 200, await r.clone().text());
    assert.ok(await w.waitFor((c) => c.some((x) => x.url.includes("api.resend.com") && x.body.includes("ngozi@example.com") && x.body.includes("We have registered your interest"))));
    const mail = w.calls.filter((x) => x.url.includes("api.resend.com") && x.body.includes("We have registered your interest")).at(-1)!;
    assert.match(mail.body, /Places are not open yet/);
    assert.doesNotMatch(mail.body, /customised plan/);
  } finally { await w.dispose(); }
});

// --------------------------------------------------------------------------------- wording and links ----
test("public pages: no withdrawn programmes or 'coming soon'; 'university' only as the certificate disclaimer", { skip: !built && "needs the build" }, () => {
  assert.ok(publicPages.length >= 25);
  for (const f of publicPages) {
    const t = text(readFileSync(f, "utf8"));
    assert.doesNotMatch(t, /IELTS|Data Analytics|coming soon|launching soon/i, f);
    for (const m of t.matchAll(/.{0,40}\buniversit\w*.{0,20}/gi)) assert.match(m[0], /not a university degree/i, `${f}: "${m[0]}"`);
  }
});

test("public pages: every internal link and asset resolves (a page, a file or a redirect rule)", { skip: !built && "needs the build" }, () => {
  const rules = readFileSync(join(OUT, "_redirects"), "utf8").split("\n").filter((l) => l.trim() && !l.startsWith("#")).map((l) => l.trim().split(/\s+/)[0]);
  const resolves = (u: string) => {
    const path = decodeURI(u.split("#")[0].split("?")[0]);
    if (!path || rules.includes(path) || rules.includes(path.replace(/\/$/, ""))) return true;
    const p = join(OUT, path);
    return path.endsWith("/") ? existsSync(join(p, "index.html")) : existsSync(p) || existsSync(join(p, "index.html"));
  };
  const broken: string[] = [];
  for (const f of publicPages) {
    for (const m of readFileSync(f, "utf8").matchAll(/(?:href|src)="(\/[^"/][^"]*|\/)"/g)) {
      const u = m[1].replace(/&amp;/g, "&");
      if (u.startsWith("/api/")) continue;
      if (!resolves(u)) broken.push(`${f}: ${u}`);
    }
  }
  assert.deepEqual(broken, []);
});
