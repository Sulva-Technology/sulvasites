import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

import { platformOrigin } from "@/lib/billing/email.server";
import { isNotifiable, sendResend } from "@/lib/inbox/notify";
import { isPromoActive, TRIAL_DAYS, type Tier } from "@/lib/marketing/pricing";

import { buildHandoverEmail, HANDOVER_DAYS, offerText, sitePhoto, type HandoverBilling, type HandoverInput, type HandoverStatus } from "./core";

export type HandoverRow = {
  id: string; site_id: string; email: string; tier: Tier; billing: HandoverBilling; status: HandoverStatus;
  created_at: string; expires_at: string; accepted_at: string | null;
};
const COLUMNS = "id, site_id, email, tier, billing, status, created_at, expires_at, accepted_at";

type DbError = { code?: string; message: string };
export type Failure = { ok: false; status: number; error: string };

/** Migration 047 has not been run yet. */
export function notInstalled(e: { code?: string } | null): boolean {
  return ["42P01", "42883", "PGRST202", "PGRST205"].includes(e?.code ?? "");
}

function failure(e: DbError, fallback: string): Failure {
  if (notInstalled(e)) return { ok: false, status: 503, error: "Sending sites to clients needs a database update (migration 047)." };
  // SH404, SH409... : raised by migration 047 with a message for the reader.
  const own = /^SH(\d{3})$/.exec(e.code ?? "");
  if (own) return { ok: false, status: Number(own[1]), error: e.message };
  console.error("[handover] failed", { code: e.code });
  return { ok: false, status: 500, error: fallback };
}

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export async function siteNameAndUrl(db: SupabaseClient, siteId: string) {
  const [{ data: site }, { data: profile }] = await Promise.all([
    db.from("sites").select("slug").eq("id", siteId).maybeSingle(),
    db.from("business_profiles").select("business_name").eq("site_id", siteId).maybeSingle(),
  ]);
  const slug = String(site?.slug ?? "");
  const domain = (process.env.NEXT_PUBLIC_PLATFORM_DOMAIN || "sulvasites.com").trim().toLowerCase();
  return { slug, name: String(profile?.business_name || slug), url: `https://${slug}.${domain}` };
}

/** The site's newest handover that matters to the admin: waiting or accepted. */
export async function latestHandover(db: SupabaseClient, siteId: string): Promise<{ row: HandoverRow | null; error: DbError | null }> {
  const { data, error } = await db.from("site_handovers").select(COLUMNS)
    .eq("site_id", siteId).neq("status", "cancelled").order("created_at", { ascending: false }).limit(1).maybeSingle();
  return { row: (data as HandoverRow | null) ?? null, error };
}

/** Records the handover and emails the link. Replaces any link still waiting. */
export async function sendHandover(db: SupabaseClient, siteId: string, adminId: string, i: HandoverInput): Promise<{ ok: true } | Failure> {
  const cfg = { apiKey: process.env.RESEND_API_KEY?.trim() || null, from: process.env.RESEND_FROM?.trim() || null, to: i.email };
  if (!isNotifiable(cfg)) return { ok: false, status: 503, error: "Email isn't set up yet, so nothing was sent." };

  const token = randomBytes(32).toString("base64url");
  const { data: id, error } = await db.rpc("start_site_handover", {
    p_site: siteId, p_admin: adminId, p_email: i.email, p_tier: i.tier, p_billing: i.billing, p_token_hash: hashToken(token), p_days: HANDOVER_DAYS,
  });
  if (error) return failure(error, "Could not send the site. Please try again.");

  const [site, { data: home }] = await Promise.all([
    siteNameAndUrl(db, siteId),
    db.from("pages").select("data").eq("site_id", siteId).eq("key", "home").maybeSingle(),
  ]);
  const mail = buildHandoverEmail({
    businessName: site.name,
    siteUrl: site.url,
    imageUrl: sitePhoto(home?.data) ?? `${platformOrigin()}/api/og/site?slug=${encodeURIComponent(site.slug)}&v=2`,
    claimUrl: `${platformOrigin()}/signup/claim#${token}`, // after the #, so the code never reaches server logs or analytics
    email: i.email,
    offer: offerText(i.tier, i.billing, isPromoActive()),
    expiresAt: new Date(Date.now() + HANDOVER_DAYS * 86_400_000).toISOString(),
  });
  const sent = await sendResend({ apiKey: cfg.apiKey!, from: cfg.from!, to: cfg.to, replyTo: process.env.NEXT_PUBLIC_SUPPORT_EMAIL }, mail);
  if (sent) return { ok: true };
  // Nobody received this link, so don't show it as waiting.
  const undone = await db.from("site_handovers").update({ status: "cancelled" }).eq("id", id).eq("status", "waiting");
  if (undone.error) console.error("[handover] unsent link not cancelled", { code: undone.error.code });
  return { ok: false, status: 502, error: "The email could not be sent. Any earlier link has stopped working, so please try again." };
}

export async function cancelHandover(db: SupabaseClient, siteId: string): Promise<{ ok: true } | Failure> {
  const { error } = await db.from("site_handovers").update({ status: "cancelled" }).eq("site_id", siteId).eq("status", "waiting");
  return error ? failure(error, "Could not cancel. Please try again.") : { ok: true };
}

/** The waiting handover a link opens. */
export async function openHandover(db: SupabaseClient, token: unknown): Promise<{ ok: true; row: HandoverRow } | Failure> {
  if (typeof token !== "string" || !/^[\w-]{43}$/.test(token)) return { ok: false, status: 404, error: "This link is not valid." };
  const { data, error } = await db.from("site_handovers").select(COLUMNS).eq("token_hash", hashToken(token)).maybeSingle();
  if (error) return failure(error, "Could not open this link. Please try again.");
  const row = data as HandoverRow | null;
  if (!row) return { ok: false, status: 404, error: "This link is not valid." };
  if (row.status === "accepted") return { ok: false, status: 410, error: "You've already used this link. Sign in to open your website." };
  if (row.status !== "waiting" || Date.parse(row.expires_at) <= Date.now()) {
    return { ok: false, status: 410, error: "This link no longer works. Ask us to send you a new one." };
  }
  return { ok: true, row };
}

export async function acceptHandover(db: SupabaseClient, token: string, userId: string): Promise<{ ok: true; siteId: string } | Failure> {
  const { data, error } = await db.rpc("accept_site_handover", { p_token_hash: hashToken(token), p_user: userId, p_trial_days: TRIAL_DAYS });
  if (error) return failure(error, "Could not hand over the website. Please try again.");
  return { ok: true, siteId: String(data) };
}
