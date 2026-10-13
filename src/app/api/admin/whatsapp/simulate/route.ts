import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/supabase/requireAdmin.server";
import { supabaseService } from "@/lib/supabase/admin.server";
import { chatHandlers } from "@/lib/whatsapp/chat.server";
import { handleEvents } from "@/lib/whatsapp/inbound";
import { normalisePhone } from "@/lib/whatsapp/phone";
import { inboundDeps, waConfig } from "@/lib/whatsapp/runtime.server";
import type { InboundEvent } from "@/lib/whatsapp/webhookPayload";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Super admins only, mock mode only: feed a fake inbound WhatsApp message through the real bot
 * (same router, same database) and return what the bot sent back. Lets the team test linking,
 * Mark done, edit by chat and onboarding before Meta access exists.
 */
export async function POST(req: Request) {
  const auth = await requireAdmin(req, { superOnly: true });
  if (!auth.ok) return auth.response;
  const cfg = waConfig();
  if (cfg.mode !== "mock") return json({ error: "The simulator only runs in WhatsApp test mode." }, 409);

  let body: { from?: unknown; text?: unknown; button?: unknown; mediaId?: unknown; mediaType?: unknown; caption?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid request." }, 400);
  }
  const from = normalisePhone(typeof body.from === "string" ? body.from : "");
  if (!from) return json({ error: "Enter a valid phone number." }, 400);

  const base = { from, wamid: `sim.${crypto.randomUUID()}`, timestamp: Math.floor(Date.now() / 1000), profileName: "Simulator" };
  let ev: InboundEvent;
  if (typeof body.button === "string" && body.button) ev = { type: "button", ...base, payload: body.button.slice(0, 256) };
  else if (typeof body.text === "string" && body.text.trim()) ev = { type: "text", ...base, text: body.text.trim().slice(0, 4096) };
  else return json({ error: "Send text or a button payload." }, 400);

  const db = supabaseService();
  const started = new Date(Date.now() - 1000).toISOString();
  await handleEvents([ev], inboundDeps(db, chatHandlers(db, cfg), cfg));
  const { data, error } = await db
    .from("wa_messages")
    .select("kind, body, status, created_at")
    .eq("phone_e164", from)
    .eq("direction", "out")
    .gte("created_at", started)
    .order("created_at", { ascending: true });
  if (error) return json({ error: error.message }, 500);
  return json({ replies: data ?? [] });
}
