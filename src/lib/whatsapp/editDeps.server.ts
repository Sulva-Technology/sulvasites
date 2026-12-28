// Server implementation of the edit-by-chat dependencies: Ask AI turns, quota, apply/undo with the
// service role, photo storage and voice transcription. Server only.
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

import { ATTACHMENT_BUCKET, ATTACHMENT_MAX_BYTES, ATTACHMENT_TYPES, attachmentFolder } from "@/lib/ai/agent/attachments";
import { runAssistantTurn } from "@/lib/ai/agent/run.server";
import { applyAssistantActionWith, undoAssistantActionWith } from "@/lib/ai/assistantApplyCore";
import { loadAssistantSite, siteReads } from "@/lib/ai/assistantContext.server";
import { finishAssistantTurn, releaseAssistantTurn, reserveAssistantTurn } from "@/lib/ai/assistantQuota.server";
import { monthlyLimitFor, usageFeatureFor } from "@/lib/ai/siteAssistant";
import { unmetRequest } from "@/lib/ai/unmet";
import { failedRequest, logUnmet } from "@/lib/ai/unmet.server";
import { effectiveAiLimit } from "@/lib/billing/planFeatures";
import { upgradeNudge } from "@/lib/billing/upgradeNudge";
import { loadSubscription } from "@/lib/billing/subscriptions.server";
import { checkWindow, type Bucket } from "@/lib/shop/rateWindow";

import { downloadMedia, type WaConfig } from "./cloudApi";
import type { EditDeps } from "./editChat";
import { platformOrigin, waSender } from "./runtime.server";
import { supabaseWaStore } from "./store.server";
import { MAX_VOICE_BYTES, transcribeAudio } from "./transcribe";

const bursts = new Map<string, Bucket>();
/** At most this many chat turns per phone per minute (each one can cost an AI call). */
const BURST_LIMIT = 6;
/** The webhook work runs in after(); keep the AI turn well inside the 60 s function limit. */
const TURN_BUDGET_MS = 45_000;

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export function editDeps(db: SupabaseClient, cfg: WaConfig): EditDeps {
  const store = supabaseWaStore(db);
  const send = waSender(db, cfg);
  return {
    now: () => Date.now(),
    origin: platformOrigin(),
    sendText: (to, body, kind, meta) => send.text(to, body, kind, meta),
    sendButtons: (to, body, buttons, kind, meta) => send.buttons(to, body, buttons, kind, meta),
    sendList: (to, body, button, rows, kind, meta) => send.list(to, body, button, rows, kind, meta),
    getConversation: (phone) => store.getConversation(phone),
    saveConversation: (phone, c) => store.saveConversation(phone, c),
    createAction: (a) => store.createAction(a),
    getAction: (id) => store.getPendingAction(id),
    transitionAction: (id, from, to, payload) => store.transitionAction(id, from, to, payload),
    lastApplied: (phone) => store.lastApplied(phone),
    memberRole: (userId, siteId) => store.memberRole(userId, siteId),

    async quota(siteId, userId) {
      try {
        const sub = await loadSubscription(db, siteId, { requireReadable: true });
        const limit = effectiveAiLimit("owner", sub, monthlyLimitFor("owner", process.env));
        const reserved = await reserveAssistantTurn(db, siteId, userId, limit);
        if (reserved.id !== null) return { ok: true, reservation: reserved.id };
        if (reserved.reason === "edits") {
          const nudge = upgradeNudge(sub, "ai");
          return { ok: false, message: `You've used all your AI edits this month. ${nudge ? `${nudge} Upgrade at ${platformOrigin()}/dashboard/${siteId}/billing or wait` : "Wait"} for the reset on the 1st.` };
        }
        if (reserved.reason === "chat") return { ok: false, message: "You've reached this month's limit for AI chat. It resets on the 1st." };
        return { ok: false, message: "Another AI request is using the remaining allowance. Try again shortly." };
      } catch {
        return { ok: false, message: "I couldn't check your AI allowance. Please try again shortly." };
      }
    },

    async runTurn({ siteId, messages, attachments }) {
      const startedAt = Date.now();
      const snapshot = await loadAssistantSite(siteId);
      if (!snapshot) throw new Error("Site not found");
      // Visitor numbers need the owner's own session (insights_overview checks auth.uid()), so over
      // WhatsApp the assistant says they're unavailable and points to the dashboard.
      const asked = messages[messages.length - 1]?.content ?? "";
      const { meta, ...result } = await runAssistantTurn({
        snapshot,
        messages,
        attachments,
        readEnv: { ...siteReads(siteId), snapshot, traffic: async () => null },
        deadline: startedAt + TURN_BUDGET_MS,
      }).catch(async (e) => {
        await logUnmet(db, siteId, "whatsapp", failedRequest(asked));
        throw e;
      });
      await logUnmet(db, siteId, "whatsapp", unmetRequest(result, asked, meta.refusal));
      console.info(`[whatsapp] assistant turn: ${meta.path} via ${meta.provider ?? "?"}:${meta.model ?? "?"}, ${result.actions.length} proposal(s)`);
      return result;
    },

    async recordUsage(siteId, _userId, result, reservation) {
      if (!reservation) throw new Error("No assistant quota reservation");
      await finishAssistantTurn(db, siteId, reservation, usageFeatureFor(result));
    },
    releaseQuota: (siteId, reservation) => releaseAssistantTurn(db, siteId, reservation).catch(() => console.error("[whatsapp] assistant quota release failed")),

    apply: (siteId, action) => applyAssistantActionWith(db, siteId, action),
    undo: (siteId, undo) => undoAssistantActionWith(db, siteId, undo),

    async storeImage(siteId, ev) {
      const file = await downloadMedia(cfg, ev.mediaId, ATTACHMENT_MAX_BYTES);
      if (!file.ok) return { error: file.message };
      const mime = file.mime.split(";")[0]!.trim().toLowerCase();
      if (!ATTACHMENT_TYPES.includes(mime)) return { error: "Unsupported image type" };
      const path = `${attachmentFolder(siteId)}wa-${randomUUID()}.${EXT[mime] ?? "jpg"}`;
      const { error } = await db.storage.from(ATTACHMENT_BUCKET).upload(path, file.bytes, { contentType: mime, upsert: false });
      if (error) return { error: error.message };
      return { url: db.storage.from(ATTACHMENT_BUCKET).getPublicUrl(path).data.publicUrl };
    },

    async transcribe(ev) {
      const file = await downloadMedia(cfg, ev.mediaId, MAX_VOICE_BYTES);
      if (!file.ok) return { error: file.message };
      return transcribeAudio(file.bytes, file.mime);
    },

    allowBurst: (phone) => checkWindow(bursts, `wa-edit:${phone}`, BURST_LIMIT, 60_000, Date.now()) === null,
  };
}
