import { NextResponse } from "next/server";

import { isCategory, isCity } from "@/lib/marketplace/places";
import { loadOverview, loadSellers, verifySeller } from "@/lib/marketplace/marketplace.server";
import { isUuid } from "@/lib/siteAccess";
import { supabaseService } from "@/lib/supabase/admin.server";
import { requireAdmin } from "@/lib/supabase/requireAdmin.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Super admins only. ?sellers=waiting|verified&page=0 lists businesses; without it, the overview numbers. */
export async function GET(req: Request) {
  const auth = await requireAdmin(req, { superOnly: true });
  if (!auth.ok) return auth.response;
  const params = new URL(req.url).searchParams;
  const which = params.get("sellers");
  if (which === null) {
    const res = await loadOverview(supabaseService());
    return res.ok ? json(res.overview) : json({ error: res.error }, res.status);
  }
  const page = Number(params.get("page") ?? 0);
  if ((which !== "waiting" && which !== "verified") || !Number.isInteger(page) || page < 0 || page > 10_000) return json({ error: "Invalid request." }, 400);
  const res = await loadSellers(supabaseService(), which, page);
  return res.ok ? json({ sellers: res.sellers, total: res.total }) : json({ error: res.error }, res.status);
}

/** Records that a business was checked, or takes the check back. */
export async function POST(req: Request) {
  const auth = await requireAdmin(req, { superOnly: true });
  if (!auth.ok) return auth.response;
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b || !isUuid(b.siteId) || typeof b.ok !== "boolean" || typeof b.name !== "string" || !isCity(b.city) || !isCategory(b.category)) {
    return json({ error: "Invalid request." }, 400);
  }
  const res = await verifySeller(supabaseService(), auth.userId, { siteId: b.siteId, ok: b.ok, name: b.name, city: b.city, category: b.category });
  return res.ok ? json({ ok: true }) : json({ error: res.error }, res.status);
}
