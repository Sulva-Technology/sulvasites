// Keeps builder jargon and stray code out of everything "Ask AI" shows an owner. The prompt asks for
// plain words; this is the net under it, because models still slip. Pure; relative imports only.

const PARTS = "(?:section|area|banner|image|photo|picture|headline|title|subtext|text|copy|button)";

/** Phrases that can never be the owner's own words. */
const SWAPS: Array<[RegExp, string]> = [
  [new RegExp(`\\bhero(?=(?:\\s+section)?\\s+${PARTS}\\b)`, "gi"), "top"],
  [/\bheadline and sub[-\u2010\u2011 ]?text\b/gi, "headline and the words under it"],
  [/\bsub[-\u2010\u2011]?text\b/gi, "words under the headline"],
  [/\bcall[- ]to[- ]action(?: button)?\b|\bCTA(?: button)?\b/gi, "button"],
  [/\bSEO (?=title|description|details|text)/gi, "Google "],
  [/\bmeta (?=title|description)/gi, "Google "],
  [/\bmeta tags?\b/gi, "Google details"],
  [/\bcontact[_ ]card\b/gi, "contact details"],
  [/\brich ?text(?= section)/gi, "text"],
  [/\bpage keys?\b/gi, "page name"],
  [/\balt text\b/gi, "picture description"],
];

/** Swapped only when the owner never used the word: a business may well sell "SEO" or be called "Hero". */
const UNLESS_OWN: Array<[RegExp, RegExp, string]> = [
  [/\bhero\b/i, /\b(home|about|contact|menu)(?:[-\u2010\u2011 ]?page)? hero\b/gi, "top of the $1 page"],
  [/\bhero\b/i, /\bhero\b/gi, "top section"],
  [/\bseo\b/i, /\bSEO\b/g, "Google search"],
];

/** `own` is what the owner typed plus their business name and description. */
export function plainWords(text: string, own = ""): string {
  const swapped = SWAPS.reduce((t, [re, to]) => t.replace(re, to), text);
  return UNLESS_OWN.reduce((t, [word, re, to]) => (word.test(own) ? t : t.replace(re, to)), swapped);
}

/** The model's reply without markdown or leaked tool arguments. "" when nothing readable is left. */
export function plainReply(text: string, own = ""): string {
  let t = text;
  const start = t.search(/[[{]\s*(?:\{\s*)?"[a-zA-Z_]+"\s*:/);
  if (start !== -1) {
    const end = Math.max(t.lastIndexOf("}"), t.lastIndexOf("]"));
    t = `${t.slice(0, start)}${end > start ? t.slice(end + 1) : ""}`;
  }
  t = plainWords(t.replace(/[*_`#]+/g, ""), own).trim();
  return /[a-z]{2}/i.test(t) ? t : "";
}

const FIELD_NAMES: Record<string, string> = {
  headline: "Headline", subtext: "Words under the headline", ctaText: "Button", linkText: "Link", title: "Title", subtitle: "Line under the title",
  desc: "Description", description: "Description", body: "Text", intro: "Opening line", question: "Question", answer: "Answer", name: "Name",
  role: "Role", bio: "About them", quote: "What they said", company: "Company", alt: "Picture description", caption: "Caption",
};

/** "items[2].desc" → "Description (number 2)". Business detail labels, already plain, pass through. */
export function plainField(path: string): string {
  const last = path.split(".").pop() ?? path;
  const key = last.replace(/\[\d+\]$/, "");
  const at = [...path.matchAll(/\[(\d+)\]/g)].pop()?.[1];
  const name = FIELD_NAMES[key] ?? key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
  return at ? `${name} (number ${at})` : name;
}
