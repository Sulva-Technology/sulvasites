/** Event and ticket rules. Times are Africa/Lagos. Relative imports only (Node test runner); the database enforces capacity (053). */
import { formatNaira, isDate, isTime, lagosInstant } from "../booking/core.ts";

/** Its own key, because restaurants have a text page keyed "events" (Private dining). */
export const EVENTS_NAV_KEY = "event-list";
export const MAX_PER_ORDER = 20;
/** Smallest ticket price (NGN 100); below that it is free. */
export const MIN_PRICE_KOBO = 10_000;
/** An event with no end time is over this long after it starts. */
const DEFAULT_LENGTH_MS = 6 * 3_600_000;

export type TicketType = { id: string; name: string; note: string; price_kobo: number; /** Null: no limit. */ left: number | null };
export type SiteEvent = {
  id: string;
  slug: string;
  name: string;
  description: string;
  starts_at: string;
  ends_at: string | null;
  venue: string;
  address: string;
  photo: string | null;
  tickets: TicketType[];
};
/** How a paid ticket is paid for: by card, by arranging it on WhatsApp, or not online at all. */
export type EventPay = "card" | "whatsapp" | null;

export const eventOver = (e: Pick<SiteEvent, "starts_at" | "ends_at">, now: number) =>
  (e.ends_at ? Date.parse(e.ends_at) : Date.parse(e.starts_at) + DEFAULT_LENGTH_MS) <= now;

/** What is coming up, soonest first, and what has been, latest first. */
export function splitEvents<T extends Pick<SiteEvent, "starts_at" | "ends_at">>(events: T[], now: number): { upcoming: T[]; past: T[] } {
  const by = (a: T, b: T) => Date.parse(a.starts_at) - Date.parse(b.starts_at);
  return { upcoming: events.filter((e) => !eventOver(e, now)).sort(by), past: events.filter((e) => eventOver(e, now)).sort((a, b) => by(b, a)) };
}

// Written out by hand: a browser's own date words can differ from the server's, and the page would flicker.
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const lagos = (v: string) => new Date(Date.parse(v) + 3_600_000);
const day = (v: string) => {
  const d = lagos(v);
  return `${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};
const time = (v: string) => {
  const d = lagos(v);
  const [h, m] = [d.getUTCHours(), d.getUTCMinutes()];
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`;
};

/** "Sat, 3 Oct 2027, 9 am to 4 pm", or with both dates when it ends on another day. */
export function formatEventWhen(startsAt: string, endsAt: string | null): string {
  const start = `${day(startsAt)}, ${time(startsAt)}`;
  if (!endsAt) return start;
  // A party that runs past midnight is still one night.
  const sameNight = day(startsAt) === day(endsAt) || Date.parse(endsAt) - Date.parse(startsAt) < 18 * 3_600_000;
  return `${start} to ${sameNight ? "" : `${day(endsAt)}, `}${time(endsAt)}`;
}

/** The day and month for a card's date badge. */
export const eventBadge = (startsAt: string) => ({ day: String(lagos(startsAt).getUTCDate()), month: MONTHS[lagos(startsAt).getUTCMonth()]! });

export function priceRange(tickets: TicketType[]): string {
  if (tickets.length === 0) return "";
  const prices = tickets.map((t) => t.price_kobo);
  const low = Math.min(...prices);
  if (Math.max(...prices) === 0) return "Free";
  if (low === 0) return "Free and paid tickets";
  return prices.every((p) => p === low) ? formatNaira(low) : `From ${formatNaira(low)}`;
}

export const soldOut = (tickets: TicketType[]) => tickets.length > 0 && tickets.every((t) => t.left === 0);
/** How many of a ticket one buyer may pick. */
export const maxOf = (t: TicketType) => Math.min(MAX_PER_ORDER, t.left ?? MAX_PER_ORDER);

export const placeOf = (e: Pick<SiteEvent, "venue" | "address">) => [e.venue.trim(), e.address.trim()].filter(Boolean).join(", ");
export const mapLink = (e: Pick<SiteEvent, "venue" | "address">) => {
  const place = placeOf(e);
  return place ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}` : null;
};

export function eventSlug(name: string): string {
  return name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 70).replace(/^-+|-+$/g, "") || "event";
}

// ---------- addresses ----------

export type EventsView = { kind: "list" } | { kind: "event"; slug: string } | { kind: "order"; reference: string };

/** What /events/... shows, or null for an address that doesn't exist. */
export function parseEventsPath(path: string[] | undefined): EventsView | null {
  if (!path?.length) return { kind: "list" };
  if (path.length === 1 && path[0] !== "order") return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(path[0]!) ? { kind: "event", slug: path[0]! } : null;
  return path.length === 2 && path[0] === "order" && /^SV-[0-9A-Z]{6,12}-[0-9A-Z]{6}$/.test(path[1]!) ? { kind: "order", reference: path[1]! } : null;
}

// ---------- the owner's form ----------

/** A moment as the form's date and time boxes show it. */
export function lagosParts(iso: string): { date: string; time: string } {
  const v = new Date(Date.parse(iso) + 3_600_000).toISOString();
  return { date: v.slice(0, 10), time: v.slice(11, 16) };
}

/** Start and end from the form. An end time with no end date, at or before the start, means the next morning. */
export function eventTimes(f: { date: string; time: string; endDate: string; endTime: string }): { starts_at: string; ends_at: string | null } | { error: string } {
  if (!isDate(f.date) || !isTime(f.time)) return { error: "Choose the date and the start time." };
  const start = lagosInstant(f.date, f.time);
  if (!f.endTime) return f.endDate ? { error: "Choose the time it ends, or clear the end date." } : { starts_at: new Date(start).toISOString(), ends_at: null };
  if (!isTime(f.endTime) || (f.endDate && !isDate(f.endDate))) return { error: "Check when it ends." };
  let end = lagosInstant(f.endDate || f.date, f.endTime);
  if (!f.endDate && end <= start) end += 86_400_000;
  return end <= start ? { error: "It can't end before it starts." } : { starts_at: new Date(start).toISOString(), ends_at: new Date(end).toISOString() };
}

// ---------- buying ----------

export type EventOrderInput = {
  eventId: string;
  lines: Array<{ typeId: string; quantity: number }>;
  /** The total the buyer saw. */
  expectedKobo: number;
  name: string;
  phone: string;
  email: string | null;
  returnUrl: string | null;
  honeypot: boolean;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");

export function parseEventOrder(body: unknown): { ok: true; value: EventOrderInput } | { ok: false; error: string } {
  const fail = (error: string) => ({ ok: false as const, error });
  if (!body || typeof body !== "object" || Array.isArray(body)) return fail("Invalid request.");
  const b = body as Record<string, unknown>;
  if (typeof b.eventId !== "string" || !UUID_RE.test(b.eventId)) return fail("Invalid request.");
  const picked = new Map<string, number>();
  for (const l of Array.isArray(b.lines) ? b.lines.slice(0, 20) : []) {
    const { typeId, quantity } = (l ?? {}) as { typeId?: unknown; quantity?: unknown };
    if (typeof typeId !== "string" || !UUID_RE.test(typeId) || !Number.isInteger(quantity) || (quantity as number) < 0) return fail("Check your tickets.");
    if ((quantity as number) > 0) picked.set(typeId, (picked.get(typeId) ?? 0) + (quantity as number));
  }
  const lines = [...picked].map(([typeId, quantity]) => ({ typeId, quantity }));
  const count = lines.reduce((n, l) => n + l.quantity, 0);
  if (count === 0) return fail("Choose at least one ticket.");
  if (count > MAX_PER_ORDER) return fail(`You can take up to ${MAX_PER_ORDER} tickets at once.`);
  if (!Number.isSafeInteger(b.expectedKobo) || (b.expectedKobo as number) < 0) return fail("Invalid request.");
  const name = text(b.name, 120);
  if (!name) return fail("Please enter your name.");
  const phone = text(b.phone, 30);
  const digits = phone.replace(/\D/g, "").length;
  if (phone.length > 20 || !/^\+?[\d\s\-().]+$/.test(phone) || digits < 7 || digits > 15) return fail("Please enter a valid phone number.");
  const email = text(b.email, 254).toLowerCase() || null;
  if (email && !EMAIL_RE.test(email)) return fail("Please enter a valid email address.");
  return {
    ok: true,
    value: {
      eventId: b.eventId, lines, expectedKobo: b.expectedKobo as number, name, phone, email,
      returnUrl: typeof b.returnUrl === "string" ? b.returnUrl.slice(0, 500) : null,
      honeypot: typeof b.website === "string" && b.website.trim().length > 0,
    },
  };
}

/** The message a buyer sends the business to pay for reserved tickets. */
export function ticketWhatsAppText(i: { business: string; event: string; when: string; lines: Array<{ name: string; quantity: number }>; totalKobo: number; buyer: string; reference: string; link: string }): string {
  return [
    `Hello ${i.business}, I'd like these tickets:`, `Ref: ${i.reference}`, "", `${i.event}, ${i.when}`,
    ...i.lines.map((l) => `${l.quantity} × ${l.name}`), `Total: ${formatNaira(i.totalKobo)}`, "", `Name: ${i.buyer}`, "",
    `Please tell me how to pay. My tickets will show here once you confirm: ${i.link}`,
  ].join("\n");
}

// ---------- search engines ----------

/** schema.org data, so Google can list the event with its date, place and price. */
export function eventJsonLd(e: SiteEvent, i: { url: string | undefined; organizer: string; now: number }): Record<string, unknown> {
  const place = placeOf(e);
  return {
    "@context": "https://schema.org",
    "@type": "Event",
    name: e.name,
    startDate: e.starts_at,
    ...(e.ends_at && { endDate: e.ends_at }),
    ...(e.description && { description: e.description.slice(0, 500) }),
    ...(e.photo && { image: [e.photo] }),
    ...(i.url && { url: i.url }),
    eventStatus: "https://schema.org/EventScheduled",
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    ...(place && { location: { "@type": "Place", name: e.venue.trim() || place, address: e.address.trim() || place } }),
    organizer: { "@type": "Organization", name: i.organizer },
    ...(e.tickets.length > 0 && !eventOver(e, i.now) && {
      offers: e.tickets.map((t) => ({
        "@type": "Offer", name: t.name, price: (t.price_kobo / 100).toFixed(2), priceCurrency: "NGN",
        availability: `https://schema.org/${t.left === 0 ? "SoldOut" : "InStock"}`, ...(i.url && { url: i.url }),
      })),
    }),
  };
}
