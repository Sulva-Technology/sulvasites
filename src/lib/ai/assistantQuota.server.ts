import type { SupabaseClient } from "@supabase/supabase-js";
import { chatAllowanceFor } from "@/lib/ai/siteAssistant";

type Reservation = { id: string; used: number } | { id: null; used: number; reason: "edits" | "chat" | "busy" };

export async function reserveAssistantTurn(db: SupabaseClient, siteId: string, userId: string, limit: number | null): Promise<Reservation> {
  const reserved = await db.rpc("reserve_assistant_turn", {
    p_site: siteId, p_user: userId, p_limit: limit, p_chat_limit: chatAllowanceFor(limit),
  });
  if (reserved.error || !reserved.data) throw new Error("Could not check your AI allowance. Please try again.");
  return reserved.data as Reservation;
}

export async function finishAssistantTurn(db: SupabaseClient, siteId: string, reservation: string, feature: string): Promise<number> {
  const result = await db.rpc("finish_assistant_turn", { p_site: siteId, p_reservation: reservation, p_feature: feature });
  if (result.error || typeof result.data !== "number") throw new Error("Could not save AI usage. Please try again.");
  return result.data;
}

export async function releaseAssistantTurn(db: SupabaseClient, siteId: string, reservation: string): Promise<void> {
  const released = await db.from("ai_usage_reservations").delete().eq("id", reservation).eq("site_id", siteId);
  if (released.error) console.error("[assistant] could not release quota reservation", released.error.code);
}
