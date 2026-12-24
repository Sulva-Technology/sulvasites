import { NextResponse } from "next/server";

import { ensureLogoIcon } from "@/lib/icon/siteIcon.server";
import { shopRateLimit } from "@/lib/shop/rateLimit";
import { requireSiteRole } from "@/lib/supabase/requireSiteRole.server";

export const runtime = "nodejs";
export const maxDuration = 60;

/** The icon made from the site's current logo, making it first when needed. `url` is null when it could not be made yet. */
export async function POST(req: Request, ctx: { params: Promise<{ siteId: string }> }) {
  const { siteId } = await ctx.params;
  const auth = await requireSiteRole(req, siteId, ["owner", "staff", "admin"]);
  if (!auth.ok) return auth.response;
  const limited = await shopRateLimit(`site-icon:${siteId}`, 30, 60 * 60 * 1000);
  if (limited) return limited;
  return NextResponse.json({ url: await ensureLogoIcon(siteId) });
}
