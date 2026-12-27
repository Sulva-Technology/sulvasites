// What the owner tells us about the business at signup: the shape their answers (interview.ts) and
// pasted text end up in, the optional prompt for owners who use their own AI, the parser, and how
// those facts reach the brief and the built pages.
// Pure: relative imports only (Node test runner).
import type { PageData, Section } from "../pageSchema.ts";
import { normalizeBrief, type Brief } from "../ai/brief.ts";
import { getPageJobs, type PageJob } from "../ai/pagePlans.ts";
import { industryFor } from "../ai/templateChoice.ts";
import { contentKit, type ContentKit } from "./contentKits.ts";
import { MAX_PRICE_LIST_ITEMS, displayPrice, parsePriceList } from "./priceList.ts";
import { getPagePresets } from "../../templates/pagePresets.ts";
import { TEMPLATE_META } from "../../templates/meta.ts";

type Item = { title: string; description: string };
/** Fields with a place of their own in the dashboard; `description` also carries them as text for the writer. */
type Listing = Item & { price?: string; location?: string };
type Service = { name: string; description: string; price: string; duration?: string; category?: string };
type Person = { name: string; role: string; bio: string };
type Review = { name: string; role: string; quote: string };
type Faq = { question: string; answer: string };

export type OwnerDetails = {
  businessName: string;
  tagline: string;
  whatWeDo: string;
  story: string;
  customers: string;
  tone: string;
  address: string;
  city: string;
  areasServed: string;
  openingHours: string;
  contact: { phone: string; whatsapp: string; email: string; instagram: string; facebook: string; tiktok: string; x: string };
  services: Service[];
  whyChooseUs: Item[];
  projects: Listing[];
  highlights: string[];
  testimonials: Review[];
  team: Person[];
  faqs: Faq[];
  /** Answers to the trade questions (delivery, returns, deposits and so on). */
  goodToKnow: Faq[];
  partners: string[];
  brandColors: string;
  languages: string[];
  sellOnline: boolean | null;
  /** Anything else in the owner's own words, such as sentences typed beside their prices. */
  notes: string;
};

/** The longest paste we accept (a long AI answer is ~6-10k characters). */
export const MAX_DETAILS_CHARS = 20000;
/** The longest details string the build reads: a full paste plus every signup answer. */
const MAX_COMPOSED_CHARS = 60000;
/** Free text that is not our JSON still helps the writer, capped. */
export const MAX_FREE_TEXT = 6000;

// ---------- the prompt ----------

/** What a page needs from the owner, in plain words. */
function pageNeeds(job: PageJob, kit: ContentKit): string {
  if (job.key === "home") return `what you do, your best ${kit.offer}, why people choose you, common questions`;
  if (job.key === "about") return "your story, who you serve and how you work";
  if (job.key === "contact") return "phone, WhatsApp, email, address, opening hours and socials";
  const has = (s: PageJob["sections"][number]) => job.sections.includes(s);
  const needs = [
    has("services") && kit.offer,
    has("use_cases") && (kit.listings?.label ?? "real examples of your work"),
    has("team") && (kit.team ?? "the people in your team"),
    has("richtext") && `how "${job.label}" works, step by step`,
    has("faq") && "the questions people ask about it",
    has("values") && "what a customer can expect",
    has("gallery") && "photos (you upload these on Sulva Sites)",
  ].filter(Boolean);
  return needs.length ? needs.join("; ") : 'your products (list them under "services", with prices)';
}

function itemShape(fields: string[]): string {
  return `{ "name": "", "description": "one or two sentences"${fields.map((f) => `, "${f}": ""`).join("")} }`;
}

/** The JSON to fill in: only the keys this design and trade can actually show. */
function shape(kit: ContentKit, jobs: PageJob[]): string {
  const uses = (s: PageJob["sections"][number]) => jobs.some((j) => j.sections.includes(s));
  const rows = [
    `"sulva": 1`,
    `"businessName": ""`,
    `"tagline": "one short line, under 80 characters"`,
    `"whatWeDo": "one or two plain sentences"`,
    `"story": "how and why the business started and what makes it different (2-4 short paragraphs)"`,
    `"customers": "who the customers are"`,
    `"tone": "e.g. friendly, premium, formal, playful"`,
    `"address": "full street address, or empty"`,
    `"city": ""`,
    `"areasServed": "areas or cities you serve or deliver to"`,
    `"openingHours": "e.g. Mon-Fri 9am-6pm, Sat 10am-4pm"`,
    `"contact": { "phone": "", "whatsapp": "", "email": "", "instagram": "", "facebook": "", "tiktok": "", "x": "" }`,
    `"services": [${itemShape(kit.offerFields)}]`,
    `"whyChooseUs": [{ "title": "", "description": "" }]`,
    kit.listings && `"projects": [${itemShape(kit.listings.fields)}]`,
    `"highlights": ["facts you can prove, e.g. 8 years in business, 2,000 customers served"]`,
    `"testimonials": [{ "name": "", "role": "e.g. Bride, Lagos", "quote": "their real words" }]`,
    uses("team") && `"team": [{ "name": "", "role": "", "bio": "one or two sentences" }]`,
    `"faqs": [{ "question": "", "answer": "" }]`,
    `"goodToKnow": [${kit.ask.map((q) => `{ "question": ${JSON.stringify(q)}, "answer": "" }`).join(", ")}]`,
    `"partners": ["clients or partners you are allowed to name"]`,
    `"brandColors": "in words, e.g. navy and gold"`,
    `"languages": ["English"]`,
    `"sellOnline": false`,
  ].filter(Boolean) as string[];
  return `{\n${rows.map((r) => `  ${r}`).join(",\n")}\n}`;
}

export type PromptInput = { businessName: string; whatTheyDo: string; city: string; templateKey: string };

/** The prompt an owner pastes into their own AI. Built from the design they picked and their trade. */
export function buildDetailsPrompt(a: PromptInput): string {
  const meta = TEMPLATE_META.find((t) => t.key === a.templateKey);
  const brief = normalizeBrief({ businessName: a.businessName, whatTheyDo: a.whatTheyDo, location: a.city });
  const kit = contentKit(industryFor(brief, a.templateKey).key);
  const jobs = getPageJobs(a.templateKey, brief);
  const known = [
    a.businessName && `- Name: ${a.businessName}`,
    a.whatTheyDo && `- What we do: ${a.whatTheyDo}`,
    a.city && `- City: ${a.city}`,
  ].filter(Boolean) as string[];

  return [
    "I am building a website for my business with Sulva Sites. Please help me gather everything the website needs, then give it back in one block I can paste.",
    "",
    "What I have told them so far:",
    ...(known.length ? known : ["- (nothing yet)"]),
    `- Design: ${meta ? `${meta.name} (${meta.category})` : "a business website"}.`,
    ...(meta?.shop ? ["- It has an online shop. List each product I sell under \"services\", with its exact price in naira: they go straight into my shop."] : []),
    "",
    "My website will have these pages, and each one needs real information:",
    ...jobs.map((j) => `- ${j.label}: ${pageNeeds(j, kit)}`),
    "",
    "How to help me:",
    "1. If you already know things about my business from our past chats, use them and ask me to confirm.",
    `2. Then interview me, a few short questions at a time. Start with my ${kit.offer}, then ask each question under "goodToKnow".`,
    "3. Only use facts I give you. Never make up reviews, names, prices, numbers, awards, addresses, policies or contact details. Do not fill a gap with what is usual for businesses like mine: delivery times, order notice, policies and my history stay empty unless I told you. If I don't know something or it does not apply, leave it empty (\"\" or []).",
    `4. Write in clear, simple English, the way my business talks to customers. Under "services" list ${kit.offerCount}. Give 3-4 reasons to choose us and 4-8 FAQs where I can.`,
    "",
    "When we are done, reply with ONLY this JSON in one code block, filled in, with the same keys:",
    "",
    shape(kit, jobs),
  ].join("\n");
}

// ---------- parsing ----------

const CONTROL = new RegExp("[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F]", "g");

function str(v: unknown, max: number): string {
  if (typeof v === "number" && Number.isFinite(v)) v = String(v);
  return typeof v === "string" ? v.replace(CONTROL, " ").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, max) : "";
}

function list<T>(v: unknown, maxItems: number, map: (x: Record<string, unknown>) => T | null): T[] {
  if (!Array.isArray(v)) return [];
  const out: T[] = [];
  for (const x of v) {
    const item = map(x && typeof x === "object" ? (x as Record<string, unknown>) : { value: x });
    if (item) out.push(item);
    if (out.length >= maxItems) break;
  }
  return out;
}

function strList(v: unknown, maxItems: number, maxLen: number): string[] {
  return list(v, maxItems, (x) => str(x.value ?? x.name ?? x.title, maxLen) || null);
}

const ITEM_KEYS = new Set(["name", "title", "value", "description", "desc", "price", "fee", "fees"]);

/** "Neat braids. Duration: 4 hours" from a description plus whatever other fields the item carries. */
function withExtras(x: Record<string, unknown>, keys: Set<string>): string {
  const extras = Object.entries(x)
    .filter(([k]) => !keys.has(k))
    .map(([k, v]) => {
      const value = str(v, 80);
      const label = k.replace(/[^a-zA-Z]+/g, " ").trim();
      return value && label ? `${label.charAt(0).toUpperCase()}${label.slice(1)}: ${value}` : "";
    })
    .filter(Boolean);
  const base = str(x.description ?? x.desc, 300);
  if (!extras.length) return base;
  return [base.replace(/\.$/, ""), ...extras].filter(Boolean).join(". ").slice(0, 400);
}

export function emptyDetails(): OwnerDetails {
  return {
    businessName: "", tagline: "", whatWeDo: "", story: "", customers: "", tone: "", address: "", city: "", areasServed: "", openingHours: "",
    contact: { phone: "", whatsapp: "", email: "", instagram: "", facebook: "", tiktok: "", x: "" },
    services: [], whyChooseUs: [], projects: [], highlights: [], testimonials: [], team: [], faqs: [], goodToKnow: [], partners: [],
    brandColors: "", languages: [], sellOnline: null, notes: "",
  };
}

/** Coerces any object (the owner's AI output) into safe, capped OwnerDetails. */
export function normalizeDetails(raw: unknown): OwnerDetails {
  const d = emptyDetails();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return d;
  const r = raw as Record<string, unknown>;
  d.businessName = str(r.businessName, 80);
  d.tagline = str(r.tagline, 80);
  d.whatWeDo = str(r.whatWeDo ?? r.whatTheyDo, 300);
  d.story = str(r.story ?? r.about, 2500);
  d.customers = str(r.customers ?? r.audience, 300);
  d.tone = str(r.tone, 80);
  d.address = str(r.address, 200);
  d.city = str(r.city ?? r.location, 80);
  d.areasServed = str(r.areasServed, 200);
  d.openingHours = str(r.openingHours ?? r.hours, 200);
  const c = r.contact && typeof r.contact === "object" ? (r.contact as Record<string, unknown>) : {};
  for (const k of Object.keys(d.contact) as Array<keyof OwnerDetails["contact"]>) d.contact[k] = str(c[k] ?? (k === "x" ? c.twitter : undefined), 120);
  d.services = list(r.services, 30, (x) => {
    const name = str(x.name ?? x.title ?? x.value, 60);
    if (!name) return null;
    const duration = str(x.duration, 60);
    const category = str(x.category, 60);
    return { name, description: withExtras(x, ITEM_KEYS), price: str(x.price ?? x.fees ?? x.fee, 40), ...(duration ? { duration } : {}), ...(category ? { category } : {}) };
  });
  const item = (x: Record<string, unknown>) => {
    const title = str(x.title ?? x.name ?? x.value, 60);
    return title ? { title, description: str(x.description ?? x.desc, 300) } : null;
  };
  d.whyChooseUs = list(r.whyChooseUs, 6, item);
  d.projects = list(r.projects, 12, (x) => {
    const title = str(x.title ?? x.name ?? x.value, 60);
    // A listing's price has no field of its own, so it travels with the description.
    if (!title) return null;
    const price = str(x.price, 80);
    const location = str(x.location, 80);
    return { title, description: withExtras(x, new Set(["name", "title", "value", "description", "desc"])), ...(price ? { price } : {}), ...(location ? { location } : {}) };
  });
  d.highlights = strList(r.highlights, 8, 120);
  d.testimonials = list(r.testimonials ?? r.reviews, 6, (x) => {
    const quote = str(x.quote ?? x.text ?? x.review, 400).replace(/^["“]+|["”]+$/g, "");
    const name = str(x.name ?? x.author, 40);
    return quote && name ? { name, role: str(x.role, 40), quote } : null;
  });
  d.team = list(r.team, 8, (x) => {
    const name = str(x.name, 40);
    return name ? { name, role: str(x.role ?? x.title, 40), bio: str(x.bio, 200) } : null;
  });
  d.faqs = list(r.faqs ?? r.faq, 10, (x) => {
    const question = str(x.question ?? x.q, 120);
    const answer = str(x.answer ?? x.a, 400);
    return question && answer ? { question, answer } : null;
  });
  d.goodToKnow = list(r.goodToKnow, 12, (x) => {
    const question = str(x.question ?? x.q, 160);
    const answer = str(x.answer ?? x.a, 400);
    return question && answer ? { question, answer } : null;
  });
  d.partners = strList(r.partners, 10, 60);
  d.brandColors = str(r.brandColors ?? r.colors, 80);
  d.languages = strList(r.languages, 4, 30);
  d.sellOnline = typeof r.sellOnline === "boolean" ? r.sellOnline : null;
  d.notes = str(r.notes, MAX_FREE_TEXT);
  return d;
}

/** True when nothing useful was found. */
export function isEmptyDetails(d: OwnerDetails): boolean {
  return JSON.stringify(d) === JSON.stringify(emptyDetails());
}

export type ParsedDetails =
  | { kind: "empty" }
  | { kind: "json"; details: OwnerDetails }
  /** Not our JSON (or broken JSON): passed to the writer as plain notes. */
  | { kind: "text"; text: string };

/** Reads what the owner pasted: our JSON (with or without code fences / chatter around it), else free text. */
export function parseDetails(input: unknown): ParsedDetails {
  const text = typeof input === "string" ? input.slice(0, MAX_COMPOSED_CHARS).trim() : "";
  if (!text) return { kind: "empty" };
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start !== -1 && end > start) {
    const block = text.slice(start, end + 1);
    // As it is first: phones type “ and ” inside answers. Chat apps also swap JSON's own quotes for
    // them, so a block that does not parse is tried again with straight quotes.
    for (const raw of [block, block.replace(/[“”]/g, '"')]) {
      try {
        const details = normalizeDetails(JSON.parse(raw));
        if (!isEmptyDetails(details)) return { kind: "json", details };
        break;
      } catch {
        /* try the next reading, then free text */
      }
    }
  }
  return { kind: "text", text: text.replace(CONTROL, " ").slice(0, MAX_FREE_TEXT) };
}

/**
 * What the owner typed in the "what do you sell" box, on top of anything they pasted. The box wins on price;
 * a pasted description of the same item is kept.
 */
export function withPriceList(parsed: ParsedDetails, text: string): ParsedDetails {
  const { items, notes } = parsePriceList(text);
  if (!items.length && !notes) return parsed;
  const base = parsed.kind === "json" ? parsed.details : emptyDetails();
  const pasted = new Map(base.services.map((s) => [s.name.toLowerCase(), s]));
  const typed = items.map((i): Service => {
    const same = pasted.get(i.name.toLowerCase());
    pasted.delete(i.name.toLowerCase());
    return { description: "", ...same, name: i.name, price: i.price ? displayPrice(i.price) : same?.price || "" };
  });
  return {
    kind: "json",
    details: {
      ...base,
      services: [...typed, ...pasted.values()].slice(0, MAX_PRICE_LIST_ITEMS),
      notes: [notes, parsed.kind === "text" ? parsed.text : base.notes].filter(Boolean).join("\n").slice(0, MAX_FREE_TEXT),
    },
  };
}

/** Short "what we found" list for the wizard. */
export function detailsSummary(d: OwnerDetails): string[] {
  const n = (count: number, one: string, many: string) => (count ? `${count} ${count === 1 ? one : many}` : "");
  return [
    d.story && "your story",
    n(d.services.length, "service", "services"),
    n(d.whyChooseUs.length, "reason to choose you", "reasons to choose you"),
    n(d.projects.length, "project", "projects"),
    n(d.testimonials.length, "review", "reviews"),
    n(d.team.length, "team member", "team members"),
    n(d.faqs.length, "FAQ", "FAQs"),
    n(d.goodToKnow.length, "answer about how you work", "answers about how you work"),
    n(d.partners.length, "partner", "partners"),
    d.openingHours && "opening hours",
    Object.values(d.contact).some(Boolean) && "contact details",
  ].filter(Boolean) as string[];
}

// ---------- into the brief ----------

/** Everything the writer may use as facts, as plain text (it is delimited as owner data in prompts). */
export function detailsFactsText(d: OwnerDetails): string {
  const lines: string[] = [];
  const add = (label: string, v: string) => v && lines.push(`${label}: ${v}`);
  add("Tagline", d.tagline);
  add("Story", d.story);
  add("Areas served", d.areasServed);
  add("Opening hours", d.openingHours);
  if (d.services.length) lines.push("Services/products in detail:", ...d.services.map((s) => `- ${s.name}${s.price ? ` (${s.price})` : ""}${s.description ? `: ${s.description}` : ""}`));
  if (d.whyChooseUs.length) lines.push("Why customers choose us:", ...d.whyChooseUs.map((s) => `- ${s.title}${s.description ? `: ${s.description}` : ""}`));
  if (d.projects.length) lines.push("Projects, work or listings:", ...d.projects.map((s) => `- ${s.title}${s.description ? `: ${s.description}` : ""}`));
  if (d.highlights.length) lines.push("Proven highlights:", ...d.highlights.map((h) => `- ${h}`));
  if (d.team.length) lines.push("Team:", ...d.team.map((t) => `- ${t.name}${t.role ? `, ${t.role}` : ""}${t.bio ? `: ${t.bio}` : ""}`));
  if (d.faqs.length) lines.push("Customer questions:", ...d.faqs.map((f) => `- Q: ${f.question} A: ${f.answer}`));
  if (d.goodToKnow.length) lines.push("How we work (answered by the owner):", ...d.goodToKnow.map((f) => `- ${f.question} ${f.answer}`));
  add("Notes from the owner", d.notes);
  if (d.partners.length) lines.push(`Clients/partners we may name: ${d.partners.join(", ")}`);
  return lines.join("\n");
}

/** Owner facts go on top of the wizard answers; the wizard's name, city and WhatsApp win. */
export function applyDetailsToBrief(brief: Brief, parsed: ParsedDetails): Brief {
  if (parsed.kind === "empty") return brief;
  if (parsed.kind === "text") return { ...brief, facts: parsed.text };
  const d = parsed.details;
  const c = d.contact;
  return {
    ...brief,
    whatTheyDo: d.whatWeDo || brief.whatTheyDo,
    audience: d.customers || brief.audience,
    tone: d.tone || brief.tone,
    services: d.services.length ? d.services.slice(0, 8).map((s) => s.name) : brief.services,
    languages: d.languages.length ? d.languages : brief.languages,
    shopIntent: brief.shopIntent || d.sellOnline === true,
    colors: d.brandColors || brief.colors,
    contact: {
      ...brief.contact,
      phone: c.phone || brief.contact.phone,
      email: c.email || brief.contact.email,
      address: d.address || brief.contact.address,
      instagram: c.instagram || brief.contact.instagram,
      facebook: c.facebook || brief.contact.facebook,
      twitter: c.x || brief.contact.twitter,
      tiktok: c.tiktok || brief.contact.tiktok,
    },
    facts: detailsFactsText(d),
  };
}

const DAY_START = "(?:mon|tue|wed|thu|fri|sat|sun|every|daily|week)";

/** "Mon to Fri 9am to 6pm, Sat 10am to 4pm" → one row per line, days and times apart, as the designs read them. */
export function hoursRows(text: string): string {
  return text
    .replace(new RegExp(`(\\d|am|pm|noon|midnight|closed)\\s*[,;]\\s*(?=${DAY_START})`, "gi"), "$1\n")
    .replace(/,\s*(?=\d)/g, " · ");
}

// ---------- into the pages ----------

type Pages = Record<string, PageData>;

function insertBefore(sections: Section[], section: Section, before: Section["type"][]): Section[] {
  const i = sections.findIndex((s) => before.includes(s.type));
  const at = i === -1 ? sections.length : i;
  return [...sections.slice(0, at), section, ...sections.slice(at)];
}

const nameKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Puts the owner's prices next to the services they belong to: the writer often leaves them out. */
function withPrices(items: Array<{ title: string; desc: string }>, services: Service[], templateKey: string) {
  const prices = new Map(services.filter((s) => s.price).map((s) => [nameKey(s.name), displayPrice(s.price)]));
  return items.map((item) => {
    const price = prices.get(nameKey(item.title));
    if (!price || `${item.title} ${item.desc}`.includes(price)) return item;
    // The food design prints menu prices from "Name · ₦3,500".
    if (templateKey === "t7") return { ...item, title: `${item.title} · ${price}` };
    return { ...item, desc: `${item.desc.trim()} ${price.charAt(0).toUpperCase()}${price.slice(1)}.`.trim() };
  });
}

const clip = (s: string, max: number) => (s.length <= max ? s : s.slice(0, max - 1).replace(/\s+\S*$/, "") + "…");

/**
 * Puts the owner's real reviews, people, questions and partners into the pages. The AI never
 * writes these (it must not invent people), so without this they would be missing or generic.
 * `pricesInText` is off when the prices are saved in the shop or price list: text would not follow a later price change.
 */
export function applyDetailsToPages<T extends Pages>(pages: T, d: OwnerDetails, templateKey: string, pricesInText = true): T {
  const out = { ...pages } as Pages;
  const presets = new Map(getPagePresets(templateKey).map((p) => [p.key, p.sections]));

  const reviews: Section | null = d.testimonials.length
    ? { type: "testimonials", title: "What customers say", items: d.testimonials.map((t) => ({ name: t.name, role: t.role, quote: t.quote, company: "" })) }
    : null;
  const members = d.team.map((t) => ({ name: t.name, role: t.role, bio: clip(t.bio, 160), photoUrl: "", linkedinUrl: "" }));
  const partners: Section | null = d.partners.length >= 2 ? { type: "backed_by", title: "Trusted by", logos: d.partners.map((name) => ({ name, url: null })) } : null;

  for (const [key, page] of Object.entries(out)) {
    let sections = page.sections.map((s): Section => {
      if (s.type === "team" && members.length) return { ...s, members };
      if (s.type === "testimonials" && reviews) return { ...reviews, title: s.title || "What customers say" };
      if (s.type === "services" && pricesInText) return { ...s, items: withPrices(s.items, d.services, templateKey) };
      if (s.type === "backed_by" && partners) return { ...partners, title: s.title || "Trusted by" };
      return s;
    });
    const has = (t: Section["type"]) => sections.some((s) => s.type === t);
    const preset = presets.get(key) ?? [];

    if (key === "home" && d.faqs.length) {
      sections = sections.map((s) => {
        if (s.type !== "faq") return s;
        const mine = d.faqs.slice(0, 6).map((f) => ({ question: f.question, answer: f.answer }));
        const seen = new Set(mine.map((f) => f.question.toLowerCase()));
        const ai = s.items.filter((f) => !seen.has(f.question.toLowerCase()));
        return { ...s, items: [...mine, ...ai].slice(0, Math.max(6, mine.length)) };
      });
    }
    if (reviews && !has("testimonials") && (key === "home" || preset.includes("testimonials"))) {
      sections = insertBefore(sections, reviews, ["faq", "contact_card"]);
    }
    if (members.length && !has("team") && (key === "about" || preset.includes("team"))) {
      sections = insertBefore(sections, { type: "team", title: "Meet the team", subtitle: "", members }, ["values", "gallery", "contact_card"]);
    }
    if (partners && !has("backed_by") && (key === "home" || preset.includes("backed_by"))) {
      sections = insertBefore(sections, partners, ["values", "use_cases", "testimonials", "faq", "contact_card"]);
    }
    out[key] = { ...page, sections };
  }
  return out as T;
}
