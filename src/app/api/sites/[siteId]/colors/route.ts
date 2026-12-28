import { NextResponse } from "next/server";

import { writeColors } from "@/lib/ai/assistantApplyCore";
import { cleanPalette } from "@/lib/ai/siteColors";
import { shopRateLimit } from "@/lib/shop/rateLimit";
import { supabaseService } from "@/lib/supabase/admin.server";
import { requireSiteRole } from "@/lib/supabase/requireSiteRole.server";
import { getTemplateThemeConfig } from "@/lib/templateTheme";

export const runtime = "nodejs";

/**
 * Saves the site's colours for its current design. Owners cannot write theme_colors themselves (the
 * database guard keeps it to the server), so this checks the values and that nobody changed them meanwhile.
 */
export async function POST(req: Request, ctx: { params: Promise<{ siteId: string }> }) {
  const { siteId } = await ctx.params;
  const auth = await requireSiteRole(req, siteId, ["owner", "admin"]);
  if (!auth.ok) return auth.response;
  const limited = await shopRateLimit(`site-colors:${siteId}`, 60, 60 * 60 * 1000);
  if (limited) return limited;

  const body = (await req.json().catch(() => null)) as { templateKey?: unknown; before?: unknown; after?: unknown } | null;
  const templateKey = typeof body?.templateKey === "string" ? body.templateKey : "";
  if (!body || !getTemplateThemeConfig(templateKey) || body.after === undefined) return NextResponse.json({ error: "Those colours could not be used." }, { status: 400 });
  const after = body.after === null ? null : cleanPalette(templateKey, body.after);
  if (body.after !== null && !after) return NextResponse.json({ error: "Those colours could not be used." }, { status: 400 });

  const failed = await writeColors(supabaseService(), siteId, templateKey, cleanPalette(templateKey, body.before), after);
  return failed ? NextResponse.json({ error: failed }, { status: 409 }) : NextResponse.json({ ok: true });
}
