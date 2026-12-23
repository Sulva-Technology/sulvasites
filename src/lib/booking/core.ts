/**
 * Pure booking rules: Lagos time, free slots, stays, deposits and request validation.
 * No imports, so the Node test runner can load it. Capacity is enforced in the database (044).
 */
import { waLinkNumber } from "../whatsapp/phone.ts";

export type BookingKind = "service" | "room";
export type Hours = Partial<Record<DayKey, Array<[string, string]>>>;
export type DayKey = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

export const DAY_KEYS: DayKey[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
export const MAX_NIGHTS = 30;
export const HOLD_MINUTES = 30;
/** Smallest card charge worth starting (NGN 100). */
export const MIN_DEPOSIT_KOBO = 10_000;

export type BookingSettings = {
  enabled: boolean;
  hours: Hours;
  slot_minutes: number;
  notice_hours: number;
  window_days: number;
  deposit_percent: number;
  auto_confirm: boolean;
  check_in_time: string;
  check_out_time: string;
  policy: string;
};

export const DEFAULT_SETTINGS: BookingSettings = {
  enabled: false,
  hours: { mon: [["09:00", "17:00"]], tue: [["09:00", "17:00"]], wed: [["09:00", "17:00"]], thu: [["09:00", "17:00"]], fri: [["09:00", "17:00"]], sat: [["09:00", "17:00"]] },
  slot_minutes: 30,
  notice_hours: 2,
  window_days: 60,
  deposit_percent: 0,
  auto_confirm: false,
  check_in_time: "14:00",
  check_out_time: "12:00",
  policy: "",
};

export type BookingResource = {
  id: string;
  kind: BookingKind;
  name: string;
  description: string;
  price_kobo: number;
  duration_minutes: number;
  capacity: number;
  max_guests: number;
  photo: string | null;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY_MS = 86_400_000;

export function isDate(v: unknown): v is string {
  if (typeof v !== "string" || !DATE_RE.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v;
}

export function isTime(v: unknown): v is string {
  return typeof v === "string" && TIME_RE.test(v);
}

/** Nigeria is UTC+1 all year. */
export function lagosInstant(date: string, time: string): number {
  return Date.parse(`${date}T${time}:00+01:00`);
}

export function lagosDate(now: number): string {
  return new Date(now + 3_600_000).toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

export function dayKey(date: string): DayKey {
  return DAY_KEYS[(new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7]!;
}

/** Keeps only well-formed open periods. */
export function cleanHours(raw: unknown): Hours {
  const out: Hours = {};
  if (!raw || typeof raw !== "object") return out;
  for (const day of DAY_KEYS) {
    const periods = (raw as Record<string, unknown>)[day];
    if (!Array.isArray(periods)) continue;
    const ok = periods.filter((p): p is [string, string] => Array.isArray(p) && isTime(p[0]) && isTime(p[1]) && p[0] < p[1]).slice(0, 4);
    if (ok.length) out[day] = ok.map((p) => [p[0], p[1]]);
  }
  return out;
}

const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const toClock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export function withinWindow(date: string, windowDays: number, now: number): boolean {
  const today = lagosDate(now);
  return date >= today && date <= addDays(today, windowDays);
}

/** Start times on `date` that fit inside opening hours and respect the notice period. */
export function daySlots(settings: BookingSettings, durationMinutes: number, date: string, now: number): string[] {
  if (!isDate(date) || !withinWindow(date, settings.window_days, now)) return [];
  const earliest = now + settings.notice_hours * 3_600_000;
  const out = new Set<string>();
  for (const [open, close] of settings.hours[dayKey(date)] ?? []) {
    for (let m = toMinutes(open); m + durationMinutes <= toMinutes(close); m += settings.slot_minutes) {
      const time = toClock(m);
      if (lagosInstant(date, time) >= earliest) out.add(time);
    }
  }
  return [...out].sort();
}

export type Stay = { startsAt: number; endsAt: number; nights: number };

export function stayRange(settings: BookingSettings, checkIn: string, checkOut: string, now: number): Stay | null {
  if (!isDate(checkIn) || !isDate(checkOut) || !withinWindow(checkIn, settings.window_days, now)) return null;
  const nights = Math.round((Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / DAY_MS);
  if (nights < 1 || nights > MAX_NIGHTS) return null;
  return { startsAt: lagosInstant(checkIn, settings.check_in_time), endsAt: lagosInstant(checkOut, settings.check_out_time), nights };
}

export function depositKobo(totalKobo: number, percent: number): number {
  if (percent <= 0 || totalKobo < MIN_DEPOSIT_KOBO) return 0;
  return Math.min(totalKobo, Math.max(MIN_DEPOSIT_KOBO, Math.ceil((totalKobo * Math.min(percent, 100)) / 100)));
}

export type BookingInput = {
  resourceId: string;
  date: string;
  time: string | null;
  checkOut: string | null;
  units: number;
  guests: number;
  name: string;
  email: string | null;
  phone: string;
  note: string;
  returnUrl: string | null;
  honeypot: boolean;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;

const text = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim().slice(0, max) : "";

export function parseBookingBody(body: unknown): { ok: true; value: BookingInput } | { ok: false; error: string } {
  const fail = (error: string) => ({ ok: false as const, error });
  if (!body || typeof body !== "object" || Array.isArray(body)) return fail("Invalid request.");
  const b = body as Record<string, unknown>;
  if (typeof b.resourceId !== "string" || !UUID_RE.test(b.resourceId)) return fail("Choose what you are booking.");
  if (!isDate(b.date)) return fail("Choose a date.");
  const time = isTime(b.time) ? b.time : null;
  const checkOut = isDate(b.checkOut) ? b.checkOut : null;
  if (!time && !checkOut) return fail("Choose a time or a check-out date.");
  const units = b.units === undefined ? 1 : Number(b.units);
  const guests = b.guests === undefined ? 1 : Number(b.guests);
  if (!Number.isInteger(units) || units < 1 || units > 20) return fail("Check the number of rooms.");
  if (!Number.isInteger(guests) || guests < 1 || guests > 200) return fail("Check the number of guests.");
  const name = text(b.name, 120).replace(/\s+/g, " ");
  if (!name) return fail("Please enter your name.");
  const phone = text(b.phone, 30);
  const digits = phone.replace(/\D/g, "");
  if (phone.length > 20 || !/^\+?[\d\s\-().]+$/.test(phone) || digits.length < 7 || digits.length > 15) {
    return fail("Please enter a valid phone number.");
  }
  const email = text(b.email, 254).toLowerCase() || null;
  if (email && !EMAIL_RE.test(email)) return fail("Please enter a valid email address.");
  return {
    ok: true,
    value: {
      resourceId: b.resourceId, date: b.date, time, checkOut, units, guests, name, email, phone,
      note: text(b.note, 1000),
      returnUrl: typeof b.returnUrl === "string" ? b.returnUrl.slice(0, 500) : null,
      honeypot: typeof b.website === "string" && b.website.trim().length > 0,
    },
  };
}

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
export const BOOKING_REFERENCE_RE = /^BK-[0-9A-Z]{6,12}-[0-9A-Z]{6}$/;

export function newBookingReference(now: number, rand: (max: number) => number): string {
  let suffix = "";
  for (let i = 0; i < 6; i++) suffix += ALPHABET[rand(ALPHABET.length)];
  return `BK-${Math.floor(now).toString(36).toUpperCase().padStart(6, "0")}-${suffix}`;
}

export function isBookingReference(v: unknown): v is string {
  return typeof v === "string" && BOOKING_REFERENCE_RE.test(v);
}

export function formatNaira(kobo: number): string {
  return `₦${(kobo / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 })}`;
}

export function formatWhen(kind: BookingKind, startsAt: string, endsAt: string): string {
  const day = (v: string) => new Date(v).toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" });
  if (kind === "room") return `${day(startsAt)} to ${day(endsAt)}`;
  return `${day(startsAt)}, ${new Date(startsAt).toLocaleTimeString("en-NG", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" })}`;
}

/** A ready WhatsApp message telling the customer where their booking stands. Null when the number can't be one. */
export function bookingWhatsAppLink(b: { name: string; phone: string; resource_name: string; kind: BookingKind; starts_at: string; ends_at: string; status: string; reference: string }, business: string): string | null {
  const number = waLinkNumber(b.phone);
  const status = { pending: "has been received", confirmed: "is confirmed", cancelled: "has been cancelled" }[b.status];
  if (!number || !status) return null;
  const from = business.trim() ? ` with ${business.trim()}` : "";
  const text = `Hello ${b.name}, your booking${from} ${status}.\n${b.resource_name}, ${formatWhen(b.kind, b.starts_at, b.ends_at)}\nReference: ${b.reference}`;
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}
