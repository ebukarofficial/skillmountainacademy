// What the Worker receives from Cloudflare. Every binding and secret is optional on purpose: until the owner has
// created the database and set the secrets, the API answers with a clear "not set up yet" message instead of crashing.
export interface AppEnv {
  ASSETS: Fetcher;
  DB?: D1Database;
  KV?: KVNamespace;
  // Public settings (wrangler.jsonc "vars")
  SITE_URL?: string;
  EMAIL_FROM?: string;
  ADMIN_EMAIL?: string;
  RECRUITMENT_EMAIL?: string; // the recruitment inbox (default admission@skillmountainacademy.com): told of each application and assessment
  CLASS_BOOKING_URL?: string;
  ADMIN_EMAILS?: string;   // comma-separated; these addresses become admins on their first sign-in
  AI_MODEL?: string;       // Workers AI model for the learning assistant
  // Learning platform bindings
  BUCKET?: R2Bucket;       // uploads (assignments, resources, photos)
  AI?: Ai;                 // Workers AI
  // Secrets (npx wrangler secret put NAME)
  TURNSTILE_SECRET?: string;
  PAYSTACK_SECRET_KEY?: string;
  RESEND_API_KEY?: string;
  HOLD_SIGNING_KEY?: string;
  IP_HASH_SALT?: string;          // Stage 2: secret used ONLY to pseudonymise client IP addresses (HMAC-SHA256)
  MFA_ENCRYPTION_KEY?: string;    // Stage 2: base64 of 32 random bytes; encrypts administrator authenticator secrets
  OWNER_RECOVERY_TOKEN?: string;  // Stage 2B: one-time break-glass secret for the owner's two-step sign-in; set only when needed, then delete
  // Plain vars (wrangler.jsonc "vars")
  OWNER_EMAIL?: string;           // Stage 2B/2C: the platform owner; bound to one account at the owner's one-time set-up
  IP_HASH_STRICT?: string;        // Stage 2B: "true" = refuse to run without IP_HASH_SALT (recommended once the secret is set)
  // Stage 2 session and MFA switches (plain vars). Unset = today's behaviour for staff; see docs/SMA_STAGE_2C_FINAL_SECURITY_GATE.md.
  MFA_ENFORCE_ADMINS?: string;    // Prompt 03: administrators must use two-step sign-in whenever MFA_ENCRYPTION_KEY is set; "false" opts out
  ADMIN_IDLE_MINUTES?: string;    // e.g. "15"
  ADMIN_SESSION_HOURS?: string;   // absolute administrator session lifetime, e.g. "12"
  INSTRUCTOR_IDLE_MINUTES?: string; // e.g. "60"
  INSTRUCTOR_SESSION_HOURS?: string; // absolute instructor session lifetime, e.g. "24"
  SHEET_WEBHOOK_URL?: string;
  // Prompt 04 operations (plain variables; all optional):
  D1_BACKUP?: string;             // "off" stops the daily in-Worker D1 backup to R2 (on whenever DB and BUCKET exist)
  BACKUP_KEEP_DAILY?: string;     // daily copies kept (default 30)
  BACKUP_KEEP_MONTHLY?: string;   // monthly copies kept (default 12)
  ALERT_ERRORS_PER_HOUR?: string; // alert when more errors than this in an hour (default 20)
  ALERT_EMAIL?: string;           // alert address (default: the first of ADMIN_EMAILS)
}

export const siteUrl = (env: AppEnv) => (env.SITE_URL || "https://skillmountainacademy.com").replace(/\/$/, "");

// Paystack mode from the secret key's PREFIX only (sk_test_ / sk_live_). The key itself is never returned or logged.
export type PaystackMode = "off" | "test" | "live" | "unrecognised";
export function paystackMode(env: Pick<AppEnv, "PAYSTACK_SECRET_KEY">): PaystackMode {
  const k = (env.PAYSTACK_SECRET_KEY ?? "").trim();
  if (!k) return "off";
  if (k.startsWith("sk_test_")) return "test";
  if (k.startsWith("sk_live_")) return "live";
  return "unrecognised";
}

// Which features can run right now. Shown by GET /api/status and used by the website to pick a flow.
export function readiness(env: AppEnv) {
  return {
    database: !!env.DB,
    turnstile: !!env.TURNSTILE_SECRET,
    payments: !!env.PAYSTACK_SECRET_KEY,
    email: !!env.RESEND_API_KEY,
    holds: !!env.HOLD_SIGNING_KEY && !!env.DB,
    sheetMirror: !!env.SHEET_WEBHOOK_URL,
    uploads: !!env.BUCKET,
    ai: !!env.AI,
  };
}
