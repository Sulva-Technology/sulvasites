// The owner's lists (menu, services, timetable, doctors, programmes, packages, projects) for "Ask AI":
// what the model sees of them, and how its changes are checked before the owner is shown them. The same
// rules as the dashboard's list manager apply (businessData/validate.ts). Pure; relative imports only
// (Node test runner).
import { kindDefForTemplate, kindsForTemplate, type KindDef, type SectionTarget } from "../businessData/kinds.ts";
import { seedFromPages } from "../businessData/seed.ts";
import { isBusinessKind, type BusinessItemInput, type BusinessKind } from "../businessData/types.ts";
import { itemToForm, parseItemForm, type RawItemForm } from "../businessData/validate.ts";
import type { PageData } from "../pageSchema.ts";
import { formatNaira } from "../shop/money.ts";
import { cleanCopyField, fitSentence, type CopyFacts } from "./quality.ts";
import { ownerNumbers, priceToKobo } from "./shopAssistant.ts";

export type ListItem = {
  id: string;
  kind: BusinessKind;
  position: number;
  name: string;
  priceKobo: number | null;
  data: Record<string, unknown>;
  active: boolean;
};

export type ListSnapshot = {
  /** The lists this site's design uses, in the order the dashboard shows them. */
  kinds: BusinessKind[];
  items: ListItem[];
  /** Parts of the site the owner has hidden, so a list there does not show. */
  hidden: SectionTarget[];
};

/** Fields of one item that change, before and after. `data` keys sit beside name, price and active. */
export type ItemFields = { name?: string; priceKobo?: number | null; active?: boolean; data?: Record<string, unknown> };

export type NewItems = {
  kind: BusinessKind;
  /** "Menu", for the card. */
  listLabel: string;
  items: BusinessItemInput[];
  /** What the page already shows in this place. A list replaces it, so these come along unless the owner says no. */
  keep: BusinessItemInput[];
  /** Items the page shows now that cannot come along (a class with no day or time, say), so they stop showing. */
  dropped: number;
};

export const MAX_NEW_ITEMS = 80;
export const MAX_LIST_ITEMS = 1000;
/** Shown on one page of the public site (businessData/load.server.ts). */
const MAX_PER_LIST = 500;
const LIST_BUDGET = 11000;

const lower = (s: string) => s.trim().toLowerCase();
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** business_items rows into the compact list the assistant works with. Unusable rows are skipped. */
export function listsFromRows(templateKey: string, rows: Record<string, unknown>[], hidden: SectionTarget[] = []): ListSnapshot {
  const kinds = kindsForTemplate(templateKey);
  const items = rows.flatMap((r): ListItem[] => {
    if (typeof r.id !== "string" || typeof r.name !== "string" || !isBusinessKind(r.kind) || !kinds.includes(r.kind)) return [];
    return [{
      id: r.id, kind: r.kind, position: Number(r.position) || 0, name: r.name,
      priceKobo: r.price_kobo == null ? null : Number(r.price_kobo),
      data: record(r.data) ? r.data : {}, active: r.active !== false,
    }];
  });
  return { kinds, items, hidden };
}

/** The parts of the pages that a list fills by itself. Editing the words there would change nothing visitors see. */
export function filledByLists(lists: ListSnapshot | null | undefined, templateKey: string): Partial<Record<SectionTarget, string>> {
  const out: Partial<Record<SectionTarget, string>> = {};
  for (const kind of lists?.kinds ?? []) {
    const def = kindDefForTemplate(kind, templateKey);
    if (!out[def.target] && !lists!.hidden.includes(def.target) && lists!.items.some((i) => i.kind === kind && i.active)) out[def.target] = def.plural;
  }
  return out;
}

const fieldHelp = (def: KindDef) =>
  def.fields
    .filter((f) => f.type !== "image" && f.type !== "images")
    .map((f) => {
      const options = f.options?.map((o) => o.value).join("|");
      return `${f.key}${f.required ? " (required)" : ""}${f.type === "tags" ? `: list of ${options}` : options ? `: ${options}` : f.type === "time" ? ": 24-hour time such as 18:30" : ""}`;
    })
    .join("; ");

/** The lists as plain lines: ids first, so the model can point at an exact item. */
export function renderLists(lists: ListSnapshot | null | undefined, templateKey: string): string {
  if (!lists) return "LISTS: not available right now.";
  if (!lists.kinds.length) return "LISTS: this design has none.";
  const out: string[] = [];
  let used = 0;
  for (const kind of lists.kinds) {
    const def = kindDefForTemplate(kind, templateKey);
    const mine = lists.items.filter((i) => i.kind === kind);
    out.push(
      `LIST kind=${kind} "${def.plural}": ${mine.length ? `${mine.length} item(s)` : "empty, so the page shows its own text there"}. One item is a ${def.singular.toLowerCase()}.` +
        `${def.priceLabel ? "" : " It has no price."} Fields: ${fieldHelp(def)}.${
          lists.hidden.includes(def.target) ? " The owner has hidden this part of the site." : mine.some((i) => i.active) ? ` These fill the ${def.target} part of the pages, so change them here, not with edit_section.` : ""
        }`,
    );
    let shown = 0;
    for (const it of mine) {
      const extra = def.fields.flatMap((f) => {
        const v = it.data[f.key];
        if (f.type === "image" || f.type === "images") return (Array.isArray(v) ? v.length : v) ? ["has photo"] : [];
        const s = Array.isArray(v) ? v.join(", ") : typeof v === "string" ? v : "";
        return s ? [`${f.key}: ${s.replace(/\s+/g, " ").slice(0, 90)}`] : [];
      });
      const line = `  ITEM id=${it.id} "${it.name}"${it.priceKobo === null ? "" : ` ${formatNaira(it.priceKobo)}`}${it.active ? "" : " (hidden)"}${extra.length ? ` | ${extra.join(" | ")}` : ""}`;
      if (used + line.length > LIST_BUDGET) break;
      used += line.length;
      shown++;
      out.push(line);
    }
    if (shown < mine.length) out.push(`  …and ${mine.length - shown} more, not listed.`);
  }
  return out.join("\n");
}

/** Values the model gave for the kind's fields, cleaned. Photos come only from the owner's own files. */
function rawFields(def: KindDef, raw: Record<string, unknown>, facts: CopyFacts): RawItemForm["fields"] {
  const out: RawItemForm["fields"] = {};
  const from = record(raw.fields) ? { ...raw, ...raw.fields } : raw;
  for (const f of def.fields) {
    if (!(f.key in from) || f.type === "image" || f.type === "images") continue;
    const v = from[f.key];
    if (f.type === "tags") out[f.key] = Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!f.options?.some((o) => o.value === x)) : [];
    else if (f.type === "textarea") out[f.key] = v === "" ? "" : fitSentence(cleanCopyField(text(v, 2000), "description", facts), f.max ?? 500);
    else if (f.type === "select") out[f.key] = f.options?.find((o) => [lower(o.value), lower(o.label)].includes(lower(text(v, 40))))?.value ?? "";
    else out[f.key] = text(v, f.max ?? 120);
  }
  return out;
}

/** The price as the owner (or their price list) gave it; "unsaid" when nobody gave that figure. */
function givenPrice(v: unknown, said: Set<number>): number | null | "unsaid" {
  if (v === null || v === undefined || v === "" || v === 0) return null;
  const kobo = priceToKobo(v);
  return kobo !== null && said.has(kobo / 100) ? kobo : "unsaid";
}

const naira = (kobo: number | null) => (kobo === null ? "" : String(kobo / 100));

function pickKind(lists: ListSnapshot, raw: unknown): BusinessKind | null {
  if (typeof raw === "string" && (lists.kinds as string[]).includes(raw)) return raw as BusinessKind;
  return lists.kinds.length === 1 ? lists.kinds[0]! : null;
}

type Shared = {
  lists: ListSnapshot; templateKey: string;
  /** The owner's words, plus the text read from a price list they attached. */
  said: string;
  facts: CopyFacts;
  photoUrl: (n: unknown) => string | null;
  /** Items already added in this answer, so two changes never add the same one. */
  taken?: Set<string>;
};

/** New items for one list, or a sentence saying why not. One bad price refuses them all: a guessed price could be sold at. */
export function shapeNewItems(raw: Record<string, unknown>, s: Shared, pages: PageData[]): NewItems | string {
  if (!s.lists.kinds.length) return "Your website's design has no menu or services list. I can add this to a page, or to your shop if it is something you sell. Which would you like?";
  const kind = pickKind(s.lists, raw.kind);
  if (!kind) return `Which list should this go in: ${s.lists.kinds.map((k) => kindDefForTemplate(k, s.templateKey).plural).join(" or ")}?`;
  const def = kindDefForTemplate(kind, s.templateKey);
  const mine = s.lists.items.filter((i) => i.kind === kind);
  const said = ownerNumbers(s.said);
  const slot = (name: string, data: Record<string, unknown>) => (kind === "timetable_slot" ? `${lower(name)}|${String(data.day)}|${String(data.start)}` : lower(name));
  const taken = new Set([...mine.map((i) => slot(i.name, i.data)), ...(s.taken ?? [])]);
  const items: BusinessItemInput[] = [];
  const list = (Array.isArray(raw.items) ? raw.items : record(raw.item) ? [raw.item] : []).filter(record);
  if (list.length > MAX_NEW_ITEMS) return `That is a long list. Send me up to ${MAX_NEW_ITEMS} at a time and I'll add them all.`;
  for (const r of list) {
    const name = text(r.name, 120);
    if (!name) continue;
    const price = def.priceLabel ? givenPrice(r.price, said) : null;
    if (price === "unsaid") return `What is the price of “${name}”? I couldn't find that figure in what you sent.`;
    const fields = rawFields(def, r, s.facts);
    const photo = s.photoUrl(r.photo);
    const photoField = def.fields.find((f) => f.type === "image" || f.type === "images");
    if (photo && photoField) fields[photoField.key] = photoField.type === "images" ? [photo] : photo;
    const parsed = parseItemForm(kind, s.templateKey, { name, price: naira(price), fields, active: true }, def);
    if (!parsed.ok) return `I need a little more for “${name}”: ${Object.values(parsed.errors)[0]}`;
    const key = slot(name, parsed.value.data);
    if (taken.has(key)) continue;
    taken.add(key);
    s.taken?.add(key);
    items.push(parsed.value);
  }
  if (!items.length) return list.length ? `${list.length === 1 ? "That is" : "Those are"} already in your ${def.plural} list. Tell me what to change on ${list.length === 1 ? "it" : "them"}.` : "What should I add? Tell me the name and the price.";
  if (mine.length + items.length > MAX_PER_LIST) return `Your ${def.plural} list is full. Remove a few first, then I can add these.`;
  // An empty list lets the page show its own text; the first item replaces all of it.
  const showing = s.lists.items.some((i) => i.active && kindDefForTemplate(i.kind, s.templateKey).target === def.target) || s.lists.hidden.includes(def.target)
    ? []
    : seedFromPages(kind, s.templateKey, pages, [...mine.map((i) => i.name), ...items.map((i) => i.name)]);
  const keep = raw.keepCurrent === false ? [] : showing.filter((i) => parseItemForm(kind, s.templateKey, itemToForm(def, i), def).ok);
  return { kind, listLabel: def.plural, items, keep, dropped: showing.length - keep.length };
}

/** Which of the items given are on the list already with another price, and which on the list are not among them (only for a full new list). */
export function matchExisting(raw: Record<string, unknown>, lists: ListSnapshot | null | undefined, said: string): { repriced: Array<{ id: string; price: number }>; missing: string[]; nothingNew: boolean } {
  const kind = lists ? pickKind(lists, raw.kind) : null;
  const given = (Array.isArray(raw.items) ? raw.items : []).filter(record);
  // The same class runs at several times, so its name alone does not say which one is meant.
  if (!lists || !kind || kind === "timetable_slot" || !given.length) return { repriced: [], missing: [], nothingNew: false };
  const mine = lists.items.filter((i) => i.kind === kind);
  const figures = ownerNumbers(said);
  const priceOf = new Map(given.map((r) => [lower(text(r.name, 120)), givenPrice(r.price, figures)]));
  return {
    repriced: mine.flatMap((i) => {
      const price = priceOf.get(lower(i.name));
      return typeof price === "number" && price !== i.priceKobo ? [{ id: i.id, price: price / 100 }] : [];
    }),
    missing: raw.keepCurrent === false ? mine.filter((i) => !priceOf.has(lower(i.name))).map((i) => i.id) : [],
    nothingNew: [...priceOf.keys()].every((n) => mine.some((i) => lower(i.name) === n)),
  };
}

export function findItem(lists: ListSnapshot, id: unknown, name?: unknown): ListItem | null {
  const byId = lists.items.find((i) => i.id === id);
  if (byId) return byId;
  const n = lower(text(name, 120));
  const hits = n ? lists.items.filter((i) => lower(i.name) === n) : [];
  return hits.length === 1 ? hits[0]! : null;
}

/** `changes` is the same change in words, for the card. */
export type ItemUpdate = {
  itemId: string; kind: BusinessKind; listLabel: string; itemName: string; before: ItemFields; after: ItemFields;
  changes: Array<{ path: string; before: string; after: string }>;
};

/** A change to one item: only what really differs, and a price only when the owner gave it. */
export function shapeItemUpdate(raw: Record<string, unknown>, s: Shared): ItemUpdate | string | null {
  const it = findItem(s.lists, raw.itemId, raw.name);
  if (!it) return "I couldn't find that one in your list. Which one do you mean?";
  const def = kindDefForTemplate(it.kind, s.templateKey);
  const form = itemToForm(def, { name: it.name, price_kobo: it.priceKobo, data: it.data, active: it.active });
  const newName = text(raw.newName, 120);
  if (newName) form.name = newName;
  if ("price" in raw && def.priceLabel) {
    const price = givenPrice(raw.price, ownerNumbers(s.said));
    if (price === "unsaid") return `What should the new price of “${it.name}” be?`;
    form.price = naira(price);
  }
  if (typeof raw.active === "boolean") form.active = raw.active;
  Object.assign(form.fields, rawFields(def, raw, s.facts));
  const photo = s.photoUrl(raw.photo);
  const photoField = def.fields.find((f) => f.type === "image" || f.type === "images");
  if (raw.photo != null && !photoField) return `Your ${def.plural} list doesn't show pictures. I can put the photo on a page instead. Which page?`;
  if (photo && photoField) {
    if (photoField.type === "image") form.fields[photoField.key] = photo;
    else form.fields[photoField.key] = [photo, ...((form.fields[photoField.key] as string[] | undefined) ?? [])].slice(0, photoField.maxItems ?? 6);
  }
  const parsed = parseItemForm(it.kind, s.templateKey, form, def);
  if (!parsed.ok) return `I couldn't change “${it.name}”: ${Object.values(parsed.errors)[0]}`;
  const next = parsed.value;
  const before: ItemFields = {};
  const after: ItemFields = {};
  if (next.name !== it.name) [before.name, after.name] = [it.name, next.name];
  if (next.price_kobo !== it.priceKobo) [before.priceKobo, after.priceKobo] = [it.priceKobo, next.price_kobo];
  if (next.active !== it.active) [before.active, after.active] = [it.active, next.active];
  for (const f of def.fields) {
    const [was, now] = [it.data[f.key] ?? null, next.data[f.key] ?? null];
    if (JSON.stringify(was) === JSON.stringify(now)) continue;
    (before.data ??= {})[f.key] = was;
    (after.data ??= {})[f.key] = now;
  }
  if (!Object.keys(after).length) return null;
  return { itemId: it.id, kind: it.kind, listLabel: def.plural, itemName: it.name, before, after, changes: itemChanges(def, before, after) };
}

/** Items to take off for good. An unknown one refuses the lot, so the wrong thing is never removed. */
export function shapeItemRemoval(raw: Record<string, unknown>, s: Pick<Shared, "lists" | "templateKey">): { listLabel: string; items: ListItem[]; emptied: boolean } | string {
  const ids = Array.isArray(raw.itemIds) ? raw.itemIds : raw.itemId ? [raw.itemId] : [];
  const items = ids.map((id) => findItem(s.lists, id, id));
  if (!items.length || items.some((i) => !i)) return "I couldn't find that one in your list. Which one should come off?";
  const found = [...new Set(items as ListItem[])];
  return { listLabel: [...new Set(found.map((i) => kindDefForTemplate(i.kind, s.templateKey).plural))].join(" and "), items: found,
    // With nothing left to show, the page goes back to its own text.
    emptied: found.some((i) => i.active && !s.lists.items.some((x) => x.kind === i.kind && x.active && !found.includes(x))),
  };
}

/** Each changed field as the card shows it. */
function itemChanges(def: KindDef, before: ItemFields, after: ItemFields): ItemUpdate["changes"] {
  const out: Array<{ path: string; before: string; after: string }> = [];
  const money = (v: number | null | undefined) => (v == null ? "(none)" : formatNaira(v));
  if (after.name !== undefined) out.push({ path: "Name", before: before.name ?? "", after: after.name });
  if (after.priceKobo !== undefined) out.push({ path: "Price", before: money(before.priceKobo), after: money(after.priceKobo) });
  if (after.active !== undefined) out.push({ path: "Shown on your website", before: before.active ? "yes" : "no", after: after.active ? "yes" : "no" });
  for (const [k, v] of Object.entries(after.data ?? {})) {
    const f = def.fields.find((x) => x.key === k);
    const show = (x: unknown): string => {
      if (x == null || x === "") return "(none)";
      if (f?.type === "image") return "a photo";
      if (f?.type === "images") return `${(x as unknown[]).length} photo(s)`;
      return (Array.isArray(x) ? x : [x]).map((o) => f?.options?.find((y) => y.value === o)?.label ?? String(o)).join(", ");
    };
    out.push({ path: f?.label ?? k, before: show(before.data?.[k]), after: f?.type === "image" && v ? "your new photo" : show(v) });
  }
  return out;
}
