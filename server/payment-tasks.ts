// Prompt 09: the morning payment tasks (called from cron.ts once a day, 06:00 UTC). Each list is capped so a run stays
// inside the Workers Free plan limits (50 external requests and 50 D1 queries per invocation); anything left waits for
// the next morning.
//  - overdue reminder: one email OVERDUE_REMINDER_DAYS after a part's (possibly extended) due date
//  - abandoned orders: one reminder ORDER_REMINDER_DAY days after the order, then cancelled as "expired" after ORDER_EXPIRE_DAYS
import { BANK, programmeName } from "../../lib/config.ts";
import { money } from "../../lib/pricing.ts";
import type { AppEnv } from "./env";
import { siteUrl } from "./env";
import { button, esc, letter, sendEmail, table } from "./email";
import { Repo } from "./repo";
import { payLink } from "./routes/payments";
import { audit } from "./lms/data/users";
import { ORDER_EXPIRE_DAYS, ORDER_REMINDER_DAY, OVERDUE_REMINDER_DAYS, PAUSE_DAYS, effectiveDue, lagosDay } from "./payment-policy";

export const MAX_PER_TASK = 10;
const ngn = (k: number) => money(k / 100, "NGN");
export const bankDetails = (amountKobo: number, reference: string) =>
  `<p>Please pay <b>${ngn(amountKobo)}</b> by bank transfer to:</p>${table([["Account name", BANK.name], ["Account number", BANK.number], ["Bank", BANK.bank], ["Reference to quote", esc(reference)]])}<p>Reply to this email with your proof of payment.</p>`;

export async function paymentTasks(env: AppEnv, now: Date): Promise<{ overdueReminders: number; abandonReminders: number; expired: number }> {
  const out = { overdueReminders: 0, abandonReminders: 0, expired: 0 };
  if (!env.DB) return out;
  const repo = new Repo(env.DB);
  const at = now.toISOString();
  const canLink = !!env.PAYSTACK_SECRET_KEY;

  // 1. Overdue: a reminder OVERDUE_REMINDER_DAYS after the due date.
  for (const i of await repo.instalmentsOverdueReminder(lagosDay(now, -OVERDUE_REMINDER_DAYS), MAX_PER_TASK)) {
    const name = programmeName(i.programme_slug);
    const pay = i.method === "bank" || !canLink ? bankDetails(i.amount_kobo, i.order_reference) : button(await payLink(env, i.reference), `Pay part ${i.seq} now`);
    const sent = await sendEmail(env, { to: i.email, subject: `Overdue: ${name}, part ${i.seq}`, html: letter("Your payment is overdue", `Dear ${esc(i.first_name)}`,
      `<p>Part ${i.seq} of your fees for <b>${esc(name)}</b> is now overdue.</p>${table([["Amount", ngn(i.amount_kobo)], ["Was due", effectiveDue(i)], ["Reference", i.order_reference]])}${pay} <p>If it stays unpaid, your learning content (lessons, materials and the Revision Assistant) is paused ${PAUSE_DAYS} days after the due date, until the part is paid. If you need more time, reply to this email: the Academy can agree a new date with you.</p>`, "payment") });
    if (!sent) continue;
    await repo.setOverdueReminded(i.id, at);
    out.overdueReminders++;
  }

  // 2. Abandoned orders: one reminder, then expiry. A Paystack page opened in the last day keeps the order alive.
  const recent = new Date(now.getTime() - 86_400_000).toISOString();
  for (const o of await repo.ordersToRemind(new Date(now.getTime() - ORDER_REMINDER_DAY * 86_400_000).toISOString(), recent, MAX_PER_TASK)) {
    const name = programmeName(o.programme_slug);
    const pay = o.method === "bank" || !canLink ? bankDetails(o.amount_kobo, o.reference) : button(await payLink(env, o.inst_reference), "Complete my payment");
    const lastDay = new Date(Date.parse(o.created_at) + ORDER_EXPIRE_DAYS * 86_400_000).toISOString().slice(0, 10);
    const sent = await sendEmail(env, { to: o.email, subject: `Your registration for ${name} is waiting`, html: letter("Your registration is waiting", `Dear ${esc(o.first_name)}`,
      `<p>Your registration for <b>${esc(name)}</b> (reference ${esc(o.reference)}) is saved, but we have not received your first payment, so your admission is not confirmed yet.</p>${pay} <p>If no payment arrives, the registration expires on ${lastDay}. You can register again at any time from <a href="${siteUrl(env)}/programmes/${esc(o.programme_slug)}/">the programme page</a>. If you have already paid, reply with your proof of payment and we will check it.</p>`, "payment") });
    if (!sent) continue;
    await repo.setAbandonReminded(o.id, at);
    out.abandonReminders++;
  }
  const expired: string[] = [];
  for (const o of await repo.ordersToExpire(new Date(now.getTime() - ORDER_EXPIRE_DAYS * 86_400_000).toISOString(), recent, MAX_PER_TASK)) {
    if (await repo.expireOrder(o.id, at)) { expired.push(o.reference); out.expired++; }
  }
  if (expired.length) await audit(env.DB, { actor_id: null, action: "order.expired", target_type: "order", target_id: lagosDay(now), detail: { orders: expired, afterDays: ORDER_EXPIRE_DAYS } });
  return out;
}
