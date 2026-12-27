import { createHash } from "node:crypto";

import { isNotifiable, sendResend } from "@/lib/inbox/notify";
import { shopRateLimit } from "@/lib/shop/rateLimit";

import { alertRecipient, alertsOn, buildAlert, fingerprint, type Problem } from "./problem";

const HOUR_MS = 60 * 60_000;
/** A total outage must not become hundreds of emails. */
const MAX_PER_HOUR = 10;

/**
 * Emails the team about a fault on the live site: each problem at most once an hour. Never throws.
 * When the database is what is down, servers cannot share a count, so Resend drops the repeats by key.
 */
export async function reportProblem(p: Problem): Promise<void> {
  try {
    if (!alertsOn(process.env)) return;
    const cfg = { apiKey: process.env.RESEND_API_KEY?.trim() || null, from: process.env.RESEND_FROM?.trim() || null, to: alertRecipient(process.env) };
    if (!isNotifiable(cfg)) return;
    if (await shopRateLimit(`alert:${fingerprint(p)}`, 1, HOUR_MS)) return;
    if (await shopRateLimit("alert-all", MAX_PER_HOUR, HOUR_MS)) return;
    const now = new Date();
    const idempotencyKey = createHash("sha256").update(`${fingerprint(p)}|${Math.floor(now.getTime() / HOUR_MS)}`).digest("hex");
    await sendResend({ apiKey: cfg.apiKey!, from: cfg.from!, to: cfg.to!, idempotencyKey }, buildAlert(p, now));
  } catch {
    console.error("[alerts] could not send");
  }
}

/** For routes that answer 5xx themselves instead of throwing. Returns the response unchanged. */
export async function reportIfFailed(what: string, req: Request, res: Response): Promise<Response> {
  if (res.status < 500) return res;
  const body = (await res.clone().json().catch(() => null)) as { error?: unknown } | null;
  await reportProblem({
    what, host: req.headers.get("host"), path: new URL(req.url).pathname, route: new URL(req.url).pathname,
    error: `${res.status}${typeof body?.error === "string" ? `: ${body.error}` : ""}`,
  });
  return res;
}
