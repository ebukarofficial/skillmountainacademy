// Skill Mountain Academy Worker. Only /api/* reaches this code (wrangler.jsonc "run_worker_first"); every other
// address is the static website, served by Cloudflare directly from the "out" folder.
import { schemaStatus } from "./server/schema-version";
import { FLAGS } from "../lib/config.ts";
import { paystackMode, readiness, type AppEnv } from "./server/env";
import { ApiError, fail, json, withApiSecurity } from "./server/http";
import { handleSiteContent } from "./server/routes/site-content";
import { Repo } from "./server/repo";
import { recordCronFailure, runSchedule } from "./server/cron";
import { handleRegister } from "./server/routes/register";
import { handleChildrenEnquiry } from "./server/routes/children";
import { handleGeo, handleQuote } from "./server/routes/geo";
import { handleHold } from "./server/routes/hold";
import { handleOrderStatus, handlePayLink, handleWebhook } from "./server/routes/payments";
import { handleLms } from "./server/lms";
import { onEmailFailure } from "./server/email";
import { logError } from "./server/lms/data/users";
import { handleCspReport } from "./server/routes/csp";
import { publishedCatalogue } from "./server/catalogue";

// Every email that fails is written to the error log (Admin > Platform > Recent errors) with Resend's reason.
const recordEmailFailures = (env: AppEnv) => { if (env.DB) onEmailFailure((subject, reason) => logError(env.DB!, "email", `"${subject}" was not sent. ${reason}`)); };

type Handler = (req: Request, env: AppEnv, ctx: ExecutionContext) => Promise<Response>;

async function status(_req: Request, env: AppEnv): Promise<Response> {
  const ready = readiness(env);
  if (env.DB) ready.database = await new Repo(env.DB).tablesReady();
  // Stage 3B: the schema this Worker expects and the database's latest applied migration, so the deployment gate can check
  // compatibility over HTTPS without any database credentials. Migration file names are not sensitive.
  const applied = env.DB ? await env.DB.prepare("SELECT name FROM d1_migrations ORDER BY id DESC LIMIT 1").first<{ name: string }>().then((r) => r?.name ?? null).catch(() => null) : null;
  // Prompt 02: a production set-up summary the owner can read without a login. Booleans, a mode word and a migration
  // file name only; no secret, id or key material is ever included.
  const setup = { migration: applied, r2Bound: !!env.BUCKET, paystackMode: paystackMode(env), emailConfigured: !!env.RESEND_API_KEY,
    holdSigningKey: !!env.HOLD_SIGNING_KEY, ipHashSalt: !!(env.IP_HASH_SALT && env.IP_HASH_SALT.length >= 16) };
  return json({ ok: true, ready, flags: FLAGS, schema: schemaStatus(applied), setup }, 200, { "cache-control": "no-store" });
}

// GET /api/catalogue: the PUBLISHED programme catalogue (Stage B), read by the build-time export and available to the
// website. Drafts, paused and retired programmes are never included (retired programmes contribute only their name).
// "source" says whether it came from the database or from the bundled fallback list (database older than 0011).
async function catalogue(_req: Request, env: AppEnv): Promise<Response> {
  const c = await publishedCatalogue(env.DB);
  return json({ ok: true, ...c }, 200, { "cache-control": "public, max-age=60" });
}

const ROUTES: Record<string, Partial<Record<"GET" | "POST", Handler>>> = {
  "/api/status": { GET: status },
  "/api/geo": { GET: handleGeo },
  "/api/catalogue": { GET: catalogue },
  "/api/site-content": { GET: handleSiteContent },
  "/api/quote": { GET: handleQuote },
  "/api/hold": { GET: handleHold },
  "/api/register": { POST: handleRegister },
  "/api/children-enquiry": { POST: handleChildrenEnquiry },
  "/api/order": { GET: handleOrderStatus },
  "/api/pay": { GET: handlePayLink },
  "/api/paystack/webhook": { POST: handleWebhook },
  "/api/csp-report": { POST: handleCspReport },
};

async function api(req: Request, env: AppEnv, ctx: ExecutionContext, url: URL): Promise<Response> {
  recordEmailFailures(env); // safety net: the website
  const path = url.pathname.replace(/\/+$/, "");
  const route = ROUTES[path];
  const handler = route?.[req.method as "GET" | "POST"];
  try {
    if (!route || !handler) {
      // Learning platform routes (/api/auth/*, /api/me, /api/app/*).
      const lms = await handleLms(req, env, ctx);
      if (lms) return lms;
      return fail(route ? new ApiError(405, "method_not_allowed", "Method not allowed.") : new ApiError(404, "not_found", "Unknown address."));
    }
    return await handler(req, env, ctx);
  } catch (e) {
    if (e instanceof ApiError) return fail(e);
    console.error("unhandled", path, e);
    return fail(new ApiError(500, "server_error", "Something went wrong on our side. Please try again, or contact us on WhatsApp."));
  }
}

export default {
  async fetch(req: Request, env: AppEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    // Every API answer carries a strict CSP and nosniff (Prompt 05, audit F2).
    return withApiSecurity(await api(req, env, ctx, url));
  },

  async scheduled(controller: ScheduledController, env: AppEnv, ctx: ExecutionContext): Promise<void> {
    recordEmailFailures(env);
    ctx.waitUntil(runSchedule(env, new Date(controller.scheduledTime), controller.cron).then((r) => console.log("schedule", JSON.stringify(r)))
      .catch((e) => recordCronFailure(env, "job", e)));
  },
} satisfies ExportedHandler<AppEnv>;
