import { NextResponse } from "next/server";

import { supabaseService } from "@/lib/supabase/admin.server";
import { requireAdmin } from "@/lib/supabase/requireAdmin.server";
import { maskPhone } from "@/lib/whatsapp/phone";
import { waConfig } from "@/lib/whatsapp/runtime.server";
import { buildScorecard, PAID_STATUSES } from "@/lib/whatsapp/scorecard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const WEEK_MS = 7 * 24 * 60 * 60_000;
const HANDOFF_PAGE_SIZE = 15;
/** Business-initiated templates (billed by Meta). */
const PAID_KINDS = ["alert", "trial_nudge"];

/** Super admins: this week's scorecard and the open handoff queue with each chat's recent messages. */
export async function GET(req: Request) {
  const auth = await requireAdmin(req, { superOnly: true });
  if (!auth.ok) return auth.response;
  const page = Number(new URL(req.url).searchParams.get("page") ?? 0);
  if (!Number.isSafeInteger(page) || page < 0 || page > 1_000_000) return json({ error: "Invalid handoff page." }, 400);
  const db = supabaseService();
  const since = new Date(Date.now() - WEEK_MS).toISOString();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type Q = any;
  const count = async (table: string, f: (q: Q) => Q): Promise<number> => {
    const { count: n, error } = (await f(db.from(table).select("id", { count: "exact", head: true }))) as { count: number | null; error: { message: string } | null };
    if (error) throw new Error(error.message);
    return n ?? 0;
  };
  try {
    const [linked, inbound, alertsSent, alertsDelivered, proposed, approved, undone, paid, handoffs, subs, eventReview] = await Promise.all([
      db.from("wa_contacts").select("user_id", { count: "exact", head: true }).eq("opted_out", false),
      count("wa_messages", (q) => q.eq("direction", "in").gte("created_at", since)),
      count("wa_messages", (q) => q.eq("direction", "out").eq("kind", "alert").gte("created_at", since)),
      count("wa_messages", (q) => q.eq("direction", "out").eq("kind", "alert").in("status", ["delivered", "read"]).gte("created_at", since)),
      count("wa_pending_actions", (q) => q.eq("kind", "edit").gte("created_at", since)),
      count("wa_pending_actions", (q) => q.eq("kind", "edit").in("status", ["done", "undoing", "undone"]).gte("created_at", since)),
      count("wa_pending_actions", (q) => q.eq("kind", "edit").eq("status", "undone").gte("created_at", since)),
      count("wa_messages", (q) => q.eq("direction", "out").in("kind", PAID_KINDS).neq("status", "failed").gte("created_at", since)),
      db.from("wa_handoffs").select("id, phone_e164, user_id, site_id, reason, note, created_at", { count: "exact" })
        .eq("status", "open").order("created_at", { ascending: true }).order("id")
        .range(page * HANDOFF_PAGE_SIZE, (page + 1) * HANDOFF_PAGE_SIZE - 1),
      db.from("sites").select("created_via, site_subscriptions(status)").in("created_via", ["whatsapp", "dashboard"]).limit(5000),
      db.from("wa_event_queue").select("id, finished_at, phone_e164", { count: "exact" }).eq("status", "review")
        .order("finished_at", { ascending: false }).limit(20),
    ]);
    if (linked.error) throw new Error(linked.error.message);
    if (handoffs.error) throw new Error(handoffs.error.message);

    const tally = { whatsapp: { total: 0, paid: 0 }, dashboard: { total: 0, paid: 0 } };
    for (const s of (subs.data ?? []) as Array<{ created_via: "whatsapp" | "dashboard"; site_subscriptions: { status: string } | { status: string }[] | null }>) {
      const sub = Array.isArray(s.site_subscriptions) ? s.site_subscriptions[0] : s.site_subscriptions;
      if (!sub || sub.status === "manual") continue;
      tally[s.created_via].total++;
      if (PAID_STATUSES.includes(sub.status)) tally[s.created_via].paid++;
    }

    const queue = await Promise.all(
      (handoffs.data ?? []).map(async (h) => {
        const { data: msgs } = await db
          .from("wa_messages")
          .select("direction, kind, body, status, created_at")
          .eq("phone_e164", h.phone_e164)
          .order("created_at", { ascending: false })
          .limit(20);
        const lastIn = (msgs ?? []).find((m) => m.direction === "in")?.created_at as string | undefined;
        return {
          id: h.id,
          phone: h.phone_e164,
          masked: maskPhone(h.phone_e164 as string),
          reason: h.reason,
          note: h.note,
          siteId: h.site_id,
          createdAt: h.created_at,
          // Free-form replies only reach people who wrote to us in the last 24 hours.
          canReply: lastIn ? Date.now() - Date.parse(lastIn) < 24 * 60 * 60_000 : false,
          messages: (msgs ?? []).reverse(),
        };
      }),
    );

    const cost = Number(process.env.WA_TEMPLATE_COST_NGN);
    return json({
      mode: waConfig().mode,
      scorecard: buildScorecard({
        linkedOwners: linked.count ?? 0,
        inboundMessages: inbound,
        alertsSent,
        alertsDelivered,
        editsProposed: proposed,
        editsApproved: approved,
        editsUndone: undone,
        paidTemplates: paid,
        templateCostNgn: Number.isFinite(cost) && cost > 0 ? cost : 0,
        whatsappSites: tally.whatsapp,
        dashboardSites: tally.dashboard,
        openHandoffs: handoffs.count ?? 0,
      }),
      handoffs: queue,
      handoffTotal: handoffs.count ?? 0,
      handoffsHasNext: (page + 1) * HANDOFF_PAGE_SIZE < (handoffs.count ?? 0),
      eventReview: eventReview.error ? null : {
        count: eventReview.count ?? 0,
        items: (eventReview.data ?? []).map((item) => ({
          id: item.id, time: item.finished_at, phone: item.phone_e164 ? maskPhone(item.phone_e164 as string) : null,
        })),
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "error";
    if (/wa_|created_via/.test(msg) && /does not exist|schema cache|column/.test(msg)) {
      return json({ error: "Run migrations 021 and 022 to turn on the WhatsApp bot." }, 503);
    }
    console.error("[whatsapp] admin overview failed", msg);
    return json({ error: "Could not load WhatsApp data." }, 500);
  }
}
