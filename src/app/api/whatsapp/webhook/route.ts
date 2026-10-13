import { after, NextResponse } from "next/server";

import { requireServiceClient } from "@/lib/shop/serviceClient.server";
import { chatHandlers } from "@/lib/whatsapp/chat.server";
import { handleEvents } from "@/lib/whatsapp/inbound";
import { inboundDeps, waConfig } from "@/lib/whatsapp/runtime.server";
import { verifySignature } from "@/lib/whatsapp/signature";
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

/**
 * Inbound messages and delivery statuses. Returns 200 as soon as the signature passes and does the
 * work afterwards (AI turns and site builds take longer than Meta waits). Meta retries anything that
 * isn't a 2xx; retried messages are dropped by the wamid dedupe.
 */
export async function POST(req: Request) {
  const cfg = waConfig();
  const raw = await req.text();
  if (raw.length > MAX_BODY) return NextResponse.json({ error: "Too large" }, { status: 413 });

  if (cfg.appSecret) {
    if (!verifySignature(raw, req.headers.get("x-hub-signature-256"), cfg.appSecret)) {
      return NextResponse.json({ error: "Bad signature" }, { status: 401 });
    }
  } else if (cfg.mode === "live") {
    console.error("[whatsapp] WA_APP_SECRET missing in live mode; refusing webhook");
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
    return NextResponse.json({ ok: true });
  }
  const events = parseWebhook(body);
  if (events.length > 0) {
    after(async () => {
      await handleEvents(events, inboundDeps(db, chatHandlers(db, cfg), cfg));
    });
  }
  return NextResponse.json({ ok: true });
}
