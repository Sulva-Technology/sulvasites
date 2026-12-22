// Content that belongs to the business, not to one page: projects, services, reviews, team, photos...
// It is stored inside each page, so two rules keep one list everywhere:
//   1. fillFromSite: a list left empty on a page shows the one the site already has.
//   2. carryChanges: a change to an item on one page is made wherever that item appears.
// A page can opt out per section with `separate: true`.
// Pure; relative imports only (Node test runner).
import type { PageData, Section } from "./pageSchema.ts";

type Item = Record<string, unknown>;
type ListDef = { field: "items" | "members" | "images" | "logos"; key: (item: Item) => string };

/** Items a list borrowed onto the home page shows when the full list lives on another page. */
export const HOME_FILL_MAX = 6;

const text = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().toLowerCase() : "");

const LISTS: Partial<Record<Section["type"], ListDef>> = {
  services: { field: "items", key: (i) => text(i.title) || text(i.desc) },
  values: { field: "items", key: (i) => text(i.title) || text(i.desc) },
  use_cases: { field: "items", key: (i) => text(i.title) || text(i.description) },
  testimonials: { field: "items", key: (i) => (text(i.name) || text(i.quote) ? `${text(i.name)}|${text(i.quote)}` : "") },
  faq: { field: "items", key: (i) => text(i.question) || text(i.answer) },
  team: { field: "members", key: (i) => text(i.name) || text(i.bio) },
  gallery: { field: "images", key: (i) => (typeof i.url === "string" ? i.url.trim() : "") },
  backed_by: { field: "logos", key: (i) => text(i.name) || text(i.url) },
};

export function isSharedType(type: string): boolean {
  return type in LISTS;
}

function listOf(section: Section, def: ListDef): Item[] {
  const list = (section as unknown as Record<string, unknown>)[def.field];
  return Array.isArray(list) ? list.filter((x): x is Item => !!x && typeof x === "object") : [];
}

function sectionsOf(page: PageData): Section[] {
  return Array.isArray(page?.sections) ? page.sections.filter((s) => !!s && typeof s === "object") : [];
}

const isSeparate = (s: Section) => (s as { separate?: boolean }).separate === true;
const linked = (page: PageData, type: string) => sectionsOf(page).filter((s) => s.type === type && !isSeparate(s));
const filled = (s: Section, def: ListDef) => listOf(s, def).filter((i) => def.key(i) !== "");

/** Whether a section's list has anything in it (sections without a list count as filled). */
export function hasContent(section: Section): boolean {
  const def = LISTS[section.type];
  return !def || filled(section, def).length > 0;
}

/**
 * The page with its empty lists filled from the site's other pages (first match wins, so pass them in
 * order: home, about, contact, then extra pages). Returns the same object when nothing was missing.
 */
export function fillFromSite(page: PageData, others: PageData[], opts: { home?: boolean } = {}): PageData {
  const all = sectionsOf(page);
  const done = new Set<string>();
  let changed = false;

  const sections = (page?.sections ?? []).map((s): Section => {
    if (!s || typeof s !== "object" || isSeparate(s)) return s;

    if (s.type === "contact_card") {
      if (s.mapLink?.trim()) return s;
      const map = others.flatMap(sectionsOf).find((o) => o.type === "contact_card" && o.mapLink?.trim());
      if (map?.type !== "contact_card") return s;
      changed = true;
      return { ...s, mapLink: map.mapLink };
    }

    const def = LISTS[s.type];
    // One filled list of a kind is enough; a second, empty one stays as the owner left it.
    if (!def || done.has(s.type) || all.some((o) => o.type === s.type && filled(o, def).length > 0)) return s;
    done.add(s.type);
    const source = others.flatMap((p) => linked(p, s.type)).find((o) => filled(o, def).length > 0);
    if (!source) return s;
    const items = filled(source, def).map((i) => ({ ...i }));
    const next: Record<string, unknown> = { ...s, [def.field]: opts.home ? items.slice(0, HOME_FILL_MAX) : items };
    for (const f of ["title", "subtitle", "description"]) {
      const from = (source as unknown as Record<string, unknown>)[f];
      if (f in s && !text(next[f]) && text(from)) next[f] = from;
    }
    changed = true;
    return next as unknown as Section;
  });
  return changed ? { ...page, sections } : page;
}

/** Every page of a site with its empty lists filled. Keys keep their order: home first. */
export function fillPages<K extends string>(pages: Array<{ key: K; data: PageData }>): Map<K, PageData> {
  return new Map(
    pages.map(({ key, data }) => [
      key,
      fillFromSite(data, pages.filter((p) => p.key !== key).map((p) => p.data), { home: key === "home" }),
    ]),
  );
}

const eq = (a: unknown, b: unknown) => stable(a ?? "") === stable(b ?? "");

/** JSON with sorted keys: the database does not keep key order. */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Item;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stable(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

export function sameData(a: unknown, b: unknown): boolean {
  return stable(a) === stable(b);
}

type Diff = { changed: Array<{ old: Item; now: Item }>; removed: Item[]; added: Item[] };

function diffItems(was: Item[], now: Item[], def: ListDef): Diff {
  const left = [...was];
  const pairs = new Map<Item, Item>();
  const take = (match: (o: Item, n: Item) => boolean) => {
    for (const n of now) {
      if (pairs.has(n)) continue;
      const i = left.findIndex((o) => match(o, n));
      if (i >= 0) pairs.set(n, left.splice(i, 1)[0]!);
    }
  };
  take((o, n) => stable(o) === stable(n));
  take((o, n) => def.key(o) === def.key(n));
  // What is left on both sides, in order, is an item whose name (or picture) was changed.
  for (const n of now) if (!pairs.has(n) && left.length) pairs.set(n, left.shift()!);
  return {
    changed: [...pairs].filter(([n, o]) => stable(n) !== stable(o)).map(([n, o]) => ({ old: o, now: n })),
    removed: left,
    added: now.filter((n) => !pairs.has(n)),
  };
}

/**
 * `target` with the change from `before` to `after` made to it too, or `target` itself if it is not affected.
 *  - An edited item is edited wherever it appears; wording a page gave the item itself is kept.
 *  - New items join pages that show the whole list, and deleted ones leave them; a page showing only
 *    a chosen few keeps its choice.
 *  - Removing a whole section only affects its own page.
 */
export function carryChanges(before: PageData, after: PageData, target: PageData): PageData {
  let sections = target?.sections ?? [];
  let touched = false;

  for (const [type, def] of Object.entries(LISTS) as Array<[Section["type"], ListDef]>) {
    const from = linked(before, type);
    const to = linked(after, type);
    const mine = sections.filter((s) => s?.type === type && !isSeparate(s) && filled(s, def).length > 0);
    if (!to.length || !mine.length) continue;

    const now = to.flatMap((s) => filled(s, def));
    const there = mine.flatMap((s) => filled(s, def));
    const has = (list: Item[], all: Item[]) => {
      const keys = new Set(list.map(def.key));
      return all.every((i) => keys.has(def.key(i)));
    };
    // A section new to this page started from the site's list, so compare with that.
    if (!from.length && !has(now, there)) continue;
    const was = from.length ? from.flatMap((s) => filled(s, def)) : there;
    if (stable(was) === stable(now)) continue;

    const d = diffItems(was, now, def);
    const drop = has(was, there) ? new Set(d.removed.map(def.key)) : new Set<string>();
    const known = new Set(there.map(def.key));
    const add = has(there, was) ? d.added.filter((i) => !known.has(def.key(i))) : [];
    const sameList = there.map(def.key).join("\n") === was.map(def.key).join("\n");
    const order = new Map(now.map((i, n) => [def.key(i), n]));

    let first = true;
    sections = sections.map((s): Section => {
      if (!mine.includes(s)) return s;
      let list = listOf(s, def)
        .filter((i) => !drop.has(def.key(i)))
        .map((i) => {
          const edit = def.key(i) ? d.changed.find((c) => def.key(c.old) === def.key(i)) : undefined;
          if (!edit) return i;
          const next = { ...i };
          for (const f of new Set([...Object.keys(edit.old), ...Object.keys(edit.now)])) {
            if (eq(edit.old[f], edit.now[f]) || !eq(i[f], edit.old[f])) continue;
            if (edit.now[f] === undefined) delete next[f];
            else next[f] = edit.now[f];
          }
          return next;
        });
      if (first) list = [...list.filter((i) => def.key(i)), ...add.map((i) => ({ ...i })), ...list.filter((i) => !def.key(i))];
      first = false;
      if (sameList && mine.length === 1) {
        const at = (i: Item) => order.get(def.key(i)) ?? Number.MAX_SAFE_INTEGER;
        list = list.map((i, n) => ({ i, n })).sort((a, b) => at(a.i) - at(b.i) || a.n - b.n).map((x) => x.i);
      }
      if (stable(list) === stable(listOf(s, def))) return s;
      touched = true;
      return { ...s, [def.field]: list } as unknown as Section;
    });
  }

  const mapOf = (p: PageData) => sectionsOf(p).find((s) => s.type === "contact_card");
  const [a, b] = [mapOf(before), mapOf(after)];
  if (a?.type === "contact_card" && b?.type === "contact_card" && a.mapLink?.trim() && !eq(a.mapLink, b.mapLink)) {
    sections = sections.map((s) => {
      if (s?.type !== "contact_card" || !eq(s.mapLink, a.mapLink)) return s;
      touched = true;
      return { ...s, mapLink: b.mapLink };
    });
  }
  return touched ? { ...target, sections } : target;
}
