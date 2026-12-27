// "Knotless braids - 15k" → an item and its price. Reads prices the way owners type them, both in the
// signup price box and in the `price` field of a pasted AI answer. Pure: no imports from the app but types.
import { MAX_PRICE_KOBO, formatKobo } from "../businessData/price.ts";

export type Price = {
  kobo: number;
  /** "from ₦15,000", a range, or several prices: the real price depends on the order. */
  from: boolean;
  /** Whatever followed the amount: "per kg", "each", "home service extra". */
  note: string;
};
export type PriceListItem = { name: string; price: string };

export const MAX_PRICE_LIST_CHARS = 4000;
export const MAX_PRICE_LIST_ITEMS = 30;
const NAME_MAX = 60;

const FOREIGN = /[$£€]|\b(?:usd|gbp|eur|dollars?|pounds?|euros?)\b/i;
// 15,000 · 15000 · 3,500.50 · 15k · 2.5m, with or without ₦ / N / NGN / # / naira. Never "20W", "128GB" or "50%".
const AMOUNT = String.raw`(?<![\w.,])(₦|NGN|N(?=\s?\d)|#)?\s?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s?(k|m)?(?![\w%]|[.,]\d)(\s*naira\b)?`;
const FROM_BEFORE = /(?:\b(?:starting\s+(?:from|at)|starts?\s+(?:from|at)|from)\s*:?\s*)$/i;
const FROM_AFTER = /^\s*(?:\+|(?:and|&)\s+(?:above|up|more)|upwards?)\s*/i;

type Money = { start: number; end: number; naira: number; marked: boolean; phone: boolean };

function amounts(text: string): Money[] {
  return [...text.matchAll(new RegExp(AMOUNT, "gi"))].map((m) => {
    const [whole, currency, digits, decimals, scale, naira] = m;
    const lead = whole.length - whole.trimStart().length;
    return {
      start: m.index + lead,
      end: m.index + whole.length,
      naira: Number(digits!.replace(/,/g, "") + (decimals ?? "")) * (/^k$/i.test(scale ?? "") ? 1e3 : /^m$/i.test(scale ?? "") ? 1e6 : 1),
      marked: !!(currency || scale || naira || digits!.includes(",")),
      phone: /^0\d/.test(digits!),
    };
  });
}

/** Kobo, or null for amounts nobody would mean as a price in naira ("2", a 14-digit typo). */
function toKobo(m: Money): number | null {
  const kobo = Math.round(m.naira * 100);
  return !m.phone && kobo > 0 && kobo <= MAX_PRICE_KOBO && (m.marked || m.naira >= 100) ? kobo : null;
}

/** "10-20k" means 10k to 20k. */
const widen = (s: string) => s.replace(/(?<![\w.,])(\d{1,3}(?:\.\d+)?)([-–])(?=\d+(?:\.\d+)?\s?([km])\b)/gi, "$1$3$2");
const isYear = (m: Money) => !m.marked && m.naira >= 1950 && m.naira <= 2050 && m.naira !== 2000;
/** Nothing after the amount but its unit: "2500/plate", "2500 each". */
const UNIT_END = /^\s*(?:(?:\/|per\b|each\b).*)?\.?$/i;

const tidyNote = (s: string) => s.replace(/^[\s,;:.()\-–—]+|[\s,;:.()\-–—]+$/g, "").replace(/^\/\s*/, "per ").replace(/\s+/g, " ").slice(0, 80);

/** A price field on its own: "from ₦18,000", "₦5,000 per kg", "10k - 20k". Null when it is not a clear naira amount. */
export function readPrice(text: string): Price | null {
  if (FOREIGN.test(text)) return null;
  text = widen(text);
  const all = amounts(text);
  const first = all[0];
  const kobo = first ? toKobo(first) : null;
  if (!first || kobo === null) return null;
  const rest = text.slice(first.end);
  // More than one amount: a range, or a price per size. The first is only where it starts.
  if (all.slice(1).some((m) => toKobo(m) !== null)) return { kobo: Math.min(...all.map(toKobo).filter((k): k is number => k !== null)), from: true, note: text.replace(/\s+/g, " ").trim().slice(0, 80) };
  return { kobo, from: FROM_BEFORE.test(text.slice(0, first.start)) || FROM_AFTER.test(rest), note: tidyNote(rest.replace(FROM_AFTER, "")) };
}

/** A typed price as customers should read it: "15k" → "₦15,000". Ranges and anything unclear stay as typed. */
export function displayPrice(raw: string): string {
  const p = readPrice(raw);
  if (!p || (p.from && /\d/.test(p.note))) return raw.trim();
  return `${p.from ? "from " : ""}${formatKobo(p.kobo)}${p.note ? ` ${p.note}` : ""}`;
}

/** Splits one line into a name and the price text after it. Price "" when the line has no clear price. */
function splitPrice(raw: string): PriceListItem {
  const none = { name: raw, price: "" };
  const line = widen(raw);
  if (FOREIGN.test(line)) return none;
  const all = amounts(line).filter((m) => m.start > 0 && toKobo(m) !== null);
  // "Jollof rice 2000" has a price; "iPhone 15" and "Toyota Camry 2015" end in numbers that are not prices.
  const last = all[all.length - 1];
  const hit = all.filter((m) => m.marked).pop()
    ?? (last && UNIT_END.test(line.slice(last.end)) && !isYear(last) ? last : undefined);
  if (!hit) return none;
  let start = hit.start;
  const before = all[all.indexOf(hit) - 1];
  if (before && !isYear(before) && /^\s*(?:-|–|—|to)\s*$/i.test(line.slice(before.end, hit.start))) start = before.start;
  const from = FROM_BEFORE.exec(line.slice(0, start));
  if (from) start = from.index;
  const name = line.slice(0, start).replace(/(?:[\s,:=@(–—-]|\b(?:for|at|is|are|costs?)\s*$)+$/i, "").trim();
  return name ? { name, price: line.slice(start).trim().slice(0, 100) } : none;
}

/** "wig install" → "Wig install", but "iPhone 13" stays. */
const capital = (s: string) => (/^[a-z][A-Z]/.test(s) ? s : s.charAt(0).toUpperCase() + s.slice(1));
/** A delivery fee is a fact about the shop, and "ask us" is an answer: neither goes in a basket. */
const NOT_AN_ITEM = /^(?:(?:home\s+)?(?:delivery|shipping|transport(?:ation)?|dispatch)\b|(?:please\s+)?(?:ask|call|dm|message|contact)(?:\s+(?:us|me|for\s+price))?$|(?:price\s+)?(?:on\s+request|negotiable)$)/i;

/** What the owner sells: one per line, or several with commas between them. Sentences without a price are kept as notes. */
export function parsePriceList(text: string): { items: PriceListItem[]; notes: string } {
  const items: PriceListItem[] = [];
  const notes: string[] = [];
  const seen = new Set<string>();
  const add = (part: PriceListItem, raw: string, prose: boolean) => {
    const name = capital(part.name.replace(/\s+/g, " ").replace(/[.;]+$/, "").trim());
    if (!/[a-z]/i.test(name)) return;
    if (name.length > NAME_MAX || NOT_AN_ITEM.test(name) || (prose && !part.price)) return void notes.push(raw);
    if (seen.has(name.toLowerCase()) || items.length >= MAX_PRICE_LIST_ITEMS) return;
    seen.add(name.toLowerCase());
    items.push({ name, price: part.price });
  };
  for (const rawLine of text.slice(0, MAX_PRICE_LIST_CHARS).split(/\n+/)) {
    const line = rawLine.replace(/^\s*(?:[-*•·]|\d{1,2}[.)])\s+/, "").trim();
    if (!line) continue;
    const sentences = line.split(/(?<=[a-z0-9)]{2})\.\s+/i).filter(Boolean);
    for (const sentence of sentences) {
      const plain = sentence.replace(/^(?:we|i)\s+(?:also\s+)?(?:sell|do|make|offer|charge)\s+/i, "");
      const prose = sentences.length > 1 || plain !== sentence || /^(?:i|we|my|our|it|you|they)\b/i.test(sentence);
      // Commas inside 15,000 do not separate items.
      const parts = plain.split(/\s*;\s*|\s*,(?!\d{3}\b)\s*/).filter(Boolean);
      const split = parts.map(splitPrice);
      // "Cake, vanilla, 6 inches 15k" is one item: only a list where several parts carry a price (or none do) is split.
      const priced = split.filter((p) => p.price).length;
      if (!priced && prose) notes.push(sentence);
      else if (priced === 1) add(splitPrice(plain), sentence, prose);
      else split.forEach((p, i) => add(p, parts[i]!, prose));
    }
  }
  return { items, notes: notes.join("\n") };
}
