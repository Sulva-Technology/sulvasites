import { NextResponse } from "next/server";

import { startPlanCheckout } from "@/lib/billing/checkout.server";
import { isInterval, isTier } from "@/lib/marketing/pricing";
import { supabaseService } from "@/lib/supabase/admin.server";
import { rateLimit } from "@/lib/supabase/requireAdmin.server";
import { requireSiteRole } from "@/lib/supabase/requireSiteRole.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { siteId?: unknown; tier?: unknown; interval?: unknown; method?: unknown } | null;
  const siteId = typeof body?.siteId === "string" ? body.siteId : "";
  const auth = await requireSiteRole(req, siteId, ["owner"]);
  if (!auth.ok) return auth.response;
  const limited = rateLimit(`billing-checkout:${auth.userId}`, { limit: 10, windowMs: 10 * 60_000 });
  if (limited) return limited;
  if (!isTier(body?.tier) || !isInterval(body?.interval)) return json({ error: "Pick a plan." }, 400);
  const method = body.method === "transfer" ? "transfer" : "card";
  if (!auth.email) return json({ error: "Your account has no email address." }, 400);

  const res = await startPlanCheckout(supabaseService(), { siteId, email: auth.email, tier: body.tier, interval: body.interval, method });
  return res.ok ? json({ url: res.url }) : json({ error: res.error }, res.status);
}
