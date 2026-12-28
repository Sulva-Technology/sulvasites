import { createClient } from "@supabase/supabase-js";
import { NextResponse, after } from "next/server";

import { parseOverview, type Overview } from "@/lib/insights/overview";
import { cleanAttachments } from "@/lib/ai/agent/attachments";
import { AssistantOutputError, runAssistantTurn } from "@/lib/ai/agent/run.server";
import { aiErrorResponse } from "@/lib/ai/http.server";
import { loadAssistantSite, siteReads, usedThisMonth } from "@/lib/ai/assistantContext.server";
import { finishAssistantTurn, releaseAssistantTurn, reserveAssistantTurn } from "@/lib/ai/assistantQuota.server";
import {
  monthlyLimitFor,
  normalizeAssistantMessages,
  usageFeatureFor,
} from "@/lib/ai/siteAssistant";
import { unmetRequest } from "@/lib/ai/unmet";
import { failedRequest, logUnmet } from "@/lib/ai/unmet.server";
import { effectiveAiLimit, insightsIncluded } from "@/lib/billing/planFeatures";
import { loadSubscription } from "@/lib/billing/subscriptions.server";
import { supabaseService } from "@/lib/supabase/admin.server";
import { rateLimit } from "@/lib/supabase/requireAdmin.server";
import { requireSiteRole } from "@/lib/supabase/requireSiteRole.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Ctx = { params: Promise<{ siteId: string }> };
type Usage = { used: number; limit: number | null };


function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

/**
 * Visitor numbers for the last `days` days, read with the caller's own session so insights_overview
 * applies its owner/admin check. Null when insights are unavailable (e.g. migration 011 not run); the
 * assistant then says so instead of guessing.
 */
async function loadTraffic(req: Request, siteId: string, days: number): Promise<Overview | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const token = (req.headers.get("authorization") ?? "").replace(/^bearer\s+/i, "").trim();
  if (!url || !anonKey || !token) return null;
  try {
    const db = createClient(url, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data, error } = await db.rpc("insights_overview", { p_site: siteId, p_days: days });
    if (error) {
      console.error("insights_overview failed for the assistant:", error.message);
      return null;
    }
    return parseOverview(data);
  } catch (e) {
    console.error("insights_overview failed for the assistant:", e instanceof Error ? e.message : e);
    return null;
  }
}

/** GET: this month's usage, so the panel can show the allowance before the first question. */
export async function GET(req: Request, ctx: Ctx) {
  const { siteId } = await ctx.params;
  const auth = await requireSiteRole(req, siteId, ["owner", "admin"]);
  if (!auth.ok) return auth.response;
  const limit = effectiveAiLimit(auth.role, await loadSubscription(supabaseService(), siteId), monthlyLimitFor(auth.role, process.env));
  const used = await usedThisMonth(siteId);
  return json({ usage: { used: used ?? 0, limit } satisfies Usage });
}

/**
 * POST: one assistant turn. Returns a reply plus proposed edits; nothing is written to the site
 * here. The owner applies the edits they approve from the browser, under their own permissions.
 */
export async function POST(req: Request, ctx: Ctx) {
  const startedAt = Date.now();
  const { siteId } = await ctx.params;
  const auth = await requireSiteRole(req, siteId, ["owner", "admin"]);
  if (!auth.ok) return auth.response;

  const limited = rateLimit(`ai-site-assistant:${auth.userId}`, { limit: 20, windowMs: 10 * 60 * 1000 });
  if (limited) return limited;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body." }, 400);
  }
  const b = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const messages = normalizeAssistantMessages(b.messages);
  if (messages.length === 0 || messages[messages.length - 1]!.role !== "user") {
    return json({ error: "Send a message first." }, 400);
  }
  const focusPage = typeof b.focusPage === "string" ? b.focusPage.slice(0, 80) : undefined;
  const attachments = cleanAttachments(b.attachments, siteId, process.env.NEXT_PUBLIC_SUPABASE_URL);

  const db = supabaseService();
  let reservation: string | null = null;
  try {
    const sub = await loadSubscription(db, siteId, { requireReadable: true });
    const limit = effectiveAiLimit(auth.role, sub, monthlyLimitFor(auth.role, process.env));
    const seesInsights = auth.role === "admin" || insightsIncluded(sub);
    const reserved = await reserveAssistantTurn(db, siteId, auth.userId, limit);
    if (reserved.id === null) {
      const hint = reserved.reason === "edits" ? "You've used this month's AI edit allowance. It resets on the 1st."
        : reserved.reason === "chat" ? "You've reached this month's AI chat allowance. It resets on the 1st."
          : "Another AI request is using the remaining allowance. Try again shortly.";
      return json({ error: hint, usage: { used: reserved.used, limit } satisfies Usage }, 429);
    }
    reservation = reserved.id;
    const snapshot = await loadAssistantSite(siteId);
    if (!snapshot) return json({ error: "Site not found." }, 404);

    // The whole request must end inside maxDuration: the model gets most of it, photo search the rest.
    const { meta, ...result } = await runAssistantTurn({
      snapshot,
      messages,
      focusPage,
      attachments,
      readEnv: { ...siteReads(siteId), snapshot, traffic: async (days) => (seesInsights ? loadTraffic(req, siteId, days) : "not-in-plan") },
      deadline: startedAt + 55_000,
    });
    console.info(`assistant turn: ${meta.path}${meta.fellBack ? " (fell back)" : ""} via ${meta.provider ?? "?"}:${meta.model ?? "?"}, ${result.actions.length} proposal(s)`);

    const asked = messages[messages.length - 1]!.content;
    after(() => logUnmet(db, siteId, "dashboard", unmetRequest(result, asked, meta.refusal)));

    const usedNow = await finishAssistantTurn(db, siteId, reservation, usageFeatureFor(result));
    reservation = null;
    return json({ ...result, usage: { used: usedNow, limit } satisfies Usage });
  } catch (e) {
    after(() => logUnmet(db, siteId, "dashboard", failedRequest(messages[messages.length - 1]!.content)));
    if (e instanceof AssistantOutputError) return json({ error: "The AI gave a muddled answer. Please send your message again." }, 422);
    return aiErrorResponse(e);
  } finally {
    if (reservation) await releaseAssistantTurn(db, siteId, reservation).catch(() => console.error("[assistant] release failed"));
  }
}
