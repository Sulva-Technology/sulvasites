// The cities and categories a business can be listed under, and guesses from what its owner already told us.
// The keys are stored in marketplace_listings (migration 048): never rename one. Pure: relative imports only.
import { scoreTemplates } from "../ai/templateChoice.ts";
import { emptyBrief } from "../ai/brief.ts";

export type Place = { key: string; label: string };

export const CATEGORIES: readonly Place[] = [
  { key: "food", label: "Food & drinks" },
  { key: "groceries", label: "Groceries & farm produce" },
  { key: "fashion", label: "Fashion" },
  { key: "jewellery", label: "Jewellery & accessories" },
  { key: "beauty", label: "Beauty & hair" },
  { key: "health", label: "Health" },
  { key: "fitness", label: "Fitness" },
  { key: "gadgets", label: "Phones & gadgets" },
  { key: "home", label: "Furniture & home" },
  { key: "gifts", label: "Gifts & toys" },
  { key: "events", label: "Events" },
  { key: "stays", label: "Hotels & stays" },
  { key: "property", label: "Property" },
  { key: "cars", label: "Cars" },
  { key: "trades", label: "Building & repairs" },
  { key: "education", label: "Schools & lessons" },
  { key: "creative", label: "Photography & design" },
  { key: "professional", label: "Professional services" },
  { key: "shopping", label: "General shopping" },
];

/** Other names people type for a city: areas, short forms and, where it is safe, the state. */
type City = Place & { also?: string[] };
export const CITIES: readonly City[] = [
  { key: "aba", label: "Aba" },
  { key: "abakaliki", label: "Abakaliki", also: ["ebonyi"] },
  { key: "abeokuta", label: "Abeokuta" },
  { key: "abuja", label: "Abuja", also: ["fct", "garki", "wuse", "maitama", "asokoro", "gwarinpa", "kubwa", "lugbe", "jabi"] },
  { key: "ado-ekiti", label: "Ado-Ekiti", also: ["ado ekiti", "ekiti"] },
  { key: "akure", label: "Akure", also: ["ondo state"] },
  { key: "asaba", label: "Asaba" },
  { key: "awka", label: "Awka" },
  { key: "bauchi", label: "Bauchi" },
  { key: "benin-city", label: "Benin City", also: ["benin", "edo"] },
  { key: "birnin-kebbi", label: "Birnin Kebbi", also: ["kebbi"] },
  { key: "calabar", label: "Calabar", also: ["cross river"] },
  { key: "damaturu", label: "Damaturu", also: ["yobe"] },
  { key: "dutse", label: "Dutse", also: ["jigawa"] },
  { key: "enugu", label: "Enugu", also: ["nsukka"] },
  { key: "gombe", label: "Gombe" },
  { key: "gusau", label: "Gusau", also: ["zamfara"] },
  { key: "ibadan", label: "Ibadan", also: ["bodija"] },
  { key: "ijebu-ode", label: "Ijebu-Ode", also: ["ijebu ode", "ijebu"] },
  { key: "ile-ife", label: "Ile-Ife", also: ["ile ife", "ife"] },
  { key: "ilorin", label: "Ilorin", also: ["kwara"] },
  { key: "jalingo", label: "Jalingo", also: ["taraba"] },
  { key: "jos", label: "Jos", also: ["plateau state"] },
  { key: "kaduna", label: "Kaduna" },
  { key: "kano", label: "Kano" },
  { key: "katsina", label: "Katsina" },
  { key: "lafia", label: "Lafia", also: ["nasarawa"] },
  { key: "lagos", label: "Lagos", also: ["lekki", "ikeja", "yaba", "surulere", "ikoyi", "victoria island", "ajah", "ikorodu", "festac", "badagry", "epe", "oshodi", "agege", "maryland", "gbagada", "magodo"] },
  { key: "lokoja", label: "Lokoja", also: ["kogi"] },
  { key: "maiduguri", label: "Maiduguri", also: ["borno"] },
  { key: "makurdi", label: "Makurdi", also: ["benue"] },
  { key: "minna", label: "Minna" },
  { key: "nnewi", label: "Nnewi" },
  { key: "ogbomoso", label: "Ogbomoso", also: ["ogbomosho"] },
  { key: "onitsha", label: "Onitsha" },
  { key: "osogbo", label: "Osogbo", also: ["oshogbo", "osun"] },
  { key: "ota", label: "Ota", also: ["sango ota", "sango", "otta"] },
  { key: "owerri", label: "Owerri", also: ["imo state"] },
  { key: "oyo", label: "Oyo town", also: ["oyo town"] },
  { key: "port-harcourt", label: "Port Harcourt", also: ["port harcourt", "portharcourt", "ph city", "rivers state"] },
  { key: "sagamu", label: "Sagamu", also: ["shagamu"] },
  { key: "sokoto", label: "Sokoto" },
  { key: "umuahia", label: "Umuahia" },
  { key: "uyo", label: "Uyo", also: ["akwa ibom"] },
  { key: "warri", label: "Warri", also: ["effurun"] },
  { key: "yenagoa", label: "Yenagoa", also: ["bayelsa"] },
  { key: "yola", label: "Yola", also: ["adamawa"] },
  { key: "zaria", label: "Zaria" },
];

const label = (list: readonly Place[], key: string | null) => list.find((p) => p.key === key)?.label ?? key ?? "";
export const cityLabel = (key: string | null) => label(CITIES, key);
export const categoryLabel = (key: string | null) => label(CATEGORIES, key);
export const isCity = (v: unknown): v is string => CITIES.some((c) => c.key === v);
export const isCategory = (v: unknown): v is string => CATEGORIES.some((c) => c.key === v);

const NAMES = CITIES.flatMap((c) => [c.label.toLowerCase(), ...(c.also ?? [])].map((name) => ({ key: c.key, name })));

/** The last city named in some text (addresses end with the city), and where it stands. "Oyo State" is not Oyo town. */
export function findCity(text: string): { key: string; start: number; end: number } | null {
  const hay = text.toLowerCase();
  let best: { key: string; start: number; end: number } | null = null;
  for (const { key, name } of NAMES) {
    for (const m of hay.matchAll(new RegExp(`(?<![a-z0-9])${name}(?![a-z0-9])`, "g"))) {
      const at = { key, start: m.index, end: m.index + name.length };
      if (!best || at.end > best.end || (at.end === best.end && at.start < best.start)) best = at;
    }
  }
  return best;
}

/** "wedding cakes in Ibadan" → words "wedding cakes", city "ibadan". A chosen city wins, and the words stay as typed. */
export function splitQuery(query: string, chosenCity: string | null): { words: string; city: string | null } {
  const q = query.replace(/\s+/g, " ").trim().slice(0, 100);
  if (chosenCity) return { words: q, city: chosenCity };
  const at = findCity(q);
  // Only at the end: "Lagos party jollof" in Ibadan is a dish, not a place.
  // "cakes by Ife" names a person.
  if (!at || q.slice(at.end).replace(/[\s.,?!]/g, "") !== "" || /(^|\s)by\s+$/i.test(q.slice(0, at.start))) return { words: q, city: null };
  return { words: q.slice(0, at.start).replace(/[\s,]+$/, "").replace(/(^|\s)(in|at|near|around|within)$/i, "").trim(), city: at.key };
}

/** The category a design was made for. Designs for any trade are left out: the words decide. */
const BY_TEMPLATE: Record<string, string> = {
  t5: "beauty", t6: "property", t7: "food", t8: "health", t9: "fitness", t10: "education", t11: "events", t12: "trades",
  t13: "fashion", t15: "cars", t18: "stays", t19: "beauty", t20: "gadgets", t21: "groceries", t22: "home", t23: "jewellery", t24: "gifts",
};
/** What each remaining design suggests when the words say nothing. */
const LAST_RESORT: Record<string, string> = { t1: "professional", t2: "creative", t3: "creative", t14: "shopping" };

/** A starting point for the owner to confirm, never a decision. */
export function guessCategory(businessName: string, whatTheyDo: string, templateKey: string): string | null {
  const best = scoreTemplates({ ...emptyBrief(), businessName, whatTheyDo })
    .filter((s) => s.score > 0 && BY_TEMPLATE[s.key])
    // The design they picked settles a tie.
    .sort((a, b) => b.score - a.score || Number(b.key === templateKey) - Number(a.key === templateKey))[0];
  return (best && BY_TEMPLATE[best.key]) ?? BY_TEMPLATE[templateKey] ?? LAST_RESORT[templateKey] ?? null;
}
