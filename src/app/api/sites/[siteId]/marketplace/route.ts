import { NextResponse } from "next/server";

import { parseListing, sellersInvited } from "@/lib/marketplace/core";
import { loadListing, saveListing } from "@/lib/marketplace/marketplace.server";
import { supabaseService } from "@/lib/supabase/admin.server";
import { rateLimit } from "@/lib/supabase/requireAdmin.server";
import { requireSiteRole } from "@/lib/supabase/requireSiteRole.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ siteId: string }> };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** The site's marketplace listing: owners once they are invited, and Sulvatech admins at any time. */
async function allow(req: Request, siteId: string) {
  const auth = await requireSiteRole(req, siteId, ["owner", "admin"]);
  if (!auth.ok) return auth;
  if (auth.role !== "admin" && !sellersInvited()) return { ok: false as const, response: json({ error: "The marketplace isn't open to join yet." }, 403) };
  return auth;
}

export async function GET(req: Request, ctx: Ctx) {
  const { siteId } = await ctx.params;
  const auth = await allow(req, siteId);
  if (!auth.ok) return auth.response;
  const res = await loadListing(supabaseService(), siteId);
  return res.ok ? json({ listing: res.listing, guess: res.guess }) : json({ error: res.error }, res.status);
}

export async function PUT(req: Request, ctx: Ctx) {
  const { siteId } = await ctx.params;
  const auth = await allow(req, siteId);
  if (!auth.ok) return auth.response;
  const limited = rateLimit(`marketplace:${auth.userId}`, { limit: 30, windowMs: 10 * 60_000 });
  if (limited) return limited;
  const parsed = parseListing(await req.json().catch(() => null));
  if (!parsed.ok) return json({ error: parsed.error }, 400);
  const res = await saveListing(supabaseService(), siteId, auth.userId, parsed.value);
  return res.ok ? json({ ok: true }) : json({ error: res.error }, res.status);
}
