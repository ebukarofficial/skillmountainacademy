// In-app notifications, optionally also by email (Resend). Email failures never block the in-app notice.
// Priority and email category come from the notice's kind, so every caller is consistent:
//   urgent:     class starting soon, link changed, class moved or cancelled, attendance or link overdue, payments
//   reminders:  class reminders (a student or instructor may turn these emails off; the in-app notice stays)
//   updates:    new materials and announcements (may be turned off too)
//   everything else (assignments, grades, messages, timetable, instructor assigned) is always emailed.
import type { AppEnv } from "../env";
import { siteUrl } from "../env";
import { BATCH_MAX, button, deliverBatch, esc, letter, sendEmail, type Mail } from "../email";
import { addNotificationStmt, runBatch } from "./data/teaching";
import { run } from "./data/base";
import { emailPrefsFor, removedAmong } from "./data/users";
import { parseJsonCol } from "./api";
import { categoryOf, designOf, priorityOf } from "../../../lib/notify-rules.ts";

export type Recipient = { id: string; email: string; name: string };
export type Notice = { kind: string; title: string; body: string; link?: string };

export async function notify(env: AppEnv, db: D1Database, to: Recipient[], n: Notice, email = true): Promise<number> {
  if (!to.length) return 0;
  const now = new Date().toISOString();
  const priority = priorityOf(n.kind);
  const cat = categoryOf(n.kind);
  let sent = 0;
  const emailed: Record<string, string | null> = {};
  if (email) {
    const prefs = cat === "essential" ? [] : await emailPrefsFor(db, to.map((r) => r.id));
    const removed = await removedAmong(db, to.map((r) => r.id));
    for (const r of to) {
      if (removed.has(r.id)) { emailed[r.id] = null; continue; }
      const pref = parseJsonCol<{ reminders?: boolean; updates?: boolean }>(prefs.find((p) => p.id === r.id)?.email_prefs ?? null, {});
      if (cat !== "essential" && pref[cat] === false) { emailed[r.id] = null; continue; }
      const link = n.link ? (n.link.startsWith("http") ? n.link : `${siteUrl(env)}${n.link}`) : null;
      const ok = await sendEmail(env, { to: r.email, subject: n.title, html: letter(n.title, `Dear ${esc(r.name.split(" ")[0] || "student")}`, `<p>${esc(n.body).replace(/\n/g, "<br>")}</p>${link ? button(link, link.includes("meet.google.com") ? "Join on Google Meet" : "Open in your learning space") : ""}`, designOf(n.kind)) });
      emailed[r.id] = ok ? now : null;
      if (ok) sent++;
    }
  }
  const rows = to.map((r) => ({ id: crypto.randomUUID(), user_id: r.id, kind: n.kind, title: n.title, body: n.body, link: n.link ?? null, created_at: now, read_at: null, emailed_at: emailed[r.id] ?? null, priority }));
  try {
    await runBatch(db, rows.map((x) => addNotificationStmt(db, x)));
  } catch (e) {
    // Before migration 0005 the priority column does not exist: store the notice without it.
    if (!/priority/i.test(String((e as Error)?.message ?? e))) throw e;
    await runBatch(db, rows.map((x) => addNotificationStmt(db, x, false)));
  }
  return sent;
}

// Prompt 11: many notices at once (a holiday, an enrolment change, a message to all of an instructor's students) with a
// constant number of requests: emails go to Resend in batches of up to 100, and the in-app notices are written by ONE
// statement. The same rules as notify(): removed people get nothing; optional categories respect each person's choice.
export async function notifyMany(env: AppEnv, db: D1Database, items: { to: Recipient; notice: Notice }[]): Promise<{ sent: number; failed: number; emailed: Set<string> }> {
  const emailed = new Set<string>();
  if (!items.length) return { sent: 0, failed: 0, emailed };
  const now = new Date().toISOString();
  const ids = [...new Set(items.map((i) => i.to.id))];
  const removed = await removedAmong(db, ids);
  const optional = items.some((i) => categoryOf(i.notice.kind) !== "essential");
  const prefs = optional ? await emailPrefsFor(db, ids) : [];
  const mails: { key: number; mail: Mail }[] = [];
  items.forEach((it, key) => {
    if (removed.has(it.to.id)) return;
    const cat = categoryOf(it.notice.kind);
    const pref = parseJsonCol<{ reminders?: boolean; updates?: boolean }>(prefs.find((p) => p.id === it.to.id)?.email_prefs ?? null, {});
    if (cat !== "essential" && pref[cat] === false) return;
    const n = it.notice;
    const link = n.link ? (n.link.startsWith("http") ? n.link : `${siteUrl(env)}${n.link}`) : null;
    mails.push({ key, mail: { to: it.to.email, subject: n.title, html: letter(n.title, `Dear ${esc(it.to.name.split(" ")[0] || "student")}`, `<p>${esc(n.body).replace(/\n/g, "<br>")}</p>${link ? button(link, "Open in your learning space") : ""}`, designOf(n.kind)) } });
  });
  let sent = 0, failed = 0;
  const sentKeys = new Set<number>();
  for (let i = 0; i < mails.length; i += BATCH_MAX) {
    const chunk = mails.slice(i, i + BATCH_MAX);
    const r = await deliverBatch(env, chunk.map((m) => m.mail));
    if (r.ok) { sent += chunk.length; chunk.forEach((m) => sentKeys.add(m.key)); } else failed += chunk.length;
  }
  const rows = items.filter((it) => !removed.has(it.to.id)).map((it) => ({ id: crypto.randomUUID(), user_id: it.to.id, kind: it.notice.kind, title: it.notice.title, body: it.notice.body,
    link: it.notice.link ?? null, emailed_at: sentKeys.has(items.indexOf(it)) ? now : null, priority: priorityOf(it.notice.kind) }));
  rows.forEach((r) => { if (r.emailed_at) emailed.add(r.user_id); });
  if (rows.length) await run(db, `INSERT INTO notifications (id, user_id, kind, title, body, link, created_at, read_at, emailed_at, priority)
    SELECT json_extract(value, '$.id'), json_extract(value, '$.user_id'), json_extract(value, '$.kind'), json_extract(value, '$.title'), json_extract(value, '$.body'),
      json_extract(value, '$.link'), ?2, NULL, json_extract(value, '$.emailed_at'), json_extract(value, '$.priority') FROM json_each(?1)`, JSON.stringify(rows), now);
  return { sent, failed, emailed };
}
