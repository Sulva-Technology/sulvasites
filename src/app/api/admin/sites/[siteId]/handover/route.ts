import { NextResponse } from "next/server";

import { loadSubscription } from "@/lib/billing/subscriptions.server";
import { parseHandover } from "@/lib/handover/core";
import { cancelHandover, latestHandover, notInstalled, sendHandover } from "@/lib/handover/handover.server";
import { supabaseService } from "@/lib/supabase/admin.server";
import { rateLimit } from "@/lib/supabase/requireAdmin.server";
import { requireSiteRole } from "@/lib/supabase/requireSiteRole.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ siteId: string }> };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Sulvatech admins only: the site's handover, and whether it can still be sent to a client. */
export async function GET(req: Request, ctx: Ctx) {
  const { siteId } = await ctx.params;
  const auth = await requireSiteRole(req, siteId, ["admin"]);
  if (!auth.ok) return auth.response;
  const db = supabaseService();
  const [{ row, error }, sub] = await Promise.all([latestHandover(db, siteId), loadSubscription(db, siteId)]);
  if (error && !notInstalled(error)) return json({ error: "Could not load this." }, 500);
  return json({
    installed: !error,
    hasOwnPlan: !!sub && sub.status !== "manual",
    handover: row && {
      email: row.email, tier: row.tier, billing: row.billing, status: row.status,
      sentAt: row.created_at, expiresAt: row.expires_at, acceptedAt: row.accepted_at,
      expired: row.status === "waiting" && Date.parse(row.expires_at) <= Date.now(),
    },
  });
}

export async function POST(req: Request, ctx: Ctx) {
  const { siteId } = await ctx.params;
  const auth = await requireSiteRole(req, siteId, ["admin"]);
  if (!auth.ok) return auth.response;
  const limited = rateLimit(`handover:${auth.userId}`, { limit: 20, windowMs: 10 * 60_000 });
  if (limited) return limited;
  const parsed = parseHandover(await req.json().catch(() => null));
  if (!parsed.ok) return json({ error: parsed.error }, 400);
  const res = await sendHandover(supabaseService(), siteId, auth.userId, parsed.value);
  return res.ok ? json({ ok: true }) : json({ error: res.error }, res.status);
}

export async function DELETE(req: Request, ctx: Ctx) {
  const { siteId } = await ctx.params;
  const auth = await requireSiteRole(req, siteId, ["admin"]);
  if (!auth.ok) return auth.response;
  const res = await cancelHandover(supabaseService(), siteId);
  return res.ok ? json({ ok: true }) : json({ error: res.error }, res.status);
}
