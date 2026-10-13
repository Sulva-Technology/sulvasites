import { NextResponse } from "next/server";

import { supabaseService } from "@/lib/supabase/admin.server";
import { rateLimit } from "@/lib/supabase/requireAdmin.server";
import { requireSiteRole } from "@/lib/supabase/requireSiteRole.server";
import { generateCode, hashCode, LINK_CODE_TTL_MS, linkDeepLink } from "@/lib/whatsapp/linkCodes";
import { waConfig } from "@/lib/whatsapp/runtime.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ siteId: string }> };

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Creates a one-time code the member sends to the Sulva Sites WhatsApp number to link their phone. */
export async function POST(req: Request, ctx: Ctx) {
  const { siteId } = await ctx.params;
  const auth = await requireSiteRole(req, siteId, ["owner", "staff", "admin"]);
  if (!auth.ok) return auth.response;
  const limited = rateLimit(`wa-link:${auth.userId}`, { limit: 5, windowMs: 60 * 60_000 });
  if (limited) return limited;

  const cfg = waConfig();
  if (!cfg.publicNumber) return json({ error: "WhatsApp linking isn't available yet." }, 503);

  const db = supabaseService();
  const { error: delErr } = await db.from("wa_link_codes").delete().eq("user_id", auth.userId).is("used_at", null);
  if (delErr) {
    console.error("[whatsapp] old codes not cleared", delErr.message);
    return json({ error: "Could not create a code. Try again." }, 500);
  }
  // Retry on the (unlikely) hash collision with another live code.
  for (let attempt = 0; attempt < 3; attempt++) {
    const code = generateCode();
    const expiresAt = new Date(Date.now() + LINK_CODE_TTL_MS).toISOString();
    const { error } = await db.from("wa_link_codes").insert({ user_id: auth.userId, code_hash: hashCode(code, cfg.pepper), expires_at: expiresAt });
    if (!error) return json({ code, deepLink: linkDeepLink(cfg.publicNumber, code), expiresAt, number: cfg.publicNumber });
    if (error.code !== "23505") {
      console.error("[whatsapp] code insert failed", error.message);
      break;
    }
  }
  return json({ error: "Could not create a code. Try again." }, 500);
}

/** Unlinks the caller's own number. */
export async function DELETE(req: Request, ctx: Ctx) {
  const { siteId } = await ctx.params;
  const auth = await requireSiteRole(req, siteId, ["owner", "staff", "admin"]);
  if (!auth.ok) return auth.response;
  const db = supabaseService();
  const { error } = await db.from("wa_contacts").delete().eq("user_id", auth.userId);
  if (error) {
    console.error("[whatsapp] unlink failed", error.message);
    return json({ error: "Could not unlink. Try again." }, 500);
  }
  await db.from("wa_link_codes").delete().eq("user_id", auth.userId);
  return json({ ok: true });
}
