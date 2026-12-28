/**
 * Pure helpers for the glass shop designs (no React, no "@/" imports: loaded by the Node test runner).
 *
 * Products have no spare columns, so anything a design shows beyond name, price and photos comes from the
 * description: a line written as "Label: value" ("Mood: Floral", "Width: 210cm") becomes a fact.
 */

export type Fact = { label: string; value: string };
export type Described = { lead: string; body: string[]; facts: Fact[] };

const FACT = /^([\p{L}][\p{L}\p{N} '’&/()-]{0,27}?)\s*:\s+(\S.{0,159})$/u;

export function describe(description: string | null | undefined): Described {
  const facts: Fact[] = [];
  const body: string[] = [];
  for (const para of (description ?? "").split(/\r?\n\s*\r?\n/)) {
    const text: string[] = [];
    for (const raw of para.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      const m = line.match(FACT);
      if (m) facts.push({ label: m[1]!.trim(), value: m[2]!.trim() });
      else text.push(line);
    }
    if (text.length) body.push(text.join("\n"));
  }
  const first = (body[0] ?? "").replace(/\s+/g, " ").trim();
  const sentence = first.match(/^(.+?[.!?])(?:\s|$)/)?.[1] ?? first;
  const lead = sentence.length <= 160 ? sentence : `${sentence.slice(0, 157).replace(/\s+\S*$/, "")}…`;
  return { lead, body, facts };
}

/** Longest search prompt that still shows whole on a phone. */
const SEARCH_CHARS = 26;

/** The search prompt, from the shop's own stocked categories ("Search Earrings, Rings"), so no design's trade shows up on another. */
export function searchPrompt(shop: { categories: Array<{ id: string; name: string; position: number }>; products: Array<{ categoryId: string | null }> } | null | undefined): string {
  let text = "";
  for (const c of [...(shop?.categories ?? [])].sort((a, b) => a.position - b.position)) {
    const name = c.name.trim();
    if (!name || !shop!.products.some((p) => p.categoryId === c.id)) continue;
    const next = text ? `${text}, ${name}` : `Search ${name}`;
    if (next.length <= SEARCH_CHARS) text = next;
  }
  return text || "Search the shop";
}

/**
 * How many bar links fit, counted from the first; the rest go under "More", which needs room of its own.
 * `room` is the width a row of links may take. A split bar has two such rows, one each side of the brand:
 * `left` is how many stand before it, as near half as the widths allow.
 */
export function fitNav(widths: number[], moreWidth: number, gap: number, room: number, split = false): { count: number; left: number } {
  const row = (list: number[]) => list.reduce((sum, w) => sum + w, 0) + gap * Math.max(0, list.length - 1);
  for (let count = widths.length; count > 0; count--) {
    const more = count < widths.length ? [moreWidth] : [];
    const half = Math.ceil(count / 2);
    const lefts = split ? Array.from({ length: count + 1 }, (_, i) => i).sort((a, b) => Math.abs(a - half) - Math.abs(b - half)) : [0];
    const left = lefts.find((n) => row(widths.slice(0, n)) <= room && row([...widths.slice(n, count), ...more]) <= room);
    if (left !== undefined) return { count, left };
  }
  return { count: 0, left: 0 };
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function factOf(facts: Fact[], ...labels: string[]): string {
  for (const l of labels) {
    const hit = facts.find((f) => same(f.label, l));
    if (hit) return hit.value;
  }
  return "";
}

type Sellable = {
  description: string | null;
  variants: Array<{ options: Record<string, string> }>;
};

/** Every value a product carries for a label, from its facts ("Mood: Floral, Fresh") or its options. */
export function valuesOf(product: Sellable, labels: string[]): string[] {
  const out: string[] = [];
  const add = (v: string) => {
    const t = v.trim();
    if (t && !out.some((x) => same(x, t))) out.push(t);
  };
  for (const f of describe(product.description).facts) {
    if (labels.some((l) => same(l, f.label))) f.value.split(/,|;/).forEach(add);
  }
  for (const v of product.variants) {
    for (const [name, value] of Object.entries(v.options)) if (labels.some((l) => same(l, name))) add(value);
  }
  return out;
}

/** The distinct values across a catalogue, in the order products list them (numbers low to high). */
export function groupValues(products: Sellable[], labels: string[]): Array<{ value: string; count: number }> {
  const out: Array<{ value: string; count: number }> = [];
  for (const p of products) {
    for (const value of valuesOf(p, labels)) {
      const hit = out.find((x) => same(x.value, value));
      if (hit) hit.count += 1;
      else out.push({ value, count: 1 });
    }
  }
  return out.sort((a, b) => lowToHigh(a.value, b.value));
}

/** Ages, sizes and storage read low to high, with words such as "All ages" last. Lists without numbers keep their order. */
export function lowToHigh(a: string, b: string): number {
  const n = (v: string) => Number(v.match(/\d+(?:\.\d+)?/)?.[0] ?? Infinity);
  const [x, y] = [n(a), n(b)];
  return x === y ? 0 : x - y;
}

export function hasValue(product: Sellable, labels: string[], value: string): boolean {
  return valuesOf(product, labels).some((v) => same(v, value));
}

/** Facts that drive a feature of their own rather than being read as details. */
const QUIET = ["pin", "engraving", "gift card", "card message", "contains"];
const NOTE_STAGES: Array<{ stage: string; labels: string[] }> = [
  { stage: "First", labels: ["First", "Top notes", "Top"] },
  { stage: "Then", labels: ["Then", "Heart notes", "Heart", "Middle notes", "Middle"] },
  { stage: "Stays", labels: ["Stays", "Base notes", "Base", "Dry down"] },
];

/** How a scent wears through the day. Empty unless the product names at least two stages. */
export function scentNotes(facts: Fact[]): Fact[] {
  const out = NOTE_STAGES.map((s) => ({ label: s.stage, value: factOf(facts, ...s.labels) })).filter((n) => n.value);
  return out.length >= 2 ? out : [];
}

/** Facts to read on the product page, less those shown as notes or features. */
export function detailFacts(facts: Fact[]): Fact[] {
  const notes = scentNotes(facts).length ? NOTE_STAGES.flatMap((s) => s.labels) : [];
  return facts.filter((f) => ![...QUIET, ...notes].some((l) => same(l, f.label)));
}

/** "210cm", "2.1 m", "84 inches" as centimetres. Null when there is no measurement. A bare number is cm. */
export function toCm(value: string): number | null {
  const m = value.replace(/,/g, "").match(/(\d+(?:\.\d+)?)\s*(mm|cm|m|inches|inch|in|"|ft|feet)?(?![a-z])/i);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = (m[2] ?? "cm").toLowerCase();
  const per = unit === "mm" ? 0.1 : unit === "cm" ? 1 : unit === "m" ? 100 : unit === "ft" || unit === "feet" ? 30.48 : 2.54;
  const cm = Math.round(n * per);
  return cm > 0 ? cm : null;
}

export function widthCm(product: Sellable): number | null {
  const v = factOf(describe(product.description).facts, "Width", "Wide");
  return v ? toCm(v) : null;
}

export type Fit = { fits: boolean; spare: number };
export function fitCheck(wall: number, width: number): Fit {
  return { fits: wall >= width, spare: Math.abs(wall - width) };
}

/** "up to 12 letters" -> 12. A product that says "Engraving: yes" gets the default. */
export function letterLimit(value: string, fallback: number, max: number): number {
  const n = Number(value.match(/\d+/)?.[0] ?? fallback);
  return Math.min(max, Math.max(1, n || fallback));
}

export type Point = { x: number; y: number };

/** "53%, 45%" -> { x: 53, y: 45 }: where on the room photo a product's price pin sits. */
export function pinOf(value: string): Point | null {
  const m = value.match(/^\s*(\d{1,3}(?:\.\d+)?)\s*%?\s*[,x ]\s*(\d{1,3}(?:\.\d+)?)\s*%?\s*$/i);
  if (!m) return null;
  const p = { x: Number(m[1]), y: Number(m[2]) };
  return p.x <= 100 && p.y <= 100 ? p : null;
}

/** Where a point of a photo lands inside a box the photo covers (object-fit: cover), in px. */
export function coverPoint(box: { w: number; h: number }, photo: { w: number; h: number }, focal: Point, at: Point): Point | null {
  if (!box.w || !box.h || !photo.w || !photo.h) return null;
  const scale = Math.max(box.w / photo.w, box.h / photo.h);
  const w = photo.w * scale;
  const h = photo.h * scale;
  return {
    x: (box.w - w) * (focal.x / 100) + w * (at.x / 100),
    y: (box.h - h) * (focal.y / 100) + h * (at.y / 100),
  };
}

const SWATCHES: Record<string, string> = {
  pink: "#e2378f", gold: "#f3b51b", teal: "#0a8f96", plain: "#d9b98f", kraft: "#c99a63", red: "#d3222a", blue: "#2459d3", navy: "#17264f",
  green: "#1f8a4c", purple: "#7a35c9", lilac: "#c3a3ea", orange: "#ef7a1a", yellow: "#ffd23f", black: "#161616", white: "#ffffff", silver: "#c4c9d1",
  grey: "#8b9097", gray: "#8b9097", brown: "#7a4a2b", cream: "#f4ead5", beige: "#dcc9a8", tan: "#c79a6b", mustard: "#d9a21b", oak: "#c89b62",
  walnut: "#6a452c", "rose gold": "#d9a08b", maroon: "#6d1a2c", wine: "#5c1a2b", mint: "#a9e2c5", peach: "#ffc2a1",
};

/** A paint colour for an option value, when its name (or its last word) is a colour. */
export function swatchOf(value: string): string | null {
  const v = value.trim().toLowerCase();
  return SWATCHES[v] ?? SWATCHES[v.split(/\s+/).slice(-1)[0] ?? ""] ?? null;
}

/** Blurred backdrops need no detail, so stock photos are asked for small. Other addresses are left alone. */
export function smallPhoto(url: string, width = 480): string {
  return /^https:\/\/images\.unsplash\.com\//.test(url) ? url.replace(/([?&]w=)\d+/, `$1${width}`) : url;
}

/** Comparison rows for two products: every label either of them has, in the first one's order. */
export function compareRows(a: Sellable, b: Sellable): Array<{ label: string; a: string; b: string }> {
  const read = (p: Sellable): Fact[] => {
    const facts = detailFacts(describe(p.description).facts).map((f) => ({ ...f }));
    for (const v of p.variants) {
      for (const [label, value] of Object.entries(v.options)) {
        const hit = facts.find((f) => same(f.label, label));
        if (!hit) facts.push({ label, value });
        else if (!hit.value.split(", ").some((x) => same(x, value))) hit.value += `, ${value}`;
      }
    }
    return facts;
  };
  const [x, y] = [read(a), read(b)];
  const labels = [...x, ...y].map((f) => f.label).filter((l, i, all) => all.findIndex((o) => same(o, l)) === i);
  return labels.map((label) => ({ label, a: factOf(x, label), b: factOf(y, label) }));
}

/** Words a shopper adds to one item: an engraving, or the message on a gift card. */
export type Personal = { productId: string; variantId: string | null; label: string; text: string };

export const PERSONAL_MAX = 160;
/** The order's notes field holds 500 characters; the shopper keeps at least 100 of them. */
export const NOTES_TOTAL = 500;
export const PERSONAL_TOTAL = 400;

export function parsePersonal(raw: string | null): Personal[] {
  if (!raw) return [];
  try {
    const list: unknown = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list.filter(
      (n): n is Personal =>
        !!n && typeof n === "object" && typeof n.productId === "string" && (n.variantId === null || typeof n.variantId === "string") &&
        typeof n.label === "string" && typeof n.text === "string" && n.text.length > 0 && n.text.length <= PERSONAL_MAX,
    );
  } catch {
    return [];
  }
}

export function personalLine(name: string, n: Pick<Personal, "label" | "text">): string {
  return `${name}: ${n.label} “${n.text.replace(/\s+/g, " ").trim()}”`;
}

/** The order's notes: each item's words first, then whatever the shopper typed. Never over the limit. */
export function orderNotes(lines: string[], typed: string): string {
  const personal = lines.join("; ");
  const room = NOTES_TOTAL - personal.length - (personal ? 2 : 0);
  const rest = typed.trim().slice(0, Math.max(0, room));
  return [personal, rest].filter(Boolean).join("; ");
}
