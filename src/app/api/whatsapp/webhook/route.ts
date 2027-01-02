import { after, NextResponse } from "next/server";

import { requireServiceClient } from "@/lib/shop/serviceClient.server";
import { drainWhatsAppEvents, enqueueWhatsAppEvents } from "@/lib/whatsapp/eventQueue.server";
import { waConfig } from "@/lib/whatsapp/runtime.server";
import { webhookGate } from "@/lib/whatsapp/signature";
import { parseWebhook } from "@/lib/whatsapp/webhookPayload";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_BODY = 512 * 1024;

/** Meta's subscription handshake. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const cfg = waConfig();
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge") ?? "";
  if (mode === "subscribe" && cfg.verifyToken && token === cfg.verifyToken && /^[A-Za-z0-9_-]{1,200}$/.test(challenge)) {
    return new NextResponse(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return NextResponse.json({ error: "Forbidden" }, { status: 403 });
}

export async function POST(req: Request) {
  const cfg = waConfig();
  const raw = await req.text();
  if (raw.length > MAX_BODY) return NextResponse.json({ error: "Too large" }, { status: 413 });

  const gate = webhookGate(cfg, raw, req.headers.get("x-hub-signature-256"), process.env.NODE_ENV === "production");
  if (gate === "bad_signature") return NextResponse.json({ error: "Bad signature" }, { status: 401 });
  if (gate === "not_configured") {
    console.error("[whatsapp] WA_APP_SECRET is not set; refusing webhook");
    return NextResponse.json({ error: "Not configured" }, { status: 503 });
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: true });
  }
  const db = requireServiceClient();
  if (!db) {
    console.error("[whatsapp] service client unavailable");
    return NextResponse.json({ error: "Temporarily unavailable" }, { status: 503 });
  }
  const events = parseWebhook(body);
  if (events.length > 0) {
    try {
      await enqueueWhatsAppEvents(db, events);
    } catch {
      return NextResponse.json({ error: "Could not queue events" }, { status: 503 });
    }
    after(async () => {
      await drainWhatsAppEvents(db);
    });
  }
  return NextResponse.json({ ok: true });
}
