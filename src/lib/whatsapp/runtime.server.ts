// Wires env + Supabase into the pure WhatsApp modules. Server only.
import type { SupabaseClient } from "@supabase/supabase-js";

import type { SubLike } from "../billing/planFeatures";
import { sendButtons, sendTemplate, sendText, waConfigFromEnv, type WaConfig } from "./cloudApi";
import type { ChatHandlers, InboundDeps } from "./inbound";
import { sendInboxAlerts, type AlertOutcome, type InboxAlert } from "./sendAlerts";
import { supabaseWaStore } from "./store.server";

export function waConfig(): WaConfig {
  return waConfigFromEnv(process.env);
}

export function platformOrigin(): string {
  return (process.env.NEXT_PUBLIC_SITE_ORIGIN?.trim() || "https://sulvasites.sulvatech.com").replace(/\/+$/, "");
}

export function inboundDeps(db: SupabaseClient, chat?: ChatHandlers, cfg: WaConfig = waConfig()): InboundDeps {
  return {
    store: supabaseWaStore(db),
    sendText: (to, body) => sendText(cfg, to, body),
    mock: cfg.mode === "mock",
    pepper: cfg.pepper,
    origin: platformOrigin(),
    now: () => Date.now(),
    chat,
  };
}

/** Outbound helpers for chat handlers (Phase 2/3): send and log in one call. */
export function waSender(db: SupabaseClient, cfg: WaConfig = waConfig()) {
  const store = supabaseWaStore(db);
  const mock = cfg.mode === "mock";
  return {
    async text(to: string, body: string, kind: string, meta: { userId?: string | null; siteId?: string | null } = {}) {
      const result = await sendText(cfg, to, body);
      await store.logOutbound({ phone: to, kind, body, result, mock, ...meta });
      return result;
    },
    async buttons(
      to: string,
      body: string,
      buttons: { id: string; title: string }[],
      kind: string,
      meta: { userId?: string | null; siteId?: string | null } = {},
    ) {
      const result = await sendButtons(cfg, to, body, buttons);
      await store.logOutbound({ phone: to, kind, body, result, mock, ...meta });
      return result;
    },
  };
}

/** Best effort: alerts for a freshly stored inbox message. Never throws. */
export async function alertSiteMembers(
  db: SupabaseClient,
  input: { siteId: string; siteName: string; sub: SubLike; message: InboxAlert["message"] },
): Promise<AlertOutcome> {
  const cfg = waConfig();
  return sendInboxAlerts(input, {
    store: supabaseWaStore(db),
    sendTemplate: (to, t) => sendTemplate(cfg, to, t),
    sendText: (to, body) => sendText(cfg, to, body),
    mock: cfg.mode === "mock",
    now: () => Date.now(),
  });
}
