import { NextResponse } from "next/server";

import { supabaseService } from "@/lib/supabase/admin.server";
import { requireAdmin } from "@/lib/supabase/requireAdmin.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DAY = 86_400_000;
const LIMIT = 200;

/** What owners asked "Ask AI" for in one week that it could not do. `week` 0 is the last seven days. */
export async function GET(req: Request) {
  const auth = await requireAdmin(req, { superOnly: true });
  if (!auth.ok) return auth.response;
  const week = Number(new URL(req.url).searchParams.get("week") ?? 0);
  if (!Number.isSafeInteger(week) || week < 0 || week > 26) return NextResponse.json({ error: "Invalid week." }, { status: 400 });
  const to = new Date(Date.now() - week * 7 * DAY);
  const from = new Date(to.getTime() - 7 * DAY);
  const { data, error, count } = await supabaseService()
    .from("ai_unmet_requests")
    .select("id, channel, reason, request, reply, created_at, sites(name, slug)", { count: "exact" })
    .gte("created_at", from.toISOString()).lt("created_at", to.toISOString())
    .order("created_at", { ascending: false }).limit(LIMIT);
  const headers = { "Cache-Control": "no-store" };
  if (error) {
    // 42P01 / PGRST205: the table is not there yet.
    if (error.code === "42P01" || error.code === "PGRST205") return NextResponse.json({ ready: false, requests: [], total: 0 }, { headers });
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ready: true, requests: data ?? [], total: count ?? 0, from: from.toISOString(), to: to.toISOString() }, { headers });
}
