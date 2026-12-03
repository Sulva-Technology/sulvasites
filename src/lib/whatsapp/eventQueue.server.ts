import { createHash, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

import { chatHandlers } from "@/lib/whatsapp/chat.server";
import { processEventAttempt } from "@/lib/whatsapp/eventAttempt";
import { handleInbound } from "@/lib/whatsapp/inbound";
import { inboundDeps, waConfig } from "@/lib/whatsapp/runtime.server";
import type { WaEvent } from "@/lib/whatsapp/webhookPayload";

type Job = { id: number; payload: WaEvent; attempts: number };

export async function enqueueWhatsAppEvents(db: SupabaseClient, events: WaEvent[]): Promise<void> {
  if (!events.length) return;
  const { error } = await db.from("wa_event_queue").upsert(events.map((event) => ({
    event_key: createHash("sha256").update(JSON.stringify(
      event.type === "status" ? ["status", event.wamid, event.status] : ["inbound", event.wamid],
    )).digest("hex"),
    wamid: event.wamid,
    phone_e164: event.type === "status" ? null : event.from,
    payload: event,
  })), { onConflict: "event_key", ignoreDuplicates: true });
  if (error) throw error;
}

async function hasInboundClaim(db: SupabaseClient, event: WaEvent): Promise<boolean> {
  if (event.type === "status") return false;
  const { data, error } = await db.from("wa_messages").select("id")
    .eq("direction", "in").eq("wamid", event.wamid).maybeSingle();
  if (error) throw error;
  return !!data;
}

async function processWhatsAppJob(db: SupabaseClient): Promise<boolean> {
  const lease = randomUUID();
  const { data, error } = await db.rpc("claim_whatsapp_event", { p_lease: lease });
  if (error) throw error;
  const job = (data as Job[] | null)?.[0];
  if (!job) return false;

  const status = await processEventAttempt(job.attempts, () => hasInboundClaim(db, job.payload), async () => {
    const cfg = waConfig();
    const deps = inboundDeps(db, chatHandlers(db, cfg), cfg);
    if (job.payload.type === "status") {
      await deps.store.applyStatus(job.payload.wamid, job.payload.status, job.payload.errorCode);
    } else {
      await handleInbound(job.payload, deps);
    }
  });
  const update = status === "pending"
    ? { status, available_at: new Date(Date.now() + job.attempts * 60_000).toISOString(), lease_id: null }
    : { status, payload: null, lease_id: null, finished_at: new Date().toISOString() };
  const result = await db.from("wa_event_queue").update(update).eq("id", job.id).eq("lease_id", lease);
  if (result.error) throw result.error;
  if (status === "review") console.error("[whatsapp] event requires review", { job: job.id, attempts: job.attempts });
  return true;
}

export async function drainWhatsAppEvents(db: SupabaseClient, parallelism = 3): Promise<number> {
  const deadline = Date.now() + 8_000;
  const results = await Promise.all(Array.from({ length: parallelism }, async () => {
    let processed = 0;
    try {
      while (processed < 6 && Date.now() < deadline && await processWhatsAppJob(db)) processed++;
    } catch {
      console.error("[whatsapp] durable event queue could not be drained");
    }
    return processed;
  }));
  return results.reduce((total, count) => total + count, 0);
}
