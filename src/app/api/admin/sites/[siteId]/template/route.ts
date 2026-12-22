import { NextResponse } from "next/server";

import { isUuid } from "@/lib/siteAccess";
import { supabaseService } from "@/lib/supabase/admin.server";
import { requireAdmin } from "@/lib/supabase/requireAdmin.server";
import { TEMPLATE_META } from "@/templates/meta";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ siteId: string }> };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status });

/** Super admin moves a site to another template. Content, pages, bookings and products stay. */
export async function PATCH(req: Request, ctx: Ctx) {
  const auth = await requireAdmin(req, { superOnly: true });
  if (!auth.ok) return auth.response;
  const { siteId } = await ctx.params;
  if (!isUuid(siteId)) return json({ error: "Site not found." }, 404);

  const body = (await req.json().catch(() => null)) as { templateKey?: unknown } | null;
  const template = TEMPLATE_META.find((t) => t.key === body?.templateKey);
  if (!template) return json({ error: "Choose a template." }, 400);

  const db = supabaseService();
  const { data, error } = await db.from("sites").update({ template_key: template.key }).eq("id", siteId).select("id").maybeSingle();
  if (error) {
    console.error("[template] change failed", { siteId, code: error.code });
    return json({ error: "Could not change the template." }, 500);
  }
  if (!data) return json({ error: "Site not found." }, 404);

  // A store design needs the shop on. A row that already exists is the owner's choice, so leave it.
  if (template.shop) {
    const { error: shopError } = await db.from("shop_settings")
      .upsert({ site_id: siteId, enabled: true }, { onConflict: "site_id", ignoreDuplicates: true });
    if (shopError) console.error("[template] shop not switched on", { siteId, code: shopError.code });
  }
  return json({ ok: true, templateKey: template.key });
}
