// Site colours for "Ask AI". The model names the colours; everything that keeps a site readable is worked
// out here: buttons and links must show on the background, dark bands must carry white text, and a new
// background brings its own text and card colours. Pure; relative imports only (Node test runner).
import { DARK_PREFIX, getTemplateThemeConfig, type ThemeSemanticColors } from "../templateTheme.ts";
import { buildTemplateThemeStyle } from "../themeVars.ts";
import { contrastRatio } from "./setupPalette.ts";

export type Swatches = { accent: string; accent2: string; bg: string; ink: string };
export type ColorChange = {
  templateKey: string;
  /** The palette saved for this design before and after; null = the design's own colours. */
  before: ThemeSemanticColors | null;
  after: ThemeSemanticColors | null;
  /** What visitors see, for the card. */
  shown: { before: Swatches; after: Swatches };
};

const HEX = /^#[0-9a-f]{6}$/;
const KEYS = ["accent", "accent2", "ink", "muted", "bg", "surface"];

function hex(v: unknown): string | null {
  const s = typeof v === "string" ? v.trim().toLowerCase() : "";
  if (HEX.test(s)) return s;
  return /^#[0-9a-f]{3}$/.test(s) ? "#" + [...s.slice(1)].map((c) => c + c).join("") : null;
}

/** `amount` (0 to 1) of `b` mixed into `a`. */
function mix(a: string, b: string, amount: number): string {
  const [x, y] = [a, b].map((c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)));
  return "#" + x!.map((v, i) => Math.round(v + (y![i]! - v) * amount).toString(16).padStart(2, "0")).join("");
}

/** The colour, moved toward `target` only as far as it must be to reach `ratio` on `bg`. */
function readable(colour: string, bg: string, target: string, ratio: number): string {
  let out = colour;
  for (let step = 1; step <= 20 && contrastRatio(out, bg) < ratio; step++) out = mix(colour, target, step / 20);
  return out;
}

/** What is safe to store of a palette: this design's own colour names with plain #rrggbb values. Null when nothing is. */
export function cleanPalette(templateKey: string, raw: unknown): ThemeSemanticColors | null {
  const config = getTemplateThemeConfig(templateKey);
  if (!config || !raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out: ThemeSemanticColors = {};
  for (const [k, v] of Object.entries(raw)) {
    const key = k.startsWith(DARK_PREFIX) ? k.slice(DARK_PREFIX.length) : k;
    const value = hex(v);
    if (KEYS.includes(key) && value) out[k] = value;
  }
  return Object.keys(out).length ? out : null;
}

/** The database may hand the keys back in another order. */
export function samePalette(a: ThemeSemanticColors | null, b: ThemeSemanticColors | null): boolean {
  const flat = (p: ThemeSemanticColors | null) => JSON.stringify(Object.entries(p ?? {}).sort(([x], [y]) => (x < y ? -1 : 1)));
  return flat(a) === flat(b);
}

export type SiteLook = { theme: ThemeSemanticColors | null; brand: unknown };

/** The colours visitors see now: the design's own, then the logo's, then the saved palette. */
export function currentSwatches(templateKey: string, look: SiteLook): Swatches & { muted: string; surface: string } {
  const config = getTemplateThemeConfig(templateKey)!;
  const style = (buildTemplateThemeStyle(templateKey, { brand_colors: look.brand, theme_colors: { [templateKey]: look.theme } }) ?? {}) as Record<string, string>;
  const at = (k: string) => hex(style[config.variables[k]!]) ?? config.defaults[k]!;
  return { accent: at("accent"), accent2: at("accent2"), bg: at("bg"), ink: at("ink"), muted: at("muted"), surface: at("surface") };
}

export function renderLook(templateKey: string, look: SiteLook | null | undefined, hasLogo: boolean): string {
  if (!look || !getTemplateThemeConfig(templateKey)) return "LOOK: not available right now.";
  const c = currentSwatches(templateKey, look);
  return `LOOK (site colours and logo): main colour (buttons, links) ${c.accent}; dark bands and footer ${c.accent2}; page background ${c.bg}; text ${c.ink}. The site ${hasLogo ? "has a logo" : "has no logo yet"}.`;
}

/** The new palette, or a sentence saying what is missing. */
export function shapeColors(raw: Record<string, unknown>, templateKey: string, look: SiteLook): ColorChange | string | null {
  const config = getTemplateThemeConfig(templateKey);
  if (!config) return null;
  const now = currentSwatches(templateKey, look);
  const swatches = (l: SiteLook): Swatches => { const { accent, accent2, bg, ink } = currentSwatches(templateKey, l); return { accent, accent2, bg, ink }; };
  const done = (after: ThemeSemanticColors | null): ColorChange | null => {
    if (samePalette(after, look.theme)) return null;
    const shown = { before: swatches(look), after: swatches({ ...look, theme: after }) };
    return after && JSON.stringify(shown.before) === JSON.stringify(shown.after) ? null : { templateKey, before: look.theme, after, shown };
  };
  if (raw.reset === true) return done(null);

  const [accent, band, bg] = [hex(raw.main), hex(raw.dark), hex(raw.background)];
  if (!accent && !band && !bg) return "Which colour would you like? For example, green, or navy and gold.";
  const next: ThemeSemanticColors = { ...(look.theme ?? {}) };
  const page = bg ?? now.bg;
  const light = contrastRatio(page, "#000000") >= contrastRatio(page, "#ffffff");
  const [strong, weak] = light ? ["#111111", "#ffffff"] : ["#ffffff", "#111111"];

  if (bg && bg !== now.bg) {
    next.bg = bg;
    const ink = contrastRatio(now.ink, bg) >= 7 ? now.ink : contrastRatio(strong, bg) >= 4.5 ? strong : light ? "#000000" : "#ffffff";
    next.ink = ink;
    next.muted = contrastRatio(now.muted, bg) >= 4.5 ? now.muted : readable(mix(ink, bg, 0.35), bg, ink, 4.5);
    next.surface = readable(mix(bg, light ? weak : "#ffffff", light ? 0.5 : 0.08), ink, bg, 4.5);
  }
  if (accent || bg) {
    next.accent = readable(accent ?? now.accent, page, strong, 3);
    // Some designs use one main colour in dark mode too: lighten it for there when it still shows here.
    const { dark } = config;
    if (light && dark && !dark.variables.accent) {
      const both = readable(next.accent, dark.defaults.bg!, "#ffffff", 3);
      if (contrastRatio(both, page) >= 3) next.accent = both;
    }
  }
  // Headings and buttons on the dark bands are white in every design.
  if (band) next.accent2 = readable(band, "#ffffff", "#000000", 4.5);
  return done(cleanPalette(templateKey, next));
}
