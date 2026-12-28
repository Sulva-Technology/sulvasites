// Keeps the requests "Ask AI" could not handle (table ai_unmet_requests, migration 049). Best effort: a
// missing table or a failed write never touches the owner's answer. Server only.
import type { SupabaseClient } from "@supabase/supabase-js";

import { scrubRequest, type UnmetRequest } from "./unmet";

/** How long a request is kept. */
export const UNMET_KEEP_DAYS = 180;

export async function logUnmet(db: SupabaseClient, siteId: string, channel: "dashboard" | "whatsapp", unmet: UnmetRequest | null): Promise<void> {
  if (!unmet) return;
  try {
    const { error } = await db.from("ai_unmet_requests").insert({ site_id: siteId, channel, reason: unmet.reason, request: unmet.request, reply: unmet.reply });
    if (error) console.error("unmet request not logged (run migration 049_ai_unmet_requests.sql):", error.code);
  } catch {
    console.error("unmet request not logged");
  }
}

/** A turn that failed outright. */
export function failedRequest(lastMessage: string): UnmetRequest | null {
  const request = scrubRequest(lastMessage);
  return request ? { reason: "error", request, reply: "" } : null;
}

export async function purgeUnmet(db: SupabaseClient): Promise<void> {
  const cutoff = new Date(Date.now() - UNMET_KEEP_DAYS * 86_400_000).toISOString();
  const { error } = await db.from("ai_unmet_requests").delete().lt("created_at", cutoff);
  if (error) console.error("[assistant] unmet request clean-up failed", error.code);
}
