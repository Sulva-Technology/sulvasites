// Wires env + Supabase into the pure WhatsApp modules. Server only.
import type { SupabaseClient } from "@supabase/supabase-js";

import { platformOrigin } from "../billing/email.server";
import type { SubLike } from "../billing/planFeatures";
import { sendButtons, sendList, sendTemplate, sendText, waConfigFromEnv, type ListRow, type WaConfig } from "./cloudApi";
import type { ChatHandlers, InboundDeps } from "./inbound";
import { sendInboxAlerts, type AlertOutcome, type InboxAlert } from "./sendAlerts";
import { supabaseWaStore } from "./store.server";

export function waConfig(): WaConfig {
  return waConfigFromEnv(process.env);
}

export { platformOrigin };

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

/** The log keeps the choices too (ids included), for debugging and the admin test chat. */
function withChoices(body: string, choices: { id: string; title: string }[]): string {
  const tail = `
[${choices.map((c) => `${c.title} = ${c.id}`).join(" | ")}]`;
  return `${body.slice(0, Math.max(0, 500 - tail.length))}${tail}`;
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
      await store.logOutbound({ phone: to, kind, body: withChoices(body, buttons), result, mock, ...meta });
      return result;
    },
    async list(to: string, body: string, button: string, rows: ListRow[], kind: string, meta: { userId?: string | null; siteId?: string | null } = {}) {
      const result = await sendList(cfg, to, body, button, rows);
      await store.logOutbound({ phone: to, kind, body: withChoices(body, rows), result, mock, ...meta });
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
