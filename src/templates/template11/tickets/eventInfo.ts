// Event details for ticket products. Relative imports only (Node test runner).

/**
 * Owners write event details as "Label: value" lines in the ticket's description, e.g.
 *   Date: Saturday 14 February 2027
 *   Time: 7pm till late
 *   Venue: Eko Hotel, Victoria Island, Lagos
 * These come out as ticket facts; every other line stays as the description.
 */
export type EventFact = { label: string; value: string };
export type EventInfo = {
  facts: EventFact[];
  /** The description without the fact lines. */
  body: string;
  /** The event day (local midnight) when a Date line has a day, month and year; else null. */
  date: Date | null;
  /** Short date for stubs and cards, e.g. "Sat 14 Feb". Null without a parsed date. */
  shortDate: string | null;
  venue: string | null;
};

const LABELS: Record<string, string> = {
  date: "Date",
  when: "Date",
  day: "Date",
  time: "Time",
  doors: "Doors",
  "doors open": "Doors",
  venue: "Venue",
  where: "Venue",
  location: "Venue",
  "dress code": "Dress code",
  dress: "Dress code",
  age: "Age",
  "age limit": "Age",
};

const FACT_RE = /^\s*([a-z][a-z ]{1,14}?)\s*[:–—-]\s+(.{1,140})$/i;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function monthIndex(word: string): number {
  return MONTHS.indexOf(word.slice(0, 3).toLowerCase());
}

/** "Sat 14 February 2027", "14th Feb, 2027", "February 14, 2027" or "2027-02-14" → that day; else null. */
export function parseEventDate(text: string): Date | null {
  const t = text.replace(/,/g, " ");
  let y: number, m: number, d: number;
  const iso = t.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  const dayFirst = t.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]{3,9})\.?\s+(\d{4})\b/i);
  const monthFirst = t.match(/\b([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?\s+(\d{4})\b/i);
  if (iso) {
    [y, m, d] = [Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])];
  } else if (dayFirst && monthIndex(dayFirst[2]) >= 0) {
    [y, m, d] = [Number(dayFirst[3]), monthIndex(dayFirst[2]), Number(dayFirst[1])];
  } else if (monthFirst && monthIndex(monthFirst[1]) >= 0) {
    [y, m, d] = [Number(monthFirst[3]), monthIndex(monthFirst[1]), Number(monthFirst[2])];
  } else {
    return null;
  }
  const date = new Date(y, m, d);
  return date.getFullYear() === y && date.getMonth() === m && date.getDate() === d ? date : null;
}

export function eventInfo(description: string | null): EventInfo {
  const facts: EventFact[] = [];
  const rest: string[] = [];
  for (const line of (description ?? "").split(/\r?\n/)) {
    const m = line.match(FACT_RE);
    const label = m ? LABELS[m[1].trim().toLowerCase()] : undefined;
    if (m && label && !facts.some((f) => f.label === label)) facts.push({ label, value: m[2].trim() });
    else rest.push(line);
  }
  const dateText = facts.find((f) => f.label === "Date")?.value;
  const date = dateText ? parseEventDate(dateText) : null;
  return {
    facts,
    body: rest.join("\n").replace(/\n{3,}/g, "\n\n").trim(),
    date,
    shortDate: date
      ? `${DAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()][0].toUpperCase()}${MONTHS[date.getMonth()].slice(1)}`
      : null,
    venue: facts.find((f) => f.label === "Venue")?.value ?? null,
  };
}

/** True once the whole event day has gone by (sales close the day after). */
export function eventPassed(info: Pick<EventInfo, "date">, now: Date = new Date()): boolean {
  if (!info.date) return false;
  const end = new Date(info.date.getFullYear(), info.date.getMonth(), info.date.getDate() + 1);
  return now.getTime() >= end.getTime();
}
