import { NextResponse } from "next/server";

import { loadSubscription } from "@/lib/billing/subscriptions.server";
import { supabaseService } from "@/lib/supabase/admin.server";
import { requireSiteRole } from "@/lib/supabase/requireSiteRole.server";
import { alertCapFor, monthStartLagos } from "@/lib/whatsapp/alerts";
import { maskPhone } from "@/lib/whatsapp/phone";
import { waConfig } from "@/lib/whatsapp/runtime.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ siteId: string }> };

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** The caller's own link status plus the site's WhatsApp settings and this month's alert usage. */
export async function GET(req: Request, ctx: Ctx) {
  const { siteId } = await ctx.params;
  const auth = await requireSiteRole(req, siteId, ["owner", "staff", "admin"]);
  if (!auth.ok) return auth.response;
  const db = supabaseService();
  try {
    const [contact, settings, sub, used] = await Promise.all([
      db.from("wa_contacts").select("phone_e164, opted_out, linked_at").eq("user_id", auth.userId).maybeSingle(),
      db.from("site_whatsapp_settings").select("staff_alerts").eq("site_id", siteId).maybeSingle(),
      loadSubscription(db, siteId),
      db
        .from("wa_messages")
        .select("id", { count: "exact", head: true })
        .eq("site_id", siteId)
        .eq("direction", "out")
        .eq("kind", "alert")
        .gte("created_at", monthStartLagos(Date.now()).toISOString()),
    ]);
    if (contact.error || settings.error || used.error) throw new Error(contact.error?.message ?? settings.error?.message ?? used.error?.message);
    const cfg = waConfig();
    return json({
      role: auth.role,
      mode: cfg.mode,
      configured: cfg.publicNumber !== "",
      linked: contact.data
        ? { phone: maskPhone(contact.data.phone_e164 as string), optedOut: Boolean(contact.data.opted_out), linkedAt: contact.data.linked_at }
        : null,
      staffAlerts: Boolean(settings.data?.staff_alerts),
      alerts: { used: used.count ?? 0, cap: alertCapFor(sub) },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (/wa_contacts|site_whatsapp_settings|wa_messages/.test(msg) && /does not exist|schema cache/.test(msg)) {
      return json({ error: "WhatsApp isn't set up on the server yet (migration 021)." }, 503);
    }
    console.error("[whatsapp] status failed", { site: siteId, error: msg });
    return json({ error: "Could not load WhatsApp settings." }, 500);
  }
}

/** Owner (or admin) turns staff alerts on or off. */
export async function PATCH(req: Request, ctx: Ctx) {
  const { siteId } = await ctx.params;
  const auth = await requireSiteRole(req, siteId, ["owner", "admin"]);
  if (!auth.ok) return auth.response;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid request." }, 400);
  }
  const staffAlerts = (body as { staffAlerts?: unknown } | null)?.staffAlerts;
  if (typeof staffAlerts !== "boolean") return json({ error: "staffAlerts must be true or false." }, 400);
  const { error } = await supabaseService()
    .from("site_whatsapp_settings")
    .upsert({ site_id: siteId, staff_alerts: staffAlerts, updated_at: new Date().toISOString() }, { onConflict: "site_id" });
  if (error) {
    console.error("[whatsapp] settings update failed", { site: siteId, error: error.message });
    return json({ error: "Could not save." }, 500);
  }
  return json({ ok: true, staffAlerts });
}
