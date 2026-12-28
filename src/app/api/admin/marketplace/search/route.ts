import { NextResponse } from "next/server";

import { isCategory, isCity } from "@/lib/marketplace/places";
import { searchMarketplace } from "@/lib/marketplace/marketplace.server";
import { supabaseService } from "@/lib/supabase/admin.server";
import { requireAdmin } from "@/lib/supabase/requireAdmin.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** The shopper search, for super admins only until the marketplace opens. */
export async function GET(req: Request) {
  const auth = await requireAdmin(req, { superOnly: true });
  if (!auth.ok) return auth.response;
  const params = new URL(req.url).searchParams;
  const city = params.get("city") || null;
  const category = params.get("category") || null;
  const page = Number(params.get("page") ?? 0);
  if ((city !== null && !isCity(city)) || (category !== null && !isCategory(category)) || !Number.isInteger(page) || page < 0 || page > 1_000) {
    return json({ error: "Invalid search." }, 400);
  }
  const res = await searchMarketplace(supabaseService(), { query: params.get("q") ?? "", city, category, page });
  return res.ok ? json({ results: res.results, total: res.total, city: res.city }) : json({ error: res.error }, res.status);
}
