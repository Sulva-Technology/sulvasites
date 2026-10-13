// Chat handlers for the WhatsApp bot: edit by chat (Phase 2), onboarding and human handoff (Phase 3).
// While a handoff is open the bot stays quiet so a person can reply from /admin/whatsapp. Server only.
import type { SupabaseClient } from "@supabase/supabase-js";

import type { WaConfig } from "./cloudApi";
import { handleOwnerButton, handleOwnerMedia, handleOwnerText } from "./editChat";
import { editDeps } from "./editDeps.server";
import type { ChatHandlers } from "./inbound";
import { handleOnboardButton, handleUnknown, isOnboardButton } from "./onboarding";
import { onboardDeps, openHandoff } from "./onboardDeps.server";
import { waSender } from "./runtime.server";
import type { InboundEvent } from "./webhookPayload";

const AGENT = /^(agent|human|person|support|talk to (a )?(person|human|someone))$/i;

export const HANDOFF_COPY = {
  opened: "Thanks! A person from Sulva Sites will reply here shortly. Send BOT any time to go back to me.",
  back: "I'm back 🤖 How can I help with your website?",
};

export function chatHandlers(db: SupabaseClient, cfg: WaConfig): ChatHandlers {
  const edit = editDeps(db, cfg);
  const onboard = onboardDeps(db, cfg);
  const send = waSender(db, cfg);

  /** True when a person has this chat: "BOT" hands it back, anything else waits for them. */
  async function heldByPerson(ev: InboundEvent, userId: string | null): Promise<boolean> {
    const { data, error } = await db.from("wa_handoffs").select("id").eq("phone_e164", ev.from).eq("status", "open").limit(1).maybeSingle();
    if (error || !data) return false;
    if (ev.type === "text" && ev.text.trim().toUpperCase() === "BOT") {
      await db.from("wa_handoffs").update({ status: "closed", closed_at: new Date().toISOString() }).eq("id", data.id);
      await send.text(ev.from, HANDOFF_COPY.back, "handoff_closed", { userId });
      return true;
    }
    return true;
  }

  async function toPerson(phone: string, userId: string | null, note: string): Promise<boolean> {
    await openHandoff(db, { phone, userId, reason: "requested", note });
    await send.text(phone, HANDOFF_COPY.opened, "handoff", { userId });
    return true;
  }

  return {
    async text(ev, ctx) {
      if (await heldByPerson(ev, ctx.contact.userId)) return true;
      if (AGENT.test(ev.text.trim())) return toPerson(ev.from, ctx.contact.userId, "Owner asked for a person");
      // Typing "publish" after a WhatsApp-built site is ready works like tapping the Publish button.
      if (/^publish( it| my site| my website)?[.!]?$/i.test(ev.text.trim())) {
        const s = await onboard.loadState(ev.from);
        if (s?.step === "review" && s.siteId) return handleOnboardButton({ ...ev, type: "button", payload: `onb:publish:${s.siteId}` }, onboard);
      }
      return handleOwnerText(ev, ctx, edit);
    },
    async button(ev, ctx) {
      if (ev.payload === "agent") return toPerson(ev.from, ctx.contact.userId, "Owner tapped Talk to a person after AI errors");
      if (isOnboardButton(ev.payload)) return handleOnboardButton(ev, onboard);
      return handleOwnerButton(ev, ctx, edit);
    },
    async media(ev, ctx) {
      if (await heldByPerson(ev, ctx.contact.userId)) return true;
      return handleOwnerMedia(ev, ctx, edit);
    },
    async unknown(ev) {
      if (await heldByPerson(ev, null)) return true;
      return handleUnknown(ev, onboard);
    },
  };
}
