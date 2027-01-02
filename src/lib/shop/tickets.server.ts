import type { SupabaseClient } from "@supabase/supabase-js";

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
  order_items: { name: string; variant_label: string | null; quantity: number };
  orders: { customer_name: string | null; customer_phone: string | null; customer_email: string | null; reference: string; status: string };
};
const COLUMNS = "code, seat, checked_in_at, order_items!inner(name, variant_label, quantity), orders!inner(customer_name, customer_phone, customer_email, reference, status)";

const ticket = (r: Row): EventTicket => ({
  code: r.code, event: r.order_items.name, tier: r.order_items.variant_label, seat: r.seat, quantity: r.order_items.quantity, checkedInAt: r.checked_in_at,
});

/** The tickets of one paid order on a ticket-selling site. Empty for every other site, and never an error: the page still shows the order. */
export async function orderTickets(db: SupabaseClient, siteId: string, orderId: string): Promise<EventTicket[]> {
  try {
    const { data: site } = await db.from("sites").select("template_key").eq("id", siteId).maybeSingle();
    if (!templateSellsTickets(String(site?.template_key ?? ""))) return [];
    check((await db.rpc("issue_event_tickets", { p_site: siteId, p_order: orderId })).error);
    const { data, error } = await db.from("event_tickets").select(COLUMNS).eq("order_id", orderId).order("order_item_id").order("seat");
    check(error);
    return ((data ?? []) as unknown as Row[]).map(ticket);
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
    const { data, error } = await db.from("event_tickets").select(COLUMNS).eq("site_id", siteId)
      .in("orders.status", ["paid", "fulfilled"]).order("code").range(out.length, out.length + PAGE - 1);
    check(error);
    const rows = (data ?? []) as unknown as Row[];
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
