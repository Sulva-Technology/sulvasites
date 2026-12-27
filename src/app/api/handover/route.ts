import { NextResponse } from "next/server";

import { offerText } from "@/lib/handover/core";
import { acceptHandover, openHandover, siteNameAndUrl } from "@/lib/handover/handover.server";
import { isPromoActive } from "@/lib/marketing/pricing";
import { validateNewPassword } from "@/lib/passwordPolicy";
import { shopRateLimit } from "@/lib/shop/rateLimit";
import { clientIp } from "@/lib/shop/requestIp";
import { isEmailExistsError } from "@/lib/siteAccess";
import { supabaseService } from "@/lib/supabase/admin.server";
import { findUserByEmail } from "@/lib/supabase/requireSiteRole.server";
import { requireUser } from "@/lib/supabase/requireUser.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * The client's side of "Send to client". The emailed token is the credential for every action:
 *   look   : what the link offers
 *   signup : creates the account. The token only ever went to that inbox, so the email counts as confirmed.
 *   accept : the signed-in client becomes the owner (the database checks that their email matches)
 */
export async function POST(req: Request) {
  const limited = await shopRateLimit(`handover-ip:${clientIp(req)}`, 30, 10 * 60_000);
  if (limited) return limited;
  const body = (await req.json().catch(() => null)) as { action?: unknown; token?: unknown; password?: unknown; name?: unknown } | null;
  try {
    const db = supabaseService();

    if (body?.action === "accept") {
      const auth = await requireUser(req);
      if (!auth.ok) return auth.response;
      if (typeof body.token !== "string") return json({ error: "This link is not valid." }, 404);
      const res = await acceptHandover(db, body.token, auth.userId);
      return res.ok ? json({ siteId: res.siteId }) : json({ error: res.error }, res.status);
    }

    const open = await openHandover(db, body?.token);
    if (!open.ok) return json({ error: open.error }, open.status);
    const { row } = open;

    if (body?.action === "look") {
      const [site, account] = await Promise.all([siteNameAndUrl(db, row.site_id), findUserByEmail(row.email)]);
      return json({
        businessName: site.name, siteUrl: site.url, email: row.email, hasAccount: !!account,
        offer: offerText(row.tier, row.billing, isPromoActive()),
      });
    }

    if (body?.action === "signup") {
      const password = typeof body.password === "string" ? body.password : "";
      const name = typeof body.name === "string" ? body.name.trim().slice(0, 100) : "";
      const weak = validateNewPassword(password);
      if (weak) return json({ error: weak }, 400);
      if (!name) return json({ error: "Enter your name." }, 400);
      const { error } = await db.auth.admin.createUser({ email: row.email, password, email_confirm: true, user_metadata: { full_name: name } });
      if (isEmailExistsError(error)) return json({ error: "You already have an account. Sign in with your password.", hasAccount: true }, 409);
      if (error) {
        console.error("[handover] account not created", { code: error.code });
        return json({ error: "Could not create your account. Please try again." }, 500);
      }
      return json({ ok: true });
    }
    return json({ error: "Invalid request." }, 400);
  } catch (e) {
    console.error("[handover] request failed", e instanceof Error ? e.message : "error");
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
}
