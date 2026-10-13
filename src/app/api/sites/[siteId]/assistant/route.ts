import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

import { parseOverview, type Overview } from "@/lib/insights/overview";
import { cleanAttachments } from "@/lib/ai/agent/attachments";
import { AssistantOutputError, runAssistantTurn } from "@/lib/ai/agent/run.server";
import { aiErrorResponse } from "@/lib/ai/http.server";
import { loadBlog, loadShop, loadSnapshot, usedThisMonth } from "@/lib/ai/assistantContext.server";
import {
  USAGE_CHAT,
  USAGE_COUNTED,
  chatAllowanceFor,
  monthlyLimitFor,
  normalizeAssistantMessages,
  usageFeatureFor,
} from "@/lib/ai/siteAssistant";
import { effectiveAiLimit } from "@/lib/billing/planFeatures";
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

  const limit = effectiveAiLimit(auth.role, await loadSubscription(supabaseService(), siteId), monthlyLimitFor(auth.role, process.env));
  const used = await usedThisMonth(siteId);
  if (limit !== null && used !== null && used >= limit) {
    return json(
      {
        error: `You've used all ${limit} AI requests for this month. Your allowance resets on the 1st — or upgrade your plan in Billing.`,
        usage: { used, limit } satisfies Usage,
      },
      429,
    );
  }
  const chatLimit = chatAllowanceFor(limit);
  if (chatLimit !== null) {
    const chats = await usedThisMonth(siteId, USAGE_CHAT);
    if (chats !== null && chats >= chatLimit) {
      return json({ error: "You've reached this month's limit for AI chat. It resets on the 1st.", usage: { used: used ?? 0, limit } }, 429);
    }
  }

  try {
    const [snapshot, shop] = await Promise.all([loadSnapshot(siteId), loadShop(siteId)]);
    if (!snapshot) return json({ error: "Site not found." }, 404);
    snapshot.shop = shop;
    snapshot.blog = await loadBlog(siteId, snapshot.templateKey);

    // The whole request must end inside maxDuration: the model gets most of it, photo search the rest.
    const { meta, ...result } = await runAssistantTurn({
      snapshot,
      messages,
      focusPage,
      attachments,
      readEnv: { snapshot, traffic: (days) => loadTraffic(req, siteId, days) },
      deadline: startedAt + 55_000,
    });
    console.info(`assistant turn: ${meta.path}${meta.fellBack ? " (fell back)" : ""} via ${meta.provider ?? "?"}:${meta.model ?? "?"}, ${result.actions.length} proposal(s)`);

    // Only an answer that proposes a change uses up the allowance; advice and "I didn't get that" are free.
    const feature = usageFeatureFor(result);
    const { error: logError } = await supabaseService()
      .from("ai_usage")
      .insert({ site_id: siteId, user_id: auth.userId, feature });
    if (logError) console.error("ai_usage insert failed:", logError.message);

    const usedNow = (used ?? 0) + (feature === USAGE_COUNTED ? 1 : 0);
    return json({ ...result, usage: { used: usedNow, limit } satisfies Usage });
  } catch (e) {
    if (e instanceof AssistantOutputError) return json({ error: "The AI gave a muddled answer. Please send your message again." }, 422);
    return aiErrorResponse(e);
  }
}
