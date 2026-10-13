// Chat handlers for the WhatsApp bot (Phase 2 edit by chat, Phase 3 onboarding). Server only.
import type { SupabaseClient } from "@supabase/supabase-js";

import type { WaConfig } from "./cloudApi";
import type { ChatHandlers } from "./inbound";

export function chatHandlers(_db: SupabaseClient, _cfg: WaConfig): ChatHandlers {
  return {};
}
