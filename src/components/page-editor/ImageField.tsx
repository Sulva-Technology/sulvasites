"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";

import { SITE_IMAGE_TYPES, SITE_VIDEO_TYPES, uploadSiteImage, uploadSiteVideo } from "@/lib/assets";
import { isVideoUrl, videoPoster, videoSrc } from "@/lib/media";
import { photoKey } from "@/lib/photoFocus";
import PhotoPosition from "./PhotoPosition";
import {
  PEOPLE_PHOTOS, PHOTO_CATEGORIES, STOCK_PHOTOS, categoryForTemplate, photoUrl, type PhotoCategory,
} from "@/lib/stockPhotos";
import { supabaseBrowser } from "@/lib/supabase/browser";

type Ctx = { siteId: string; category: PhotoCategory; templateKey: string };
const SiteImageCtx = createContext<Ctx>({ siteId: "", category: "general", templateKey: "" });

/** The site's design, once loaded ("" before that). */
export function useSiteTemplateKey(): string {
  return useContext(SiteImageCtx).templateKey;
}

/** Gives ImageFields the site id (for uploads) and a default photo category (from the template). */
export function SiteImageProvider({ siteId, children }: { siteId: string; children: React.ReactNode }) {
  const [templateKey, setTemplateKey] = useState("");
  useEffect(() => {
    if (!siteId) return;
    let cancelled = false;
    supabaseBrowser()
      .from("sites")
      .select("template_key")
      .eq("id", siteId)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled) setTemplateKey((data as { template_key?: string } | null)?.template_key ?? "");
      });
    return () => { cancelled = true; };
  }, [siteId]);
  return <SiteImageCtx.Provider value={{ siteId, category: templateKey ? categoryForTemplate(templateKey) : "general", templateKey }}>{children}</SiteImageCtx.Provider>;
}

const label = (c: string) => c.replace(/_/g, " ").replace(/^\w/, (m) => m.toUpperCase());

export default function ImageField({
  label: fieldLabel,
  value,
  onChange,
  onPick,
  pool = "category",
  video = false,
  position = true,
}: {
  label: string;
  value: string;
  onChange: (url: string) => void;
  onPick?: (url: string, alt: string) => void;
  pool?: "category" | "people";
  /** Also takes videos (galleries). */
  video?: boolean;
  /** Off for logos, which are never cropped. */
  position?: boolean;
}) {
  const { siteId, category } = useContext(SiteImageCtx);
  const [open, setOpen] = useState(false);
  const [placing, setPlacing] = useState(false);
  const canPlace = position && !!value && !isVideoUrl(value);
  const [browse, setBrowse] = useState<PhotoCategory>(category);
  const [busy, setBusy] = useState(false);
  /** How far a video is with being made smaller; null when no video is on its way. */
  const [ready, setReady] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => setBrowse(category), [category]);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      if (video && file.type.startsWith("video/")) {
        setReady(0);
        onChange(await uploadSiteVideo(siteId, file, setReady));
      } else onChange(await uploadSiteImage(siteId, file));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      setBusy(false);
      setReady(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  const btn = "rounded bg-white px-2.5 py-1.5 text-xs font-medium text-gray-900 shadow-sm ring-1 ring-gray-200 hover:bg-gray-50 disabled:opacity-50";

  return (
    <div className="block">
      <span className="text-sm font-medium text-gray-800">{fieldLabel}</span>
      <div className="mt-1 flex items-start gap-3">
        <div className="h-16 w-24 shrink-0 overflow-hidden rounded border border-gray-200 bg-gray-100">
          {isVideoUrl(value) ? (
            <video src={videoSrc(value)} poster={videoPoster(value)} muted playsInline preload={videoPoster(value) ? "none" : "metadata"} className="h-full w-full object-cover" />
          ) : value ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={value} alt="" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full items-center justify-center text-[10px] text-gray-400">No image</div>
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <input
            value={photoKey(value)}
            onChange={(e) => onChange(e.target.value)}
            className="w-full rounded border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-black"
            placeholder="https://..."
            type="url"
          />
          <div className="flex flex-wrap gap-2">
            <button type="button" className={`${btn} !bg-gray-900 !text-white`} disabled={busy || !siteId} onClick={() => fileRef.current?.click()}>
              {busy ? "Uploading…" : value ? "Upload a new one" : "Upload"}
            </button>
            <button type="button" className={btn} onClick={() => setOpen((o) => !o)}>
              {open ? "Close suggestions" : "Suggest"}
            </button>
            {canPlace ? (
              <button type="button" className={btn} aria-expanded={placing} onClick={() => setPlacing((p) => !p)}>{placing ? "Close position" : "Position"}</button>
            ) : null}
            {value ? (
              <button type="button" className={btn} onClick={() => onChange("")}>Clear</button>
            ) : null}
            <input ref={fileRef} type="file" accept={[...SITE_IMAGE_TYPES, ...(video ? SITE_VIDEO_TYPES : [])].join(",")} className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
          </div>
          {ready !== null ? (
            <div className="text-xs text-gray-600">
              {ready < 1 ? `Making your video quick to load: ${Math.round(ready * 100)}%.` : "Uploading your video."} Keep this page open. It can take a few minutes.
            </div>
          ) : null}
          {error ? <div className="text-xs text-red-700">{error}</div> : null}
        </div>
      </div>

      {placing && canPlace ? <PhotoPosition value={value} onChange={onChange} /> : null}

      {open ? (
        <div className="mt-3 rounded border border-gray-200 bg-white p-3">
          {pool === "people" ? null : (
            <label className="flex items-center gap-2 text-xs text-gray-700">
              Category
              <select
                value={browse}
                onChange={(e) => setBrowse(e.target.value as PhotoCategory)}
                className="rounded border border-gray-300 px-2 py-1 text-xs"
              >
                {PHOTO_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{label(c)}</option>
                ))}
              </select>
            </label>
          )}
          <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
            {(pool === "people" ? PEOPLE_PHOTOS : STOCK_PHOTOS[browse]).map((p) => (
              <button
                key={p.id}
                type="button"
                title={p.alt}
                onClick={() => {
                  if (onPick) onPick(photoUrl(p.id), p.alt);
                  else onChange(photoUrl(p.id));
                  setOpen(false);
                }}
                className="aspect-[4/3] overflow-hidden rounded ring-1 ring-gray-200 hover:ring-2 hover:ring-black"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photoUrl(p.id, 320)} alt={p.alt} loading="lazy" className="h-full w-full object-cover" />
              </button>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-gray-500">Photos from Unsplash (free to use).</p>
        </div>
      ) : null}
    </div>
  );
}
