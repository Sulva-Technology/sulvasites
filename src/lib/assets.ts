import { ATTACHMENT_BUCKET, ATTACHMENT_MAX_BYTES, ATTACHMENT_TYPES, attachmentFolder } from "@/lib/ai/agent/attachments";
import { supabaseBrowser, getAuthenticatedClient } from "@/lib/supabase/browser";

/**
 * Storage bucket setup (Supabase Dashboard):
 * - Create a PUBLIC bucket named: `site-assets`
 * - Public read is allowed (logos/images are public for brochure sites).
 *
 * This MVP uses public URLs via:
 *   supabase.storage.from('site-assets').getPublicUrl(path)
 */

/** With SITE_VIDEO_TYPES, the site-assets bucket's allowed_mime_types (supabase/migrations/004 and 045). */
export const SITE_IMAGE_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/svg+xml",
  "image/avif",
];

/** What the file picker offers. A phone's .mov is stored as MP4: the same kind of file under another name. */
export const SITE_VIDEO_TYPES = ["video/mp4", "video/webm", "video/quicktime"];
const VIDEO_MAX_MB = 50;
/** What may be picked: the browser makes it smaller before it is uploaded. */
const VIDEO_PICK_MAX_MB = 500;

export function safeFilename(filename: string) {
  const base = filename.trim().toLowerCase();
  const cleaned = base.replace(/[^a-z0-9._-]+/g, "-").replace(/-+/g, "-");
  return cleaned || "file";
}

export function getPublicAssetUrl(path: string) {
  const supabase = supabaseBrowser();
  return supabase.storage.from("site-assets").getPublicUrl(path).data.publicUrl;
}

export async function uploadLogo(siteId: string, file: File) {
  if (!file) throw new Error("File is required.");

  // Ensure client is fully authenticated before making database call
  const supabase = await getAuthenticatedClient();
  const path = `${siteId}/logo/${Date.now()}-${safeFilename(file.name)}`;

  const { error: uploadError } = await supabase.storage
    .from("site-assets")
    .upload(path, file, { contentType: file.type, upsert: false });

  if (uploadError) throw uploadError;

  const { data: asset, error: assetError } = await supabase.rpc("save_logo_asset", {
    p_site: siteId, p_path: path, p_mime: file.type || null, p_size: file.size || null, p_name: file.name,
  });
  if (assetError || !asset) {
    if (assetError?.code && (/^[0-9A-Z]{5}$/.test(assetError.code) || assetError.code === "PGRST202")) {
      const existing = await supabase.from("assets").select("id").eq("site_id", siteId).eq("path", path).limit(1).maybeSingle();
      if (!existing.error && !existing.data) await supabase.storage.from("site-assets").remove([path]);
    }
    throw assetError ?? new Error("Your logo could not be saved.");
  }

  return asset as {
    id: string;
    site_id: string;
    path: string;
    mime_type: string | null;
    size_bytes: number | null;
    meta: Record<string, unknown>;
    created_at: string;
  };
}

/** The icon the owner uploaded for the site, or null when it is made from the logo. */
export async function loadOwnIcon(siteId: string): Promise<string | null> {
  const supabase = await getAuthenticatedClient();
  const { data, error } = await supabase.from("assets").select("path").eq("site_id", siteId).eq("meta->>kind", "icon")
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  return data ? getPublicAssetUrl((data as { path: string }).path) : null;
}

/** Uploads a picture to use as the site's icon instead of the one made from the logo. */
export async function uploadOwnIcon(siteId: string, file: File): Promise<string> {
  if (!SITE_IMAGE_TYPES.includes(file.type)) throw new Error("Please choose a PNG, JPG, WebP, GIF, SVG or AVIF image.");
  if (file.size > 10 * 1024 * 1024) throw new Error("Image must be 10 MB or smaller.");
  const supabase = await getAuthenticatedClient();
  const path = `${siteId}/icon/${Date.now()}-${safeFilename(file.name)}`;
  const { error: uploadError } = await supabase.storage.from("site-assets").upload(path, file, { contentType: file.type, upsert: false });
  if (uploadError) throw uploadError;
  const { error } = await supabase.from("assets").insert({
    site_id: siteId, path, mime_type: file.type, size_bytes: file.size, meta: { originalFilename: file.name, kind: "icon" },
  });
  if (error) throw error;
  return getPublicAssetUrl(path);
}

/** Goes back to the icon made from the logo. The uploaded pictures stay in storage. */
export async function clearOwnIcon(siteId: string): Promise<void> {
  const supabase = await getAuthenticatedClient();
  const { error } = await supabase.from("assets").delete().eq("site_id", siteId).eq("meta->>kind", "icon");
  if (error) throw error;
}

export async function uploadSiteImage(siteId: string, file: File): Promise<string> {
  if (!file) throw new Error("File is required.");
  if (!SITE_IMAGE_TYPES.includes(file.type)) {
    throw new Error("Please choose a PNG, JPG, WebP, GIF, SVG or AVIF image.");
  }
  if (file.size > 10 * 1024 * 1024) throw new Error("Image must be 10 MB or smaller.");

  const supabase = await getAuthenticatedClient();
  const path = `${siteId}/images/${Date.now()}-${safeFilename(file.name)}`;

  const { error: uploadError } = await supabase.storage
    .from("site-assets")
    .upload(path, file, { contentType: file.type, upsert: false });
  if (uploadError) {
    if (/bucket not found/i.test(uploadError.message)) {
      throw new Error("Image storage is unavailable. Please contact Sulvatech support.");
    }
    throw uploadError;
  }

  // Record the asset; failure here shouldn't block using the uploaded image.
  await supabase.from("assets").insert({
    site_id: siteId,
    path,
    mime_type: file.type || null,
    size_bytes: file.size || null,
    meta: { originalFilename: file.name, kind: "image" },
  });

  return getPublicAssetUrl(path);
}

/** iPhones can record in a format (HEVC) that many Android phones and computers cannot play. */
async function isHevc(file: File): Promise<boolean> {
  const part = 2 * 1024 * 1024;
  // The label sits in the file's index, at its start or its end.
  const read = async (blob: Blob) => /hvc1|hev1/.test(new TextDecoder("latin1").decode(await blob.arrayBuffer()));
  return (await read(file.slice(0, part))) || (await read(file.slice(-part)));
}

/** Every upload has an address of its own, so browsers may keep it for a year. */
const KEEP = "31536000";

/**
 * Uploads a gallery video next to the site's pictures and returns its public URL. The browser first makes it lighter
 * and takes a cover from it, where it can. `onProgress` hears how far that is, from 0 to 1, and then 1 while it uploads.
 */
export async function uploadSiteVideo(siteId: string, file: File, onProgress?: (done: number) => void): Promise<string> {
  if (!SITE_VIDEO_TYPES.includes(file.type)) throw new Error("Please choose an MP4, MOV or WebM video.");
  const mb = (size: number) => Math.ceil(size / 1024 / 1024);
  if (file.size > VIDEO_PICK_MAX_MB * 1024 * 1024) {
    throw new Error(`This video is ${mb(file.size)} MB, which is too big to prepare here. Trim it, then try again.`);
  }
  const { prepareVideo } = await import("@/lib/prepareVideo");
  const { video, type, poster } = await prepareVideo(file, onProgress);
  if (video === file && type !== "video/webm" && (await isHevc(file))) {
    throw new Error("Many phones can't play this video's format (HEVC). When you pick it on iPhone, tap Options and choose Most Compatible. On a computer, export it as H.264 MP4.");
  }
  if (video.size > VIDEO_MAX_MB * 1024 * 1024) {
    throw new Error(`Videos can be up to ${VIDEO_MAX_MB} MB, and this one is ${mb(video.size)} MB${video === file ? "" : " even after we made it smaller"}. Trim it, or export it at 720p, then try again.`);
  }
  onProgress?.(1);

  const supabase = await getAuthenticatedClient();
  const bucket = supabase.storage.from("site-assets");
  const base = `${siteId}/videos/${Date.now()}-${safeFilename(file.name).replace(/\.[^.]*$/, "").replace(/\./g, "-")}`;
  // The video's name says whether it has a cover (videoPoster in lib/media.ts), so the cover goes up first.
  const covered = !!poster && !(await bucket.upload(`${base}.poster.jpg`, poster, { contentType: "image/jpeg", cacheControl: KEEP, upsert: false })).error;
  // The ending is how galleries know it is a video.
  const path = `${base}${covered ? ".poster" : ""}.${type === "video/webm" ? "webm" : "mp4"}`;
  const { error } = await bucket.upload(path, new File([video], path.split("/").pop()!, { type }), { contentType: type, cacheControl: KEEP, upsert: false });
  if (error) {
    if (covered) await bucket.remove([`${base}.poster.jpg`]);
    // Migration 045 has not been run on this database yet.
    if (/mime type|maximum allowed size/i.test(error.message)) throw new Error("Video upload isn't switched on yet. Please contact Sulvatech support.");
    throw new Error("Your video couldn't be uploaded. Check your connection and try again.");
  }
  await supabase.from("assets").insert({
    site_id: siteId, path, mime_type: type, size_bytes: video.size || null, meta: { originalFilename: file.name, kind: "video" },
  });
  return getPublicAssetUrl(path);
}

/**
 * Uploads a file attached in the "Ask AI" panel to <siteId>/assistant/ and returns its public URL.
 * Same bucket and checks as the dashboard uploads; the assistant only proposes using it.
 */
export async function uploadAssistantAttachment(siteId: string, file: File): Promise<string> {
  if (!ATTACHMENT_TYPES.includes(file.type)) throw new Error("Please attach a JPG, PNG or WebP picture.");
  if (file.size > ATTACHMENT_MAX_BYTES) throw new Error("That picture is too big. Pictures must be 10 MB or smaller.");

  const supabase = await getAuthenticatedClient();
  const path = `${attachmentFolder(siteId)}${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safeFilename(file.name)}`;
  const { error } = await supabase.storage.from(ATTACHMENT_BUCKET).upload(path, file, { contentType: file.type, upsert: false });
  if (error) {
    if (/bucket not found/i.test(error.message)) throw new Error("Photo storage isn't set up yet. Please contact Sulvatech support.");
    throw new Error("Your picture couldn't be uploaded. Check your connection and try again.");
  }
  await supabase.from("assets").insert({
    site_id: siteId,
    path,
    mime_type: file.type || null,
    size_bytes: file.size || null,
    meta: { originalFilename: file.name, kind: "assistant" },
  });
  return getPublicAssetUrl(path);
}
