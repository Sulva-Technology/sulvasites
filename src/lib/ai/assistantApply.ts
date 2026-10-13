// Applies (and undoes) an approved "Ask AI" proposal from the browser, under the signed-in user's
// own permissions (RLS). The logic lives in assistantApplyCore.ts, shared with the WhatsApp bot.
import type { AssistantAction } from "./siteAssistant";
import { getAuthenticatedClient } from "@/lib/supabase/browser";

import {
  applyAssistantActionWith,
  undoAssistantActionWith,
  type ApplyOptions,
  type ApplyResult,
  type UndoRecord,
  type UndoResult,
} from "./assistantApplyCore";

export type { ApplyOptions, ApplyResult, UndoRecord, UndoResult } from "./assistantApplyCore";

export async function applyAssistantAction(siteId: string, action: AssistantAction, opts: ApplyOptions = {}): Promise<ApplyResult> {
  return applyAssistantActionWith(await getAuthenticatedClient(), siteId, action, opts);
}

/** Reverses an applied proposal, but only if nobody has changed that content since. */
export async function undoAssistantAction(siteId: string, undo: UndoRecord): Promise<UndoResult> {
  return undoAssistantActionWith(await getAuthenticatedClient(), siteId, undo);
}
