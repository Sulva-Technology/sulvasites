import type { SupabaseClient } from "@supabase/supabase-js";

import { requireServiceClient } from "@/lib/shop/serviceClient.server";
import { supabaseServer } from "@/lib/supabase/server";

import { findMark } from "./findMark.server";
import { iconFromLogo, logoForShare, logoForVision, prepareLogo } from "./render";

/**
 * Where a site's icon comes from, in order:
 *   1. the picture the owner uploaded as the site icon (an assets row with meta.kind "icon");
 *   2. the icon cut from the logo by AI, made once per logo and kept in storage;
 *   3. the whole logo, until 2 is ready;
 *   4. initials (drawn by the route).
 */
const BUCKET = "site-assets";

/** Change the number to have every icon cut again. */
const autoPath = (siteId: string, logoId: string) => `${siteId}/icon/auto1-${logoId}.png`;

type Logo = { siteId: string; id: string; path: string };
export type SiteIcon = {
  name: string;
  templateKey: string;
  /** 512px PNG, or null when the site has no usable picture. */
  png: Buffer | null;
  /** The logo whose own icon has not been cut yet. */
  todo: Logo | null;
};

async function download(db: SupabaseClient, path: string): Promise<Buffer | null> {
  const { data, error } = await db.storage.from(BUCKET).download(path);
  return error || !data ? null : Buffer.from(await data.arrayBuffer());
}

async function siteFor(db: SupabaseClient, ref: { slug: string } | { hostname: string }) {
  let query = db.from("sites").select("id, template_key").eq("status", "published");
  if ("slug" in ref) query = query.eq("slug", ref.slug);
  else {
    const { data } = await db.from("domains").select("site_id").eq("hostname", ref.hostname).eq("status", "active").maybeSingle();
    if (!data) return null;
    query = query.eq("id", (data as { site_id: string }).site_id);
  }
  const { data } = await query.maybeSingle();
  return data as { id: string; template_key: string } | null;
}

async function logoOf(db: SupabaseClient, siteId: string): Promise<{ name: string; logo: Logo | null }> {
  const { data } = await db.from("business_profiles").select("business_name, logo_asset_id").eq("site_id", siteId).maybeSingle();
  const profile = data as { business_name: string; logo_asset_id: string | null } | null;
  if (!profile?.logo_asset_id) return { name: profile?.business_name ?? "", logo: null };
  const { data: asset } = await db.from("assets").select("path").eq("id", profile.logo_asset_id).maybeSingle();
  const path = (asset as { path: string } | null)?.path;
  return { name: profile.business_name, logo: path ? { siteId, id: profile.logo_asset_id, path } : null };
}

export async function loadSiteIcon(ref: { slug: string } | { hostname: string }): Promise<SiteIcon | null> {
  const db = supabaseServer();
  const site = await siteFor(db, ref);
  if (!site) return null;
  const [{ name, logo }, own] = await Promise.all([
    logoOf(db, site.id),
    db.from("assets").select("path").eq("site_id", site.id).eq("meta->>kind", "icon").order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const base = { name, templateKey: site.template_key };

  const ownPath = (own.data as { path: string } | null)?.path;
  const uploaded = ownPath ? await wholePicture(db, ownPath) : null;
  if (uploaded) return { ...base, png: uploaded, todo: null };
  if (!logo) return { ...base, png: null, todo: null };

  const cut = await download(db, autoPath(site.id, logo.id));
  if (cut) return { ...base, png: cut, todo: null };
  return { ...base, png: await wholePicture(db, logo.path), todo: logo };
}

async function wholePicture(db: SupabaseClient, path: string): Promise<Buffer | null> {
  try {
    const file = await download(db, path);
    return file && (await iconFromLogo(await prepareLogo(file), null));
  } catch (e) {
    console.error("[icon] unreadable picture", { path, error: e instanceof Error ? e.message : "error" });
    return null;
  }
}

/** A site's logo ready for its link preview, or null (the preview then shows initials) when it cannot be read. */
export async function shareLogo(path: string, maxW: number, maxH: number) {
  try {
    const file = await download(supabaseServer(), path);
    return file && (await logoForShare(file, maxW, maxH));
  } catch (e) {
    console.error("[og] unreadable logo", { path, error: e instanceof Error ? e.message : "error" });
    return null;
  }
}

/** Cuts the icon from a logo and keeps it. False when it could not be made now; asking again later is safe. */
export async function cutIcon(logo: Logo): Promise<boolean> {
  const db = requireServiceClient();
  if (!db) return false;
  try {
    const file = await download(db, logo.path);
    if (!file) return false;
    const picture = await prepareLogo(file);
    const icon = await iconFromLogo(picture, await findMark(await logoForVision(picture)));
    const { error } = await db.storage.from(BUCKET).upload(autoPath(logo.siteId, logo.id), icon, { contentType: "image/png", upsert: false });
    // Two visitors can start it at once; the first one saved wins.
    if (error && !/exists/i.test(error.message)) throw error;
    return true;
  } catch (e) {
    console.error("[icon] could not cut the icon", { site_id: logo.siteId, error: e instanceof Error ? e.message : "error" });
    return false;
  }
}

/** The address of the icon cut from the site's current logo, cutting it first when needed. */
export async function ensureLogoIcon(siteId: string): Promise<string | null> {
  const db = requireServiceClient();
  if (!db) return null;
  const { logo } = await logoOf(db, siteId);
  if (!logo) return null;
  const path = autoPath(siteId, logo.id);
  const { data: there } = await db.storage.from(BUCKET).exists(path);
  if (!there && !(await cutIcon(logo))) return null;
  return db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}
