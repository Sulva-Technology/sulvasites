"use client";

import { useEffect, useRef, useState } from "react";

import { clearOwnIcon, loadOwnIcon, uploadOwnIcon } from "@/lib/assets";
import { getAuthenticatedClient } from "@/lib/supabase/browser";
import { formatSupabaseError } from "@/lib/supabase/formatError";

const BUTTON =
  "rounded-full bg-white px-4 py-2 text-sm font-medium text-koi-ink ring-1 ring-koi-ink/10 hover:bg-koi-ink/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-koi-orange disabled:opacity-60";

/** Asks the server for the icon made from the logo (it makes it when it is not there yet). */
async function logoIcon(siteId: string): Promise<string | null> {
  const supabase = await getAuthenticatedClient();
  const { data: { session } } = await supabase.auth.getSession();
  const res = await fetch(`/api/sites/${siteId}/icon`, { method: "POST", headers: { Authorization: `Bearer ${session?.access_token ?? ""}` } });
  if (!res.ok) return null;
  return ((await res.json()) as { url: string | null }).url;
}

/** The small picture in browser tabs and Google results. Give it the logo's id as `key`, so a new logo gets a new icon. */
export default function SiteIconSection({ siteId, hasLogo }: { siteId: string; hasLogo: boolean }) {
  const [icon, setIcon] = useState<{ url: string | null; own: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      const own = await loadOwnIcon(siteId);
      const url = own ?? (hasLogo ? await logoIcon(siteId) : null);
      if (live) setIcon({ url, own: !!own });
    })().catch(() => { if (live) setIcon({ url: null, own: false }); });
    return () => { live = false; };
  }, [siteId, hasLogo]);

  async function run(change: () => Promise<{ url: string | null; own: boolean }>) {
    setError(null);
    setBusy(true);
    try {
      setIcon(await change());
    } catch (e) {
      setError(formatSupabaseError(e));
    } finally {
      setBusy(false);
    }
  }

  const status = !icon
    ? hasLogo ? "Making your icon from your logo…" : "Loading…"
    : icon.own ? "Using the picture you uploaded."
    : icon.url ? "Made from your logo."
    : hasLogo ? "Your icon isn't ready yet, so your whole logo is used for now. Check back in a few minutes."
    : "Upload a logo and we'll make this for you. Until then we use your initials.";

  return (
    <section className="rounded-3xl bg-white p-4 sm:p-6 shadow-[0_1px_0_rgba(10,15,31,.04),0_12px_40px_-20px_rgba(10,63,196,.25)] ring-1 ring-koi-ink/5">
      <h2 className="text-lg font-semibold tracking-tight text-koi-ink">Site icon</h2>
      <p className="mt-1 text-sm text-koi-ink/60">
        The small picture next to your site in browser tabs and Google results. Google can take days or weeks to show a new one.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-4">
        {icon?.url ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={icon.url} alt="Site icon" className="h-16 w-16 rounded-2xl object-contain ring-1 ring-koi-ink/10" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={icon.url} alt="" className="h-7 w-7 rounded-full object-contain ring-1 ring-koi-ink/10" />
          </>
        ) : null}
        <p className="min-w-0 flex-1 basis-48 text-sm text-koi-ink/75" role="status">{status}</p>
        <div className="flex flex-wrap gap-2">
          <input
            ref={picker}
            type="file"
            accept="image/*"
            aria-label="Choose a site icon"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void run(async () => ({ url: await uploadOwnIcon(siteId, file), own: true }));
            }}
          />
          <button type="button" className={BUTTON} disabled={busy || !icon} onClick={() => picker.current?.click()}>
            {busy ? "Saving…" : "Upload a different icon"}
          </button>
          {icon?.own ? (
            <button
              type="button"
              className={BUTTON}
              disabled={busy}
              onClick={() => void run(async () => {
                await clearOwnIcon(siteId);
                return { url: hasLogo ? await logoIcon(siteId) : null, own: false };
              })}
            >
              {hasLogo ? "Use my logo instead" : "Remove"}
            </button>
          ) : null}
        </div>
      </div>
      {error ? <div className="mt-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div> : null}
    </section>
  );
}
