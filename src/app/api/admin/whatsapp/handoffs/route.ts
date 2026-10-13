import { NextResponse } from "next/server";

import { supabaseService } from "@/lib/supabase/admin.server";
import { rateLimit, requireAdmin } from "@/lib/supabase/requireAdmin.server";
import { waConfig, waSender } from "@/lib/whatsapp/runtime.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function openHandoff(id: unknown) {
  if (typeof id !== "string" || !UUID.test(id)) return null;
  const { data } = await supabaseService().from("wa_handoffs").select("id, phone_e164, user_id, site_id, status").eq("id", id).maybeSingle();
  return data && data.status === "open" ? data : null;
}

/** A person replies in an open handoff chat (free-form text: only inside the 24 h window). */
export async function POST(req: Request) {
  const auth = await requireAdmin(req, { superOnly: true });
  if (!auth.ok) return auth.response;
  const limited = rateLimit(`wa-agent:${auth.userId}`, { limit: 60, windowMs: 10 * 60_000 });
  if (limited) return limited;
  const body = (await req.json().catch(() => null)) as { id?: unknown; text?: unknown } | null;
  const text = typeof body?.text === "string" ? body.text.trim().slice(0, 4000) : "";
  if (!text) return json({ error: "Write a reply first." }, 400);
  const h = await openHandoff(body?.id);
  if (!h) return json({ error: "That conversation is closed." }, 404);
  const result = await waSender(supabaseService(), waConfig()).text(h.phone_e164 as string, text, "agent_reply", {
    userId: (h.user_id as string | null) ?? null,
    siteId: (h.site_id as string | null) ?? null,
  });
  if (!result.ok) {
    const outside = result.code === "131047";
    return json({ error: outside ? "They last wrote more than 24 hours ago, so WhatsApp won't deliver a free reply. Email or call them instead." : `Not sent: ${result.message}` }, 502);
  }
  return json({ ok: true });
}

/** Close a handoff: the bot answers this number again. */
export async function PATCH(req: Request) {
  const auth = await requireAdmin(req, { superOnly: true });
  if (!auth.ok) return auth.response;
  const body = (await req.json().catch(() => null)) as { id?: unknown } | null;
  const h = await openHandoff(body?.id);
  if (!h) return json({ error: "That conversation is already closed." }, 404);
  const { error } = await supabaseService()
    .from("wa_handoffs")
    .update({ status: "closed", closed_at: new Date().toISOString(), closed_by: auth.userId })
    .eq("id", h.id);
  if (error) return json({ error: "Could not close." }, 500);
  return json({ ok: true });
}
