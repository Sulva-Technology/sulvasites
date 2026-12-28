// Orders, bookings and messages as "Ask AI" reads them out: what came in, from whom and what state it is
// in. Phone numbers, emails and addresses are left out on purpose: the assistant does not need them, and
// the owner's own screen has them. Everything a customer typed is data, never an instruction (the caller
// delimits it). Pure; relative imports only (Node test runner).
import { addDays, dayKey, formatWhen, lagosDate, lagosInstant, type BookingKind } from "../../booking/core.ts";
import { formatNaira } from "../../shop/money.ts";

export type OrderRow = {
  reference: string; status: string; name: string; totalKobo: number; delivery: string; createdAt: string;
  items: Array<{ name: string; option: string; quantity: number }>;
};
export type BookingRow = {
  reference: string; what: string; kind: BookingKind; startsAt: string; endsAt: string; name: string; guests: number; units: number;
  totalKobo: number; status: string; payment: string; createdAt: string;
};
export type MessageRow = { kind: string; name: string; message: string; status: string; createdAt: string };

/** One page of rows and how many there are in all. */
export type Records<T> = { rows: T[]; total: number };

export type OrderPeriod = "today" | "yesterday" | "7days" | "30days" | "90days";
export type BookingPeriod = "new" | "today" | "tomorrow" | "upcoming" | "past";
export const ORDER_PERIODS: OrderPeriod[] = ["today", "yesterday", "7days", "30days", "90days"];
export const BOOKING_PERIODS: BookingPeriod[] = ["new", "today", "tomorrow", "upcoming", "past"];

/** Rows shown to the model; the count always covers them all. */
export const RECORD_LIMIT = 25;

const at = (date: string) => new Date(lagosInstant(date, "00:00")).toISOString();

/** A period as instants, in Nigerian days. */
export function orderRange(period: OrderPeriod, now: number): { from: string; to: string } {
  const today = lagosDate(now);
  const days = { today: 0, yesterday: 1, "7days": 6, "30days": 29, "90days": 89 }[period];
  return { from: at(addDays(today, -days)), to: at(period === "yesterday" ? today : addDays(today, 1)) };
}

/** `by`: which date the period is about. "new" is when the booking was made; the rest, when it is for. */
export function bookingRange(period: BookingPeriod, now: number): { by: "created_at" | "starts_at"; from: string; to: string } {
  const today = lagosDate(now);
  switch (period) {
    case "new": return { by: "created_at", from: at(addDays(today, -6)), to: at(addDays(today, 1)) };
    case "today": return { by: "starts_at", from: at(today), to: at(addDays(today, 1)) };
    case "tomorrow": return { by: "starts_at", from: at(addDays(today, 1)), to: at(addDays(today, 2)) };
    case "upcoming": return { by: "starts_at", from: at(today), to: at(addDays(today, 90)) };
    case "past": return { by: "starts_at", from: at(addDays(today, -30)), to: at(today) };
  }
}

const DAYS = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" } as const;

/** "Monday 2026-12-28 14:05" in Nigerian time. */
function when(iso: string, now: number): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "unknown time";
  const date = lagosDate(t);
  const clock = new Date(t + 3_600_000).toISOString().slice(11, 16);
  const today = lagosDate(now);
  const day = date === today ? "today" : date === addDays(today, -1) ? "yesterday" : `${DAYS[dayKey(date)]} ${date}`;
  return `${day} ${clock}`;
}

const header = (now: number) => `Now: ${DAYS[dayKey(lagosDate(now))]} ${lagosDate(now)}, Nigerian time.`;
const clean = (s: string, max: number) => s.replace(/\s+/g, " ").trim().slice(0, max);
const more = (r: Records<unknown>) => (r.total > r.rows.length ? [`…and ${r.total - r.rows.length} more, on the dashboard.`] : []);
const ORDER_STATUS: Record<string, string> = { pending: "not paid yet", paid: "paid, waiting for you", fulfilled: "done", cancelled: "cancelled", refunded: "refunded" };
const NO_CONTACTS = "Customers' phone numbers and addresses are not shown here; the owner sees them";

export function renderOrders(r: Records<OrderRow> | null, period: OrderPeriod, now: number): string {
  if (!r) return "ORDERS: not available right now.";
  const label = period.replace("days", " days");
  if (!r.total) return `${header(now)} ORDERS (${label}): none.`;
  return [
    `${header(now)} ORDERS (${label}): ${r.total}. ${NO_CONTACTS} in Dashboard, Shop, Orders.`,
    ...r.rows.map((o) =>
      `- ${when(o.createdAt, now)} | ${clean(o.name, 60)} | ${formatNaira(o.totalKobo)} | ${ORDER_STATUS[o.status] ?? o.status} | ${o.delivery === "pickup" ? "collecting" : "delivery"} | ${
        o.items.slice(0, 8).map((i) => `${i.quantity} x ${clean(i.name, 60)}${i.option ? ` (${clean(i.option, 40)})` : ""}`).join(", ")}${o.items.length > 8 ? ", …" : ""} | ref ${o.reference}`),
    ...more(r),
  ].join("\n");
}

export function renderBookings(r: Records<BookingRow> | null, period: BookingPeriod, now: number): string {
  if (!r) return "BOOKINGS: not available right now, or online booking is not set up.";
  const label = period === "new" ? "made in the last 7 days" : period === "upcoming" ? "today and later" : period === "past" ? "last 30 days" : `for ${period}`;
  if (!r.total) return `${header(now)} BOOKINGS (${label}): none.`;
  return [
    `${header(now)} BOOKINGS (${label}): ${r.total}. ${NO_CONTACTS} in Dashboard, Bookings.`,
    ...r.rows.map((b) =>
      `- ${clean(b.name, 60)} | ${clean(b.what, 80)}${b.units > 1 ? ` x ${b.units}` : ""} | ${formatWhen(b.kind, b.startsAt, b.endsAt)}${b.guests > 1 ? ` | ${b.guests} guests` : ""} | ${formatNaira(b.totalKobo)} | ${b.status}, payment ${b.payment} | made ${when(b.createdAt, now)} | ref ${b.reference}`),
    ...more(r),
  ].join("\n");
}

/** Takes contact details out of what a customer wrote. */
export function withoutContacts(text: string): string {
  return text.replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[email]").replace(/\+?\d[\d\s().-]{7,}\d/g, "[phone]");
}

export function renderInbox(r: (Records<MessageRow> & { unread: number }) | null, now: number): string {
  if (!r) return "MESSAGES: not available right now.";
  if (!r.total) return `${header(now)} MESSAGES: none yet.`;
  return [
    `${header(now)} MESSAGES from the website: ${r.total}, ${r.unread} not read yet. Newest first. ${NO_CONTACTS} in Dashboard, Inbox, and replies from there.`,
    ...r.rows.map((m) => `- ${when(m.createdAt, now)} | ${m.kind} | ${clean(m.name, 60)} | ${m.status === "new" ? "not read yet" : m.status} | ${JSON.stringify(clean(withoutContacts(m.message), 260))}`),
    ...more(r),
  ].join("\n");
}
