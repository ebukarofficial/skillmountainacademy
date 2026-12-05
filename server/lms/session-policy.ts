// Session lifetimes per role (Stage 2).
//  - Students: signed out after 10 minutes without genuine activity, and after 12 hours in any case.
//  - Administrators (Prompt 03, owner decision): a fixed 12-hour lifetime by default, not extended by use. After it, the
//    administrator signs in again with a new email link AND the authenticator code. ADMIN_SESSION_HOURS overrides it
//    (1 to 720); ADMIN_IDLE_MINUTES adds an idle limit.
//  - Instructors: unchanged (30 days, sliding) unless INSTRUCTOR_IDLE_MINUTES / INSTRUCTOR_SESSION_HOURS are set.
import type { AppEnv } from "../env";
import type { Role } from "./data/users";

export const STUDENT_IDLE_MINUTES = 10;
export const STUDENT_SESSION_HOURS = 12;
export const STAFF_SESSION_DAYS = 30;
export const ADMIN_SESSION_HOURS = 12;
export const MFA_PENDING_MINUTES = 10;   // a session waiting for the authenticator code lapses after this
export const ACTIVITY_THROTTLE_SECONDS = 20; // the server records activity at most this often per session

export type SessionPolicy = { idleMinutes: number | null; absoluteHours: number; sliding: boolean };

const minutes = (v: string | undefined, lo: number, hi: number) => {
  const n = Number(v);
  return v && Number.isInteger(n) && n >= lo && n <= hi ? n : null;
};

export function policyFor(role: Role, env: AppEnv): SessionPolicy {
  if (role === "student") return { idleMinutes: STUDENT_IDLE_MINUTES, absoluteHours: STUDENT_SESSION_HOURS, sliding: false };
  if (role === "instructor") {
    const ih = minutes(env.INSTRUCTOR_SESSION_HOURS, 1, STAFF_SESSION_DAYS * 24);
    return { idleMinutes: minutes(env.INSTRUCTOR_IDLE_MINUTES, 5, 240), absoluteHours: ih ?? STAFF_SESSION_DAYS * 24, sliding: ih === null };
  }
  const hours = minutes(env.ADMIN_SESSION_HOURS, 1, STAFF_SESSION_DAYS * 24);
  return { idleMinutes: minutes(env.ADMIN_IDLE_MINUTES, 5, 240), absoluteHours: hours ?? ADMIN_SESSION_HOURS, sliding: false };
}

// Administrator two-step sign-in is REQUIRED (Prompt 03, owner decision) wherever it can work: whenever
// MFA_ENCRYPTION_KEY is set, every administrator must enrol on first sign-in and pass the code at every sign-in.
// MFA_ENFORCE_ADMINS="false" is the owner's explicit opt-out; "true" enforces even without the key (setup then answers
// "not configured", so set the key first). Without the key and without "true", it cannot be enforced: Admin > Security
// says so.
// The default applies only with a key that can actually encrypt (32 bytes, base64), so a mistyped key never leaves
// administrators facing a set-up screen that cannot save.
const usableKey = (k: string | undefined) => { try { return !!k && atob(k.trim()).length === 32; } catch { return false; } };
export const mfaEnforced = (env: Pick<AppEnv, "MFA_ENFORCE_ADMINS" | "MFA_ENCRYPTION_KEY">) =>
  env.MFA_ENFORCE_ADMINS === "true" || (env.MFA_ENFORCE_ADMINS !== "false" && usableKey(env.MFA_ENCRYPTION_KEY));
