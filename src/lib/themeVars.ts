import type { CSSProperties } from "react";
import { getTemplateThemeConfig, toCssVarMap } from "./templateTheme.ts";

type BrandColors = {
  dominant: string;
  accent: string;
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function normalizeCssColor(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const s = input.trim();
  return s || null;
}

function normalizeHexColor(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const s = input.trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(s)) return null;
  return s.toUpperCase();
}

function relativeLuminance(hex: string) {
  const m = hex.replace("#", "");
  const lin = (i: number) => {
    const v = parseInt(m.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(0) + 0.7152 * lin(2) + 0.0722 * lin(4);
}

function getBrandColors(raw: unknown): BrandColors | null {
  if (!isRecord(raw)) return null;
  const dominant = normalizeHexColor(raw.dominant);
  const accent = normalizeHexColor(raw.accent);
  if (!dominant || !accent) return null;
  return { dominant, accent };
}

function getThemeOverride(rawThemeColors: unknown, templateKey: string): Record<string, string> | null {
  if (!isRecord(rawThemeColors)) return null;
  const perTemplate = rawThemeColors[templateKey];
  if (!isRecord(perTemplate)) return null;

  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(perTemplate)) {
    // Allow any CSS color strings (hex/rgb/rgba/hsl/var(...)).
    const c = normalizeCssColor(v);
    if (c) out[k] = c;
  }
  return Object.keys(out).length > 0 ? out : null;
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** `amount` of `b` mixed into `a`. */
function mix(a: string, b: string, amount: number): string {
  const y = rgb(b);
  return "#" + rgb(a).map((x, i) => Math.round(x + (y[i]! - x) * amount).toString(16).padStart(2, "0")).join("");
}

function contrast(a: string, b: string): number {
  const [x, y] = [relativeLuminance(a), relativeLuminance(b)].sort((m, n) => n - m);
  return (x! + 0.05) / (y! + 0.05);
}

/** The brand colour, moved toward `target` (white or black) until it reads on `bg`. */
function readable(colour: string, bg: string, target: string): string {
  let out = colour;
  for (let step = 1; step <= 20 && contrast(out, bg) < 3; step++) out = mix(colour, target, step / 20);
  return out;
}

function saturation(hex: string): number {
  const c = rgb(hex);
  const max = Math.max(...c);
  return max === 0 ? 0 : (max - Math.min(...c)) / max;
}

/**
 * CSS variables derived from logo ("Apply logo colors") brand colours: the accent, the dark bands,
 * and a tint of the logo's hue on page and card backgrounds, in light and dark mode. A logo colour
 * that would vanish on a background is lightened or darkened until it shows.
 */
export function brandColorVars(templateKey: string, brand: BrandColors): Record<string, string> {
  const config = getTemplateThemeConfig(templateKey);
  if (!config) return {};
  // The logo's most colourful of the two; a white or grey second colour says little about the brand.
  const main = saturation(brand.accent) > saturation(brand.dominant) + 0.2 ? brand.accent : brand.dominant;
  const tinted = saturation(main) >= 0.2;
  const { defaults, variables, dark } = config;
  const vars: Record<string, string> = {};

  let accent = readable(main, defaults.bg!, "#000000");
  // Some designs use one accent for both modes, so it has to read on both backgrounds.
  if (dark && !dark.variables.accent) accent = readable(accent, dark.defaults.bg!, "#ffffff");
  vars[variables.accent!] = accent;

  const darkest = [brand.accent, brand.dominant].find((c) => relativeLuminance(c) < 0.05 && saturation(c) >= 0.2);
  const band = darkest ?? (tinted ? mix(main, "#000000", 0.75) : null);
  if (band) vars[variables.accent2!] = band;

  if (tinted) {
    // Photo and night stages carry white text, so their version of the hue stays deep.
    let stage = main;
    for (let step = 1; step <= 20 && relativeLuminance(stage) > 0.06; step++) stage = mix(main, "#000000", step / 20);
    vars[`--${templateKey}-stage`] = stage;
    vars[`--${templateKey}-stage-mid`] = mix(stage, "#000000", 0.55);
    vars[variables.bg!] = mix(defaults.bg!, main, 0.05);
    vars[variables.surface!] = mix(defaults.surface!, main, 0.09);
  }

  if (dark) {
    const bright = readable(main, dark.defaults.bg!, "#ffffff");
    if (dark.variables.accent) vars[dark.variables.accent] = bright;
    if (tinted) {
      vars[dark.variables.bg!] = mix(dark.defaults.bg!, bright, 0.07);
      vars[dark.variables.surface!] = mix(dark.defaults.surface!, bright, 0.13);
      if (dark.variables.accent2) vars[dark.variables.accent2] = mix(main, "#000000", 0.6);
    }
  }
  return vars;
}

/**
 * Saved palettes hold every colour, mostly untouched defaults. Over logo colours only the ones
 * somebody actually changed should win.
 */
export function paletteOverBrand(templateKey: string, colors: Record<string, string>): Record<string, string> {
  const config = getTemplateThemeConfig(templateKey);
  return Object.fromEntries(Object.entries(colors).filter(([key, value]) => {
    const def = key.startsWith("dark_") ? config?.dark?.defaults[key.slice(5)] : config?.defaults[key];
    return value.trim().toLowerCase() !== def?.toLowerCase();
  }));
}

/**
 * Returns inline CSS variables for a template root element.
 * - Uses `brand_colors` (from "Apply logo colors") as base.
 * - `theme_colors[templateKey]` (the palette editor) overrides specific variables.
 */
export function buildTemplateThemeStyle(
  templateKey: string,
  profile: { brand_colors?: unknown; theme_colors?: unknown },
): CSSProperties | undefined {
  const brand = getBrandColors(profile.brand_colors);
  const overrides = getThemeOverride(profile.theme_colors, templateKey);
  if (!brand && !overrides) return undefined;

  const style: Record<string, string> = {};
  if (brand) Object.assign(style, brandColorVars(templateKey, brand));
  if (overrides) Object.assign(style, toCssVarMap(templateKey, brand ? paletteOverBrand(templateKey, overrides) : overrides));

  return Object.keys(style).length ? (style as CSSProperties) : undefined;
}
