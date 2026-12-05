// Phase 9: deploy configuration, secrets, free-plan limits.
import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { join } from "node:path";

import { ROOT, files, read } from "./helpers.ts";

const wrangler = () => JSON.parse(read("wrangler.jsonc").replace(/^\s*\/\/.*$/gm, "").replace(/,(\s*[}\]])/g, "$1"));

test("Cloudflare: one Worker serves /api/* first and leaves the static site to the assets server", () => {
  const w = wrangler();
  assert.equal(w.name, "skillmountainacademy");
  assert.equal(w.main, "src/worker.ts");
  assert.equal(w.assets.directory, "./out");
  assert.deepEqual(w.assets.run_worker_first, ["/api/*"]);
  assert.equal(w.assets.html_handling, "auto-trailing-slash");
  assert.equal(w.assets.not_found_handling, "404-page");
  assert.equal(w.d1_databases[0].binding, "DB");
  assert.equal(w.kv_namespaces[0].binding, "KV");
  assert.equal(w.triggers.crons.length, 1, "few cron triggers");
  assert.match(read("next.config.ts"), /output: "export"/, "still a static export");
});

test("every build-time website value read by lib/config.ts is defined for the Worker bundle", () => {
  const used = new Set([...read("lib/config.ts").matchAll(/process\.env\.(NEXT_PUBLIC_\w+)/g)].map((m) => m[1]));
  const defined = Object.keys(wrangler().define).map((k) => k.replace("process.env.", ""));
  for (const u of used) assert.ok(defined.includes(u), `${u} missing from wrangler.jsonc define`);
});

test("no secrets in the repository", () => {
  const all = [...files(".", [".ts", ".tsx", ".mts", ".json", ".jsonc", ".md", ".gs", ".example", ".yml", ".sql"])]
    .filter((f) => !/node_modules|\.next|^out|\.wrangler|package-lock|worker-configuration/.test(f));
  for (const f of all) {
    const s = read(f);
    assert.doesNotMatch(s, /sk_live_[A-Za-z0-9]{10,}|sk_test_[A-Za-z0-9]{20,}|re_[A-Za-z0-9]{20,}|0x4AAAAAAA[A-Za-z0-9_-]{15,}(?!x)/, `${f} looks like it contains a real key`);
  }
  for (const k of ["TURNSTILE_SECRET", "PAYSTACK_SECRET_KEY", "RESEND_API_KEY", "HOLD_SIGNING_KEY", "SHEET_WEBHOOK_URL"]) assert.ok(!Object.keys(wrangler().vars).includes(k), `${k} must be a secret, not a var`);
  assert.match(read(".gitignore"), /\.dev\.vars/);
});

test("free-plan limits: small bundle, capped cron work, few queries per request", async () => {
  const r = await build({ entryPoints: [join(ROOT, "src/worker.ts")], bundle: true, minify: true, write: false, format: "esm", platform: "neutral",
    define: { "process.env.NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY": '""', "process.env.NEXT_PUBLIC_SHEET_URL": '""', "process.env.NEXT_PUBLIC_WHATSAPP": '""', "process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY": '""' } });
  const kb = r.outputFiles[0].contents.length / 1024;
  // INTERNAL regression budget (project-defined), not a Cloudflare limit: it catches unexpected growth of the minified
  // esbuild build of src/worker.ts measured here. Cloudflare checks a different number, Wrangler's uncompressed
  // "Total Upload" (unminified, as wrangler.jsonc does not minify), against 64 MiB on every plan (docs/upgrade/LIMITS.md).
  // History: 200 -> 300 KiB (final brief), 320 KiB (Stages B to D.1.1), 360 KiB (Stage E), 512 KiB (Owner decision D-UI6),
  // 640 KiB (Owner decision, 5 Dec 2026: careers go-live and payments; measured 528,115 bytes = 515.7 KiB at the change).
  assert.ok(kb < 640, `Worker bundle ${kb.toFixed(1)} KiB (minified) exceeds the internal 640 KiB regression budget`);
  assert.ok(Number(read("src/server/cron.ts").match(/MAX_NOTICES_PER_RUN = (\d+)/)![1]) <= 20, "each cron run stays under 50 subrequests and 50 D1 queries");
  const src = files("src", [".ts"]).map(read).join("\n");
  assert.doesNotMatch(src, /bcrypt|scrypt|pbkdf2|argon/i, "no CPU-heavy hashing in routes");
  assert.ok(read("docs/upgrade/LIMITS.md").includes("10 ms"));
});
