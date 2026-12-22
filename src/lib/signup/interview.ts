// The signup "Your content" questions: a few plain questions for the owner's trade, answered in
// everyday words, turned into the same OwnerDetails the builder already reads. No AI call and no
// format to follow, so it works before the owner has an account. Pure: relative imports only.
import { normalizeBrief } from "../ai/brief.ts";
import { industryFor } from "../ai/templateChoice.ts";
import { contentKit } from "./contentKits.ts";
import { MAX_FREE_TEXT, emptyDetails, parseDetails, type OwnerDetails, type PromptInput } from "./ownerDetails.ts";

export type InterviewQuestion = {
  id: string;
  ask: string;
  /** One short line of help under the question. */
  hint: string;
  example: string;
  /** Answers the owner can tap instead of typing. */
  choices?: string[];
};
export type InterviewAnswers = Record<string, string>;

export const MAX_ANSWER_CHARS = 2000;
/** Two trade questions keep the whole thing to six; the rest can be added from the dashboard. */
const TRADE_QUESTIONS = 2;

export function interviewQuestions(a: PromptInput): InterviewQuestion[] {
  const brief = normalizeBrief({ businessName: a.businessName, whatTheyDo: a.whatTheyDo, location: a.city });
  const kit = contentKit(industryFor(brief, a.templateKey).key);
  return [
    { id: "offer", ask: kit.offerAsk, hint: "Put each one on its own line. Add the price if you want customers to see it.", example: kit.offerExample },
    ...kit.ask.slice(0, TRADE_QUESTIONS).map((ask) => ({ id: `trade:${ask}`, ask, hint: "Say it the way you would tell a customer.", example: "" })),
    {
      id: "hours", ask: "When are you open?", hint: "Tap one, or type your own.", example: "Mon to Fri 9am to 6pm, Sat 10am to 4pm",
      choices: ["Mon to Sat, 9am to 6pm", "Every day, 8am to 8pm", "Open 24 hours", "By appointment only"],
    },
    { id: "address", ask: "Where can customers find you?", hint: "Your shop or office address. Skip this if you only work online.", example: "12 Allen Avenue, Ikeja, Lagos" },
    { id: "story", ask: "How did your business start?", hint: "A few sentences are enough. We will tidy the words for you.", example: "I started baking for my neighbours in 2019..." },
  ];
}

const CURRENCY = "(?:₦|\\$|£|€|#|NGN\\s?|N(?=\\s?\\d))";
const AMOUNT = new RegExp(
  `^(.*?)[\\s,:=@–—-]*(?:\\b(?:for|at|is|costs?)\\s+)?((?:from\\s+)?)(${CURRENCY})?\\s?(\\d{1,3}(?:,\\d{3})+|\\d+(?:\\.\\d+)?)\\s?(k|m)?\\b\\s*(naira)?((?:\\s*(?:per|/|a|an|each)\\s*[a-z]*)?)\\s*[.]?$`,
  "i",
);

/** "Knotless braids - 15k" → name and "₦15,000". Null price when the line ends in no clear amount. */
function splitPrice(line: string): { name: string; price: string } {
  const none = { name: line, price: "" };
  const m = line.match(AMOUNT);
  if (!m) return none;
  const [, name, from, currency, digits, scale, naira, unit] = m;
  if (!name!.trim()) return none;
  const value = Number(digits!.replace(/,/g, "")) * (/^k$/i.test(scale ?? "") ? 1e3 : /^m$/i.test(scale ?? "") ? 1e6 : 1);
  const marked = !!(currency || scale || naira || digits!.includes(","));
  // "iPhone 15" and "Toyota Camry 2015" end in numbers that are not prices; "Jollof rice 2000" is one.
  if (!marked && (value < 100 || (value >= 1950 && value <= 2050 && value !== 2000))) return none;
  const symbol = currency && /[$£€]/.test(currency) ? currency : "₦";
  return {
    name: name!.replace(/[\s,:=@–—-]+$/, "").trim(),
    price: `${from ? "from " : ""}${symbol}${value.toLocaleString("en-NG", { maximumFractionDigits: 2 })}${unit ? ` ${unit.trim().replace(/^\/\s*/, "per ")}` : ""}`,
  };
}

/** What the owner sells, one item per line (or separated by commas). Sentences are kept as notes, not items. */
export function parseOffer(text: string): { items: Array<{ name: string; price: string }>; notes: string } {
  const lines = text.split(/\n+/).map((l) => l.replace(/^\s*(?:[-*•·]|\d{1,2}[.)])\s+/, "").trim()).filter(Boolean);
  const items: Array<{ name: string; price: string }> = [];
  const notes: string[] = [];
  for (const line of lines) {
    if (/^(i|we|my|our|it|you|they|na)\b/i.test(line)) {
      notes.push(line);
      continue;
    }
    // Commas inside 15,000 do not separate items.
    for (const part of line.split(/\s*;\s*|\s*,(?!\d{3}\b)\s*/).filter(Boolean)) {
      const item = splitPrice(part);
      if (item.name.length > 60) notes.push(part);
      else items.push(item);
    }
  }
  return { items, notes: notes.join("\n") };
}

/** The answers as owner details. `base` is anything the owner pasted, which the answers win over. */
function answersToDetails(questions: InterviewQuestion[], answers: InterviewAnswers, base: OwnerDetails): OwnerDetails {
  const get = (id: string) => (answers[id] ?? "").trim().slice(0, MAX_ANSWER_CHARS);
  const offer = parseOffer(get("offer"));
  const trade = questions.filter((q) => q.id.startsWith("trade:") && get(q.id)).map((q) => ({ question: q.ask, answer: get(q.id) }));
  const asked = new Set(trade.map((t) => t.question));
  return {
    ...base,
    services: offer.items.length ? offer.items.map((i) => ({ ...i, description: "" })) : base.services,
    openingHours: get("hours") || base.openingHours,
    address: get("address") || base.address,
    story: get("story") || base.story,
    goodToKnow: [...trade, ...base.goodToKnow.filter((g) => !asked.has(g.question))],
    notes: [offer.notes, base.notes].filter(Boolean).join("\n").slice(0, MAX_FREE_TEXT),
  };
}

export function answeredCount(questions: InterviewQuestion[], answers: InterviewAnswers): number {
  return questions.filter((q) => (answers[q.id] ?? "").trim()).length;
}

/** What the build request sends: the answers and anything pasted, as one details string. "" when there is nothing. */
export function composeDetails(questions: InterviewQuestion[], answers: InterviewAnswers, pasted: string): string {
  if (!answeredCount(questions, answers)) return pasted;
  const parsed = parseDetails(pasted);
  const base = parsed.kind === "json" ? parsed.details : { ...emptyDetails(), notes: parsed.kind === "text" ? parsed.text : "" };
  return JSON.stringify(answersToDetails(questions, answers, base));
}
