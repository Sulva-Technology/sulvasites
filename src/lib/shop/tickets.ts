// Event ticket rules for ticket-selling templates. Relative imports only (Node test runner).
import { templateSellsTickets } from "../../templates/meta.ts";

type FulfilmentSettings = {
  delivery_fee_kobo: number;
  delivery_zones: unknown[];
  pickup_enabled: boolean;
};

/**
 * Tickets are never delivered: the buyer shows their order reference at the door. On a ticket
 * template, checkout always accepts "pickup" (collect at the door) and never charges delivery,
 * whatever the shop's delivery settings say.
 */
export function ticketCheckoutSettings<T extends FulfilmentSettings>(templateKey: string | null | undefined, settings: T): T {
  if (!templateKey || !templateSellsTickets(templateKey)) return settings;
  return { ...settings, pickup_enabled: true, delivery_fee_kobo: 0, delivery_zones: [] };
}

// ---------- tickets and the door ----------

/** One guest's ticket, as the buyer and the door see it. */
export type EventTicket = {
  code: string; event: string; tier: string | null; seat: number; quantity: number; checkedInAt: string | null;
  /** From the Events screen; null for a Soirée product, which keeps its date in its description. */
  eventId: string | null; startsAt: string | null; endsAt: string | null; place: string;
};
/** A row of the guest list. */
export type GuestTicket = EventTicket & { name: string; phone: string; email: string; reference: string };
export type DoorResult = "ok" | "already" | "wrong_event" | "not_valid" | "not_found" | "undone";

/** What the QR code holds: a link, so a phone's ordinary camera opens the door screen with the code filled in. */
export const ticketLink = (origin: string, siteId: string, code: string, from: "shop" | "events" = "shop") => `${origin}/dashboard/${siteId}/${from}/door?code=${code}`;

/** What the door picks an event by. Two dates of one event share a name, so its id comes first. */
export const doorKey = (t: Pick<EventTicket, "eventId" | "event">) => t.eventId ?? t.event;

/** "A1B2C3D4E5F6" → "A1B2 C3D4 E5F6", for reading out. */
export const showCode = (code: string) => code.replace(/(.{4})(?=.)/g, "$1 ");

/** The ticket code in something scanned or typed: our link, or the code with any spacing and case. Null when there is none. */
export function readTicketCode(raw: string): string | null {
  const text = raw.trim();
  const inLink = /[?&]code=([0-9a-f]{12})(?:&|#|$)/i.exec(text)?.[1];
  const code = (inLink ?? text.replace(/[\s-]+/g, "")).toUpperCase();
  return /^[0-9A-F]{12}$/.test(code) ? code : null;
}

/** The guest list as a spreadsheet file. A cell that starts like a formula is quoted, since buyers type their own names. */
export function guestListCsv(guests: GuestTicket[]): string {
  const cell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
  const rows = guests.map((g) => [g.event, g.tier ?? "", g.name, g.phone, g.email, g.reference, showCode(g.code), g.checkedInAt ? "Yes" : "No", g.checkedInAt ?? ""]);
  return [["Event", "Ticket", "Name", "Phone", "Email", "Reference", "Code", "Came in", "Time"], ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
}
