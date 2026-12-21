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
