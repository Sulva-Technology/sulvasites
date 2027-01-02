import type { SupabaseClient } from "@supabase/supabase-js";

import { placeOf } from "@/lib/events/core";
import { templateSellsTickets } from "@/templates/meta";

import type { EventTicket, GuestTicket } from "./tickets";

/** Migration 051 hasn't run: buyers fall back to their order reference, and the door screen says what to do. */
export class TicketsNotReadyError extends Error {}

function check(error: { code?: string; message?: string } | null): void {
  if (!error) return;
  // 42P01/42883 from Postgres, PGRST202/PGRST205 from its API: no such table or function.
  if (["42P01", "42883", "PGRST202", "PGRST205"].includes(error.code ?? "")) throw new TicketsNotReadyError();
  throw new Error("tickets");
}

type Row = {
  code: string; seat: number; checked_in_at: string | null;
  order_items: {
    name: string; variant_label: string | null; quantity: number; event_id?: string | null;
    events?: { starts_at: string; ends_at: string | null; venue: string; address: string } | null;
  };
  orders: { customer_name: string | null; customer_phone: string | null; customer_email: string | null; reference: string; status: string };
};
const columns = (item: string) => `code, seat, checked_in_at, order_items!inner(${item}), orders!inner(customer_name, customer_phone, customer_email, reference, status)`;
const COLUMNS = columns("name, variant_label, quantity, event_id, events(starts_at, ends_at, venue, address)");
/** Until migration 053 runs, every ticket is for a Soirée product. */
const OLD_COLUMNS = columns("name, variant_label, quantity");

const ticket = (r: Row): EventTicket => {
  const e = r.order_items.events;
  return {
    code: r.code, event: r.order_items.name, tier: r.order_items.variant_label, seat: r.seat, quantity: r.order_items.quantity, checkedInAt: r.checked_in_at,
    eventId: r.order_items.event_id ?? null, startsAt: e?.starts_at ?? null, endsAt: e?.ends_at ?? null, place: e ? placeOf(e) : "",
  };
};

/** Reads tickets, without event details on a database that has none (42703: no such column, PGRST200: no such link). */
async function read(run: (cols: string) => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>): Promise<Row[]> {
  let res = await run(COLUMNS);
  if (res.error && ["42703", "PGRST200"].includes(res.error.code ?? "")) res = await run(OLD_COLUMNS);
  check(res.error);
  return (res.data ?? []) as Row[];
}

/** The tickets of one paid order. Empty when it holds none, and never an error: the page still shows the order. */
export async function orderTickets(db: SupabaseClient, siteId: string, orderId: string): Promise<EventTicket[]> {
  try {
    const [{ data: site }, events] = await Promise.all([
      db.from("sites").select("template_key").eq("id", siteId).maybeSingle(),
      // No such column before migration 053: no events then.
      db.from("order_items").select("id").eq("order_id", orderId).not("event_id", "is", null).limit(1),
    ]);
    if (!events.data?.length && !templateSellsTickets(String(site?.template_key ?? ""))) return [];
    check((await db.rpc("issue_event_tickets", { p_site: siteId, p_order: orderId })).error);
    return (await read((cols) => db.from("event_tickets").select(cols).eq("order_id", orderId).order("order_item_id").order("seat"))).map(ticket);
  } catch (err) {
    console.error(err instanceof TicketsNotReadyError ? "[tickets] migration 051 has not been run" : "[tickets] could not load an order's tickets", { order: orderId });
    return [];
  }
}

const PAGE = 1000;
const MAX_GUESTS = 10_000;

/** Everyone with a valid ticket, for the door. */
export async function guestList(db: SupabaseClient, siteId: string): Promise<GuestTicket[]> {
  // Orders paid on WhatsApp get their tickets here, if the buyer hasn't opened their order yet.
  check((await db.rpc("issue_event_tickets", { p_site: siteId })).error);
  const out: GuestTicket[] = [];
  while (out.length < MAX_GUESTS) {
    const from = out.length;
    const rows = await read((cols) => db.from("event_tickets").select(cols).eq("site_id", siteId)
      .in("orders.status", ["paid", "fulfilled"]).order("code").range(from, from + PAGE - 1));
    out.push(...rows.map((r) => ({
      ...ticket(r), name: r.orders.customer_name ?? "", phone: r.orders.customer_phone ?? "", email: r.orders.customer_email ?? "", reference: r.orders.reference,
    })));
    if (rows.length < PAGE) break;
  }
  return out;
}

export async function checkIn(db: SupabaseClient, i: { siteId: string; code: string; by: string; event: string | null; undo: boolean }): Promise<Record<string, unknown>> {
  const { data, error } = await db.rpc("check_in_ticket", { p_site: i.siteId, p_code: i.code, p_by: i.by, p_event: i.event, p_undo: i.undo });
  check(error);
  return (data ?? { result: "not_found" }) as Record<string, unknown>;
}
