import { NextResponse } from "next/server";
import { reportIfFailed } from "@/lib/alerts/report.server";
import { requireServiceClient } from "@/lib/shop/serviceClient.server";
import { purgeUnmet } from "@/lib/ai/unmet.server";
import { drainWhatsAppEvents } from "@/lib/whatsapp/eventQueue.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  return reportIfFailed("The daily WhatsApp job failed", req, await run(req));
}

async function run(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const db = requireServiceClient();
  if (!db) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
  const processed = await drainWhatsAppEvents(db);
  const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60_000).toISOString();
  const purge = await db.from("wa_event_queue").delete().in("status", ["done", "review"]).lt("finished_at", cutoff);
  if (purge.error) console.error("[whatsapp] event queue retention failed", purge.error.code);
  await purgeUnmet(db);
  return NextResponse.json({ processed });
}
