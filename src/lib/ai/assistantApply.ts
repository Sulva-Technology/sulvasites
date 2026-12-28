// Applies (and undoes) an approved "Ask AI" proposal from the browser, under the signed-in user's
// own permissions (RLS). The logic lives in assistantApplyCore.ts, shared with the WhatsApp bot.
import type { AssistantAction } from "./siteAssistant";
import { getAuthenticatedClient } from "@/lib/supabase/browser";
import { notifySearchEngines } from "@/lib/search/notifyClient";

import {
  applyAssistantActionWith,
  undoAssistantActionWith,
  type ApplyOptions,
  type ApplyResult,
  type SaveColors,
  type UndoRecord,
  type UndoResult,
} from "./assistantApplyCore";

export type { ApplyOptions, ApplyResult, UndoRecord, UndoResult } from "./assistantApplyCore";

/** Owners cannot write colours from the browser, so the server checks and saves them. */
const saveColors: SaveColors = async (siteId, templateKey, before, after) => {
  const db = await getAuthenticatedClient();
  const { data } = await db.auth.getSession();
  const res = await fetch(`/api/sites/${encodeURIComponent(siteId)}/colors`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` },
    body: JSON.stringify({ templateKey, before, after }),
  });
  if (res.ok) return null;
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  return body?.error ?? "Your colours could not be saved. Please try again.";
};

export async function applyAssistantAction(siteId: string, action: AssistantAction, opts: ApplyOptions = {}): Promise<ApplyResult> {
  const done = await applyAssistantActionWith(await getAuthenticatedClient(), siteId, action, { ...opts, saveColors });
  if (done.ok && (action.type === "set_page_status" || action.type === "set_post_status") && action.publish) notifySearchEngines(siteId);
  return done;
}

/** Reverses an applied proposal, but only if nobody has changed that content since. */
export async function undoAssistantAction(siteId: string, undo: UndoRecord): Promise<UndoResult> {
  return undoAssistantActionWith(await getAuthenticatedClient(), siteId, undo, { saveColors });
}
