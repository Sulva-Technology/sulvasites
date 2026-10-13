import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { isTemplateKey } from "@/lib/ai/templateChoice";
import { hashSignal } from "@/lib/billing/signupSignals.server";
import { clientIp } from "@/lib/shop/requestIp";
import { shopRateLimit } from "@/lib/shop/rateLimit";
import { createTrialSite } from "@/lib/signup/createTrialSite.server";
import { parseSignupBody } from "@/lib/signup/fallbackSite";
import { supabaseService } from "@/lib/supabase/admin.server";
import { requireUser } from "@/lib/supabase/requireUser.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const DEVICE_COOKIE = "sv_dev";
const AI_BUDGET_MS = 40_000;

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  const ip = clientIp(req);
  const limited = shopRateLimit(`signup-build:${ip}`, 5, 60 * 60_000);
  if (limited) return limited;

  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid request." }, 400);
  }
  const parsed = parseSignupBody(body, isTemplateKey);
  if (!parsed.ok) return json({ error: parsed.error }, 400);
  const { answers, templateKey, tier, interval, details, color } = parsed.value;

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
    ipHash: hashSignal(ip, secret),
    aiBudgetMs: AI_BUDGET_MS,
    createdVia: "dashboard",
  });
  if (!created.ok) return json({ error: created.error }, created.status);
  const { siteId, slug, usedAi, warnings } = created;
  if (created.reused) return json({ siteId, slug, usedAi: false, warnings: [] });

  const res = json({ siteId, slug, usedAi, warnings });
  res.cookies.set(DEVICE_COOKIE, deviceId, { httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: 60 * 60 * 24 * 365 });
  return res;
}
