// GET /api/site-content (Prompt 06): the website copy edited in Admin > Website content (FAQ and admissions steps),
// for the build-time export (scripts/site-content-export.mts). Public: it holds only text that the website shows
// anyway. Cached for a minute and rate limited per address.
import type { AppEnv } from "../env";
import { clientIp, json } from "../http";
import { ipPseudonym } from "../privacy";
import { Repo } from "../repo";
import { siteContent } from "../site-content";

export async function handleSiteContent(req: Request, env: AppEnv): Promise<Response> {
  if (env.DB && !(await new Repo(env.DB).hit(`site-content:${await ipPseudonym(env, clientIp(req))}`, 60, 600)))
    return json({ ok: false, error: "rate_limited", message: "Too many requests. Please try again in a few minutes." }, 429);
  const c = await siteContent(env.DB);
  return json({ ok: true, ...c }, 200, { "cache-control": "public, max-age=60" });
}
