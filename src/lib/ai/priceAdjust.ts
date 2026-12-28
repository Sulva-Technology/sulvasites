// "Increase all prices by 20%": the model only says which way, by what percentage and for which
// products. Everything else is worked out here, for each product and each option with its own price, so
// a price is never the model's arithmetic. Pure; relative imports only (Node test runner).
import { formatNaira } from "../shop/money.ts";
import type { ShopSnapshot, SnapshotProduct } from "./shopAssistant.ts";

/** One stored price that will change: a product's, or an option's own price. */
export type PriceLine = {
  table: "products" | "product_variants";
  id: string;
  productId: string;
  label: string;
  before: number;
  /** The product's crossed-out "was" price; always null for an option. */
  was: number | null;
};

export type PriceAdjust = {
  direction: "up" | "down";
  percent: number;
  /** Round new prices to the nearest this many naira; 1 = whole naira. The owner can change it on the card. */
  roundTo: number;
  lines: PriceLine[];
  /** Category names when the request was for categories, for the summary. */
  categories: string[];
  /** Every product in the shop, so the summary can say "all". */
  shopTotal: number;
};

export type PriceGroup = {
  table: PriceLine["table"];
  ids: string[];
  before: number;
  after: number;
  /** Set when the new price reaches the "was" price, which is then removed: it is no longer a reduction. */
  clearedWas: number | null;
};

const ROUND_STEPS = [1, 5, 10, 50, 100, 500, 1000];
const MAX_UP = 1000;
const MAX_PRICE_KOBO = 100_000_000_000; // same ceiling as a typed price (shopAssistant.ts)
/** Ids per request: they travel in the web address, which has a length limit. */
const IDS_PER_GROUP = 100;

const WORDS: Record<string, number> = {
  five: 5, ten: 10, fifteen: 15, twenty: 20, "twenty five": 25, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
};
const PERCENT_WORD = /%|\bper\s?cent\b|\bpct\b/i;

/** Every percentage in the owner's own words: "20%", "7.5 percent", "twenty percent", "double", "half". */
export function ownerPercents(text: string): Set<number> {
  const out = new Set<number>();
  for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s*(?:%|per\s?cent\b|pct\b)/gi)) out.add(Number(m[1]));
  for (const m of text.matchAll(/\b([a-z]+(?:[\s-][a-z]+)?)\s+per\s?cent\b/gi)) {
    const phrase = m[1]!.toLowerCase().replace(/[\s-]+/g, " ");
    const n = WORDS[phrase] ?? WORDS[phrase.split(" ").pop()!];
    if (n) out.add(n);
  }
  if (/\bdoubl(e|ing)\b/i.test(text)) out.add(100);
  if (/\bhal(f|ve)\b/i.test(text)) out.add(50);
  // "Increase by 20" … "yes, percent": the number and the word came in different messages.
  if (out.size === 0 && PERCENT_WORD.test(text)) for (const m of text.matchAll(/\b\d{1,3}(?:\.\d+)?\b/g)) out.add(Number(m[0]));
  return out;
}

/** The new price in kobo. Rounding never undoes the change, turns it round or makes something free. */
export function priceAfter(before: number, a: Pick<PriceAdjust, "direction" | "percent">, roundTo: number): number {
  const exact = (before * (a.direction === "up" ? 100 + a.percent : 100 - a.percent)) / 100;
  for (const step of [roundTo * 100, 100, 1]) {
    const n = Math.round(exact / step) * step;
    if (n > 0 && (a.direction === "up" ? n > before : n < before)) return n;
  }
  return before;
}

const lower = (s: string) => s.trim().toLowerCase();
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()) : []);

function percentOf(v: unknown): number {
  return typeof v === "number" ? v : typeof v === "string" && /^\s*\d+(\.\d+)?\s*%?\s*$/.test(v) ? Number(v.replace("%", "")) : NaN;
}

function linesFor(p: SnapshotProduct): PriceLine[] {
  const name = `${p.name}${p.active ? "" : " (hidden)"}`;
  const lines: PriceLine[] = [{ table: "products", id: p.id, productId: p.id, label: name, before: p.priceKobo, was: p.compareAtKobo }];
  for (const v of p.variants) {
    if (v.priceKobo === null) continue; // sold at the product's own price
    lines.push({ table: "product_variants", id: v.id, productId: p.id, label: `${name} · ${Object.values(v.options).join(" / ") || "option"}`, before: v.priceKobo, was: null });
  }
  return lines;
}

/**
 * The price change the model asked for, or a sentence saying why not (shown to the model, and to the
 * owner when nothing else could be proposed). An unknown product or category refuses the whole change:
 * guessing could reprice more of the shop than the owner meant.
 */
export function shapePriceAdjust(raw: Record<string, unknown>, shop: ShopSnapshot, ownerText: string): PriceAdjust | string {
  if (shop.products.length === 0) return "There are no products in your shop yet, so there are no shop prices to change.";
  const direction = raw.direction === "up" || raw.direction === "down" ? raw.direction : null;
  if (!direction) return "Should the prices go up or down?";
  const percent = percentOf(raw.percent);
  if (!ownerPercents(ownerText).has(percent)) return "What percentage should the prices change by? For example, 20%.";
  if (!(percent > 0) || percent > MAX_UP || (direction === "down" && percent >= 100)) return "I can't change prices by that much. What percentage would you like?";

  const categories = strings(raw.categories);
  const ids = strings(raw.productIds);
  const all = raw.all === true;
  if (all === (categories.length + ids.length > 0)) return "Should I change every product, or only some? Tell me which ones.";
  if (shop.total > shop.products.length && ids.length === 0) return "Your shop has too many products for me to change in one go. Tell me a few products by name instead.";

  const named = [...categories, ...strings(raw.exceptCategories)];
  const badCategory = named.find((c) => !shop.categories.some((x) => lower(x) === lower(c)));
  if (badCategory) return `I couldn't find a category called “${badCategory.slice(0, 40)}” in your shop. Which one do you mean?`;
  const exceptIds = strings(raw.exceptProductIds);
  if ([...ids, ...exceptIds].some((id) => !shop.products.some((p) => p.id === id))) return "I couldn't find one of those products in your shop. Which products do you mean?";

  const inside = (p: SnapshotProduct, list: string[]) => p.category !== null && list.some((c) => lower(c) === lower(p.category!));
  const chosen = shop.products.filter(
    (p) => (all || ids.includes(p.id) || inside(p, categories)) && !exceptIds.includes(p.id) && !inside(p, strings(raw.exceptCategories)),
  );
  const change = { direction, percent } as const;
  // Free items stay free, and a price too small to move is left out.
  const lines = chosen.flatMap(linesFor).filter((l) => l.before > 0 && priceAfter(l.before, change, 1) !== l.before);
  if (lines.length === 0) return "I couldn't find any prices to change there. Which products do you mean?";
  if (lines.some((l) => priceAfter(l.before, change, 1) > MAX_PRICE_KOBO)) return "That would make a price too high. What percentage would you like?";
  const roundTo = ROUND_STEPS.includes(Number(raw.roundTo)) ? Number(raw.roundTo) : 1;
  return {
    ...change,
    roundTo,
    lines,
    categories: ids.length ? [] : categories.map((c) => shop.categories.find((x) => lower(x) === lower(c))!),
    shopTotal: shop.total,
  };
}

/** Written from the change itself, never by the model, so the card cannot say one thing and do another. */
export function describePriceAdjust(a: PriceAdjust): string {
  const count = new Set(a.lines.map((l) => l.productId)).size;
  const products = `${count} product${count === 1 ? "" : "s"}`;
  const where =
    count === 1 ? `“${a.lines[0]!.label.split(" · ")[0]}”`
      : count === a.shopTotal ? `all ${products}`
        : a.categories.length ? `${products} in ${a.categories.join(" and ")}`
          : products;
  return `${a.direction === "up" ? "Raise" : "Lower"} prices by ${a.percent}% on ${where}`;
}

/** Each price before and after, as text. */
export function priceChanges(a: PriceAdjust, roundTo = a.roundTo): Array<{ id: string; label: string; before: string; after: string }> {
  return a.lines.map((l) => ({ id: l.id, label: l.label, before: formatNaira(l.before), after: formatNaira(priceAfter(l.before, a, roundTo)) }));
}

function clearedWas(l: PriceLine, after: number): number | null {
  return l.was !== null && after >= l.was ? l.was : null;
}

/** Products whose "was" price goes, because the new price is no longer lower than it. */
export function wasPricesRemoved(a: PriceAdjust, roundTo = a.roundTo): number {
  return a.lines.filter((l) => clearedWas(l, priceAfter(l.before, a, roundTo)) !== null).length;
}

/** Rows that change from the same price to the same price are written together. */
export function priceGroups(a: PriceAdjust, roundTo = a.roundTo): PriceGroup[] {
  const groups = new Map<string, PriceGroup[]>();
  for (const l of a.lines) {
    const after = priceAfter(l.before, a, roundTo);
    const cleared = clearedWas(l, after);
    const key = `${l.table}|${l.before}|${after}|${cleared}`;
    const list = groups.get(key) ?? [];
    let last = list.at(-1);
    if (!last || last.ids.length >= IDS_PER_GROUP) list.push((last = { table: l.table, ids: [], before: l.before, after, clearedWas: cleared }));
    last.ids.push(l.id);
    groups.set(key, list);
  }
  return [...groups.values()].flat();
}
