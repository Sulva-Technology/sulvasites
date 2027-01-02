import { NextResponse } from "next/server";

import { readTicketCode } from "@/lib/shop/tickets";
import { checkIn, guestList, TicketsNotReadyError } from "@/lib/shop/tickets.server";
import { supabaseService } from "@/lib/supabase/admin.server";
import { rateLimit } from "@/lib/supabase/requireAdmin.server";
import { requireSiteRole } from "@/lib/supabase/requireSiteRole.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ siteId: string }> };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

function failed(err: unknown, siteId: string) {
  if (err instanceof TicketsNotReadyError) {
    return json({ error: "Door check-in isn't switched on yet. Ask Sulva Sites to turn it on. Until then, find guests by their reference under Orders." }, 503);
  }
  console.error("[tickets] door request failed", { siteId });
  return json({ error: "That didn't work. Check your connection and try again." }, 500);
}

/** The guest list. Staff may see it: they work the door. */
export async function GET(req: Request, ctx: Ctx) {
  const { siteId } = await ctx.params;
  const actor = await requireSiteRole(req, siteId, ["owner", "staff", "admin"]);
  if (!actor.ok) return actor.response;
  try {
    return json({ guests: await guestList(supabaseService(), siteId) });
  } catch (err) {
    return failed(err, siteId);
  }
}

/** { code, event?, undo? }: lets one guest in, or takes that back. */
export async function POST(req: Request, ctx: Ctx) {
  const { siteId } = await ctx.params;
  const actor = await requireSiteRole(req, siteId, ["owner", "staff", "admin"]);
  if (!actor.ok) return actor.response;
  // Fast enough for a busy door, far too slow to guess codes.
  const limited = rateLimit(`door:${actor.userId}`, { limit: 120, windowMs: 60_000 });
  if (limited) return limited;
  const body = (await req.json().catch(() => null)) as { code?: unknown; event?: unknown; undo?: unknown } | null;
  const code = typeof body?.code === "string" ? readTicketCode(body.code.slice(0, 500)) : null;
  if (!code) return json({ result: "not_found" });
  try {
    return json(await checkIn(supabaseService(), {
      siteId, code, by: actor.userId, event: typeof body?.event === "string" && body.event ? body.event : null, undo: body?.undo === true,
    }));
  } catch (err) {
    return failed(err, siteId);
  }
}
