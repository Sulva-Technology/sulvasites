import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse, after } from "next/server";

import { reportIfFailed } from "@/lib/alerts/report.server";
import { isTemplateKey } from "@/lib/ai/templateChoice";
import { normalizeEmail } from "@/lib/billing/identity";
import { isUnlimitedBuilder } from "@/lib/billing/signupGuard";
import { hashSignal } from "@/lib/billing/signupSignals.server";
import { sellersInvited } from "@/lib/marketplace/core";
import { shopRateLimit } from "@/lib/shop/rateLimit";
import { canonicalSiteId } from "@/lib/shop/paymentInput";
import { signupBuildBudgets, signupNetworkIp } from "@/lib/signup/buildLimits";
import { submitNewSite } from "@/lib/search/submitNewSite.server";
import { createTrialSite } from "@/lib/signup/createTrialSite.server";
import { parseSignupBody } from "@/lib/signup/fallbackSite";
import { supabaseService } from "@/lib/supabase/admin.server";
import { requireAdmin } from "@/lib/supabase/requireAdmin.server";
import { requireUser } from "@/lib/supabase/requireUser.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const DEVICE_COOKIE = "sv_dev";
const AI_BUDGET_MS = 40_000;

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  return reportIfFailed("A new customer could not finish signup", req, await build(req));
}

async function build(req: Request): Promise<NextResponse> {
  const ip = signupNetworkIp(req, process.env.VERCEL === "1");
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;
  const attemptHeader = req.headers.get("idempotency-key");
  const attemptId = canonicalSiteId(attemptHeader);
  if (attemptHeader !== null && !attemptId) return json({ error: "Invalid build attempt." }, 400);

  // Sulvatech super admins and the listed emails may build as often as they like.
  const unlimited =
    isUnlimitedBuilder(normalizeEmail(auth.email), process.env.UNLIMITED_BUILDER_EMAILS) || (await requireAdmin(req, { superOnly: true })).ok;
  if (!unlimited) {
    for (const { key, limit } of signupBuildBudgets(auth.userId, ip)) {
      const limited = await shopRateLimit(key, limit, 60 * 60_000);
      if (limited) return limited;
    }
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid request." }, 400);
  }
  const parsed = parseSignupBody(body, isTemplateKey);
  if (!parsed.ok) return json({ error: parsed.error }, 400);
  const { answers, templateKey, tier, interval, details, color, joinMarketplace } = parsed.value;

  const secret = process.env.SIGNUP_SECRET;
  if (!secret) return json({ error: "Signup is not available right now." }, 503);

  const jar = await cookies();
  const deviceId = jar.get(DEVICE_COOKIE)?.value || randomUUID();
  const created = await createTrialSite(supabaseService(), {
    userId: auth.userId,
    email: auth.email,
    answers,
    templateKey,
    tier,
    interval,
    details,
    color,
    deviceHash: hashSignal(deviceId, secret),
    ipHash: hashSignal(ip ?? `unknown:${auth.userId}`, secret),
    aiBudgetMs: AI_BUDGET_MS,
    createdVia: "dashboard",
    unlimited,
    joinMarketplace: joinMarketplace && sellersInvited(),
    attemptId: attemptId ?? undefined,
  });
  if (!created.ok) return json({ error: created.error }, created.status);
  const { siteId, slug, usedAi, warnings } = created;
  // Tell Google and IndexNow about the new site now, after the response, instead of at tomorrow's cron.
  if (!created.reused) after(() => submitNewSite(siteId));
  const res = json({ siteId, slug, usedAi, warnings, reused: created.reused });
  res.cookies.set(DEVICE_COOKIE, deviceId, { httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: 60 * 60 * 24 * 365 });
  return res;
}
