// "Increase all prices by 20%", "add ₦500 to everything": the model only says which way, by how much and
// for which products or list items (menu, services…). Everything else is worked out here, for each one
// and each option with its own price, so a price is never the model's arithmetic. Pure; relative imports only (Node test runner).
import { formatNaira } from "../shop/money.ts";
import { kindDefForTemplate } from "../businessData/kinds.ts";
import type { ListSnapshot } from "./listItems.ts";
import { ownerNumbers, priceToKobo, type ShopSnapshot, type SnapshotProduct } from "./shopAssistant.ts";

/** One stored price that will change: a product's, an option's own price, or an item's on one of the lists. */
export type PriceLine = {
  table: "products" | "product_variants" | "business_items";
  id: string;
  /** The product (or list item) it belongs to. */
  productId: string;
  label: string;
  /** Null when it had no price yet (only with `to`). */
  before: number | null;
  /** The exact new price, when the owner gave one (a new price list) instead of a percentage or an amount. */
  to?: number;
  /** The product's crossed-out "was" price; always null for an option. */
  was: number | null;
};

export type PriceAdjust = {
  direction: "up" | "down";
  percent: number;
  /** A fixed amount instead of a percentage ("add ₦500"), in kobo; `percent` is then 0. */
  amountKobo?: number | null;
  /** Round new prices to the nearest this many naira; 1 = whole naira. The owner can change it on the card. */
  roundTo: number;
  /** Every line carries its own exact new price; direction and percent mean nothing then. */
  exact?: true;
  lines: PriceLine[];
  /** Category names when the request was for categories, for the summary. */
  categories: string[];
  /** Every product in the shop, so the summary can say "all". */
  shopTotal: number;
  /** Names of the lists with a price in here ("Menu"), and how many priced items those lists hold. */
  lists?: string[];
  listTotal?: number;
};

type Change = Pick<PriceAdjust, "direction" | "percent" | "amountKobo">;

export type PriceGroup = {
  table: PriceLine["table"];
  ids: string[];
  before: number | null;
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
export function priceAfter(before: number, a: Change, roundTo: number): number {
  const sign = a.direction === "up" ? 1 : -1;
  const exact = a.amountKobo ? before + sign * a.amountKobo : (before * (100 + sign * a.percent)) / 100;
  for (const step of [roundTo * 100, 100, 1]) {
    const n = Math.round(exact / step) * step;
    if (n > 0 && (a.direction === "up" ? n > before : n < before)) return n;
  }
  return before;
}

const newPrice = (l: PriceLine, a: Change, roundTo: number): number => l.to ?? priceAfter(l.before ?? 0, a, roundTo);

/** A plain "20" could be a percentage or naira, so a small amount needs a money word or sign in the owner's text. */
function saidAmount(kobo: number, text: string): boolean {
  if (!ownerNumbers(text).has(kobo / 100)) return false;
  return kobo >= 10_000 || /₦|\bnaira\b|\bngn\b|\bn\d|\d\s?k\b/i.test(text);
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

const HOW_MUCH = "How much should the prices change by? For example, 20% or ₦500.";

/**
 * The price change the model asked for, or a sentence saying why not (shown to the model, and to the
 * owner when nothing else could be proposed). An unknown product, category or list refuses the whole
 * change: guessing could reprice more than the owner meant.
 */
export function shapePriceAdjust(
  raw: Record<string, unknown>,
  shop: ShopSnapshot | null | undefined,
  ownerText: string,
  lists?: ListSnapshot | null,
  templateKey = "",
): PriceAdjust | string {
  const products = shop?.products ?? [];
  const items = (lists?.items ?? []).filter((i) => i.priceKobo !== null && kindDefForTemplate(i.kind, templateKey).priceLabel !== null);
  if (products.length + items.length === 0) return "There are no prices saved in your shop or lists yet, so there is nothing to change.";
  const direction = raw.direction === "up" || raw.direction === "down" ? raw.direction : null;
  if (!direction) return "Should the prices go up or down?";

  const byAmount = raw.amount !== undefined && raw.amount !== null && raw.amount !== 0;
  const percent = byAmount ? 0 : percentOf(raw.percent);
  const amountKobo = byAmount ? priceToKobo(raw.amount) : null;
  if (byAmount && (amountKobo === null || percentOf(raw.percent) > 0 || !saidAmount(amountKobo, ownerText))) return HOW_MUCH;
  if (!byAmount && !ownerPercents(ownerText).has(percent)) return HOW_MUCH;
  if (!byAmount && (!(percent > 0) || percent > MAX_UP || (direction === "down" && percent >= 100))) return "I can't change prices by that much. What percentage would you like?";

  const categories = strings(raw.categories);
  const ids = strings(raw.productIds);
  const wanted = strings(raw.lists).map(lower);
  const all = raw.all === true;
  if (all === (categories.length + ids.length + wanted.length > 0)) return "Should I change every price, or only some? Tell me which ones.";
  const badList = wanted.find((l) => l !== "shop" && !(lists?.kinds as string[] | undefined)?.includes(l));
  if (badList) return "Which prices do you mean? Tell me the names, or say all of them.";
  const wholeShop = all || wanted.includes("shop");
  if (shop && shop.total > products.length && (wholeShop || categories.length)) return "Your shop has too many products for me to change in one go. Tell me a few products by name instead.";

  const known = shop?.categories ?? [];
  const named = [...categories, ...strings(raw.exceptCategories)];
  const badCategory = named.find((c) => !known.some((x) => lower(x) === lower(c)));
  if (badCategory) return `I couldn't find a category called “${badCategory.slice(0, 40)}” in your shop. Which one do you mean?`;
  const exceptIds = strings(raw.exceptProductIds);
  if ([...ids, ...exceptIds].some((id) => !products.some((p) => p.id === id) && !items.some((i) => i.id === id))) {
    return "I couldn't find one of those. Which ones do you mean?";
  }

  const inside = (p: SnapshotProduct, list: string[]) => p.category !== null && list.some((c) => lower(c) === lower(p.category!));
  const chosen = products.filter(
    (p) => (wholeShop || ids.includes(p.id) || inside(p, categories)) && !exceptIds.includes(p.id) && !inside(p, strings(raw.exceptCategories)),
  );
  const chosenItems = items.filter((i) => (all || wanted.includes(i.kind) || ids.includes(i.id)) && !exceptIds.includes(i.id));
  const change: Change = { direction, percent, ...(amountKobo ? { amountKobo } : {}) };
  // Free items stay free, and a price too small to move is left out.
  const priced = [
    ...chosen.flatMap(linesFor),
    ...chosenItems.map((i): PriceLine => ({ table: "business_items", id: i.id, productId: i.id, label: `${i.name}${i.active ? "" : " (hidden)"}`, before: i.priceKobo!, was: null })),
  ].filter((l): l is PriceLine & { before: number } => l.before !== null && l.before > 0);
  const tooCheap = direction === "down" && amountKobo ? priced.find((l) => l.before <= amountKobo) : undefined;
  if (tooCheap) return `“${tooCheap.label}” costs ${formatNaira(tooCheap.before)}, so taking ${formatNaira(amountKobo!)} off would make it free. Should I leave it out?`;
  const lines = priced.filter((l) => priceAfter(l.before, change, 1) !== l.before);
  if (lines.length === 0) return "I couldn't find any prices to change there. Which products do you mean?";
  if (lines.some((l) => priceAfter(l.before, change, 1) > MAX_PRICE_KOBO)) return "That would make a price too high. How much should the prices change by?";
  const roundTo = ROUND_STEPS.includes(Number(raw.roundTo)) ? Number(raw.roundTo) : 1;
  const kinds = [...new Set(chosenItems.filter((i) => i.priceKobo! > 0).map((i) => i.kind))];
  return {
    ...change,
    roundTo,
    lines,
    categories: ids.length || wholeShop ? [] : categories.map((c) => known.find((x) => lower(x) === lower(c))!),
    shopTotal: shop?.total ?? 0,
    ...(kinds.length ? { lists: kinds.map((k) => kindDefForTemplate(k, templateKey).plural), listTotal: items.filter((i) => kinds.includes(i.kind)).length } : {}),
  };
}

/** Exact new prices for things already in the shop or on a list. `said` is the owner's words plus their price list. */
export function shapeExactPrices(raw: unknown[], shop: ShopSnapshot | null | undefined, lists: ListSnapshot | null | undefined, templateKey: string, said: string): PriceAdjust | string {
  const given = ownerNumbers(said);
  const lines: PriceLine[] = [];
  const kinds = new Set<string>();
  for (const r of raw) {
    const { id, price } = (r && typeof r === "object" ? r : {}) as { id?: unknown; price?: unknown };
    const product = shop?.products.find((p) => p.id === id);
    const item = lists?.items.find((i) => i.id === id);
    const what = product ?? item;
    if (!what) return "I couldn't find one of those. Which ones do you mean?";
    const def = item ? kindDefForTemplate(item.kind, templateKey) : null;
    if (def && !def.priceLabel) continue;
    const to = priceToKobo(price);
    if (to === null || !(to > 0) || !given.has(to / 100)) return `What should the new price of “${what.name}” be?`;
    if (what.priceKobo === to || lines.some((l) => l.id === what.id)) continue;
    if (def) kinds.add(def.plural);
    lines.push({ table: product ? "products" : "business_items", id: what.id, productId: what.id, label: `${what.name}${what.active ? "" : " (hidden)"}`, before: what.priceKobo, was: product?.compareAtKobo ?? null, to });
  }
  if (!lines.length) return "Those prices are already what you have now.";
  return { direction: "up", percent: 0, roundTo: 1, exact: true, lines, categories: [], shopTotal: shop?.total ?? 0, ...(kinds.size ? { lists: [...kinds] } : {}) };
}

/** Written from the change itself, never by the model, so the card cannot say one thing and do another. */
export function describePriceAdjust(a: PriceAdjust): string {
  const names = (list: boolean) => new Set(a.lines.filter((l) => (l.table === "business_items") === list).map((l) => l.productId)).size;
  const [count, listed] = [names(false), names(true)];
  const products = `${count} product${count === 1 ? "" : "s"}`;
  const items = `${listed} item${listed === 1 ? "" : "s"} in ${(a.lists ?? []).join(" and ") || "your lists"}`;
  const inShop = !count ? ""
    : count === a.shopTotal && count > 1 ? `all ${products}`
      : a.categories.length ? `${products} in ${a.categories.join(" and ")}`
        : products;
  const inLists = !listed ? "" : listed === a.listTotal && listed > 1 ? `all ${items}` : items;
  const where = count + listed === 1 ? `“${a.lines[0]!.label.split(" · ")[0]}”` : [inShop, inLists].filter(Boolean).join(" and ");
  if (a.exact) return `Set ${a.lines.length === 1 ? "a new price" : "new prices"} on ${where}`;
  return `${a.direction === "up" ? "Raise" : "Lower"} prices by ${a.amountKobo ? formatNaira(a.amountKobo) : `${a.percent}%`} on ${where}`;
}

/** Each price before and after, as text. */
export function priceChanges(a: PriceAdjust, roundTo = a.roundTo): Array<{ id: string; label: string; before: string; after: string }> {
  return a.lines.map((l) => ({ id: l.id, label: l.label, before: l.before === null ? "no price" : formatNaira(l.before), after: formatNaira(newPrice(l, a, roundTo)) }));
}

function clearedWas(l: PriceLine, after: number): number | null {
  return l.was !== null && after >= l.was ? l.was : null;
}

/** Products whose "was" price goes, because the new price is no longer lower than it. */
export function wasPricesRemoved(a: PriceAdjust, roundTo = a.roundTo): number {
  return a.lines.filter((l) => clearedWas(l, newPrice(l, a, roundTo)) !== null).length;
}

/** Rows that change from the same price to the same price are written together. */
export function priceGroups(a: PriceAdjust, roundTo = a.roundTo): PriceGroup[] {
  const groups = new Map<string, PriceGroup[]>();
  for (const l of a.lines) {
    const after = newPrice(l, a, roundTo);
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
