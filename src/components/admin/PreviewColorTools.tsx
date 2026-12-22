"use client";

import { useEffect, useState } from "react";

import ColorPaletteSidebar from "@/components/admin/ColorPaletteSidebar";
import type { LiveToolsContext } from "@/components/live-editor/LiveEditor";
import { extractLogoColors, type ExtractedLogoColors } from "@/lib/logoColors";
import { getAuthenticatedClient } from "@/lib/supabase/browser";
import { formatSupabaseError } from "@/lib/supabase/formatError";
import { applyThemeColors, clearThemeColors, getTemplateThemeConfig, type ThemeSemanticColors } from "@/lib/templateTheme";
import { brandColorVars, paletteOverBrand } from "@/lib/themeVars";

const pill = "whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-koi-orange disabled:opacity-60";

function applyBrandColors(root: HTMLElement, templateKey: string, colors: ExtractedLogoColors) {
  for (const [k, v] of Object.entries(brandColorVars(templateKey, colors))) root.style.setProperty(k, v);
}

function savedPalette(theme: unknown, templateKey: string): ThemeSemanticColors | null {
  const mine = theme && typeof theme === "object" ? (theme as Record<string, unknown>)[templateKey] : null;
  if (!mine || typeof mine !== "object" || !getTemplateThemeConfig(templateKey)) return null;
  const out: ThemeSemanticColors = {};
  for (const [k, v] of Object.entries(mine)) if (typeof v === "string") out[k] = v;
  return Object.keys(out).length ? out : null;
}

/** Sulvatech admins' colour tools in the live editor. Colours are tried on the drawn page and saved straight away. */
export default function PreviewColorTools({ siteId, templateKey, logoUrl, getRoot, drawn }: LiveToolsContext) {
  const [loaded, setLoaded] = useState(false);
  const [palette, setPalette] = useState<ThemeSemanticColors | null>(null);
  const [brand, setBrand] = useState<ExtractedLogoColors | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let on = true;
    (async () => {
      const db = await getAuthenticatedClient();
      const { data } = await db.from("business_profiles").select("theme_colors, brand_colors").eq("site_id", siteId).maybeSingle();
      if (!on) return;
      const saved = savedPalette(data?.theme_colors, templateKey);
      const colors = data?.brand_colors as ExtractedLogoColors | null | undefined;
      // The palette panel reads this copy when it opens.
      if (saved) {
        try {
          localStorage.setItem(`template-${templateKey}-colors`, JSON.stringify(saved));
        } catch {
          // Private browsing: the panel starts from the design's own colours.
        }
      }
      setPalette(saved);
      setBrand(colors?.dominant && colors.accent ? colors : null);
      setLoaded(true);
    })().catch(() => on && setLoaded(true));
    return () => {
      on = false;
    };
  }, [siteId, templateKey]);

  // Logo colours first, then the saved palette on top: the same order as the live site.
  useEffect(() => {
    const root = getRoot();
    if (!root || !loaded) return;
    if (brand) applyBrandColors(root, templateKey, brand);
    if (palette) applyThemeColors(root, templateKey, brand ? paletteOverBrand(templateKey, palette) : palette);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, brand, palette, templateKey, drawn]);

  async function readTheme() {
    const db = await getAuthenticatedClient();
    const { data, error: failed } = await db.from("business_profiles").select("theme_colors").eq("site_id", siteId).single();
    if (failed) throw failed;
    return { ...((data?.theme_colors as Record<string, unknown> | null) ?? {}) };
  }

  async function write(patch: Record<string, unknown>) {
    const db = await getAuthenticatedClient();
    const { error: failed } = await db.from("business_profiles").update(patch).eq("site_id", siteId);
    if (failed) throw new Error(formatSupabaseError(failed) ?? "Failed to save colors.");
  }

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(formatSupabaseError(e));
    } finally {
      setBusy(false);
    }
  }

  const applyLogoColors = () => run(async () => {
    if (!logoUrl) throw new Error("Upload a logo first to extract brand colors.");
    if (palette && Object.keys(paletteOverBrand(templateKey, palette)).length > 0
      && !window.confirm("Replace the colours saved for this design with the logo colours?")) return;
    const colors = await extractLogoColors(logoUrl);
    await write({ brand_colors: colors });
    // A saved palette would sit on top of the logo colours, so drop this design's one.
    const theme = await readTheme();
    if (templateKey in theme) {
      delete theme[templateKey];
      await write({ theme_colors: theme });
    }
    localStorage.removeItem(`template-${templateKey}-colors`);
    const root = getRoot();
    if (root) clearThemeColors(root, templateKey);
    setPalette(null);
    setBrand(colors);
  });

  const reset = () => run(async () => {
    await write({ brand_colors: null });
    setBrand(null);
    const root = getRoot();
    if (root) clearThemeColors(root, templateKey);
  });

  return (
    <>
      <button
        type="button"
        onClick={() => void applyLogoColors()}
        disabled={busy}
        className={`${pill} bg-white text-koi-ink hover:bg-white/90`}
        title={logoUrl ? "Extract dominant + accent colors from the uploaded logo" : "Upload a logo first"}
      >
        {busy ? "Applying…" : "Apply logo colors"}
      </button>
      {brand ? (
        <span className="flex items-center gap-1.5">
          {[brand.dominant, brand.accent].map((c, i) => <span key={i} className="h-3 w-3 rounded-sm ring-1 ring-white/40" style={{ background: c }} />)}
          <button type="button" onClick={() => void reset()} disabled={busy} className={`${pill} text-white/70 hover:bg-white/15 hover:text-white`}>Reset</button>
        </span>
      ) : null}
      {error ? <span role="alert" className="whitespace-nowrap text-xs text-red-300">{error}</span> : null}
      {loaded ? (
        <ColorPaletteSidebar
          isOpen={open}
          onClose={() => setOpen((v) => !v)}
          templateKey={templateKey}
          initialColors={palette}
          getTargetRoot={getRoot}
          onSaveColors={async (colors) => write({ theme_colors: { ...(await readTheme()), [templateKey]: colors } })}
        />
      ) : null}
    </>
  );
}
