/** Emails about one shop order, to the shop and to the shopper. Relative imports only (unit-tested). */
import { formatNaira } from "./money.ts";

/** paid: card payment arrived. whatsapp: sent to the shop's WhatsApp, not paid yet. attention: money arrived but the order needs a look. refunded: the money has been sent back. */
export type OrderEmailEvent = "paid" | "whatsapp" | "attention" | "refunded";

export const REFUND_TIME = "It goes back to the card or account you paid with. Banks can take up to 10 working days to show it.";

export type OrderEmailInput = {
  siteName: string;
  reference: string;
  deliveryMethod: string;
  deliveryAddress: string | null;
  notes: string | null;
  customer: { name: string; email: string; phone: string };
  items: Array<{ name: string; variantLabel: string | null; quantity: number; lineTotalKobo: number }>;
  subtotalKobo: number;
  deliveryKobo: number;
  totalKobo: number;
  /** More was ordered than was in stock. */
  stockIssue: boolean;
  /** Event tickets: when and where, and the page that shows the buyer's QR codes. */
  tickets?: { when: string; place: string; url: string | null } | null;
};

type Mail = { subject: string; text: string; html: string };
type Row = [string, string];

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const oneLine = (s: string) => s.replace(/[\r\n\t]+/g, " ").trim();

function itemRows(i: OrderEmailInput): Row[] {
  return [
    ...i.items.map((it): Row => [`${it.quantity} × ${it.name}${it.variantLabel ? ` (${it.variantLabel})` : ""}`, formatNaira(it.lineTotalKobo)]),
    ...(i.deliveryKobo > 0 ? [["Subtotal", formatNaira(i.subtotalKobo)], ["Delivery", formatNaira(i.deliveryKobo)]] as Row[] : []),
    ["Total", formatNaira(i.totalKobo)],
  ];
}

const table = (rows: Row[]) =>
  `<table cellpadding="6" style="border-collapse:collapse">` +
  rows.map(([k, v]) => `<tr><td style="color:#666;vertical-align:top">${esc(k)}</td><td style="white-space:pre-wrap">${esc(v)}</td></tr>`).join("") +
  `</table>`;
const link = (url: string | null | undefined, label: string) => (url && /^https?:\/\//.test(url) ? `<p><a href="${esc(url)}">${esc(label)}</a></p>` : "");
const ticketRows = (i: OrderEmailInput): Row[] => (i.tickets ? [["When", i.tickets.when], ...(i.tickets.place ? [["Where", i.tickets.place]] as Row[] : [])] : []);
const lines = (rows: Row[]) => rows.map(([k, v]) => `${k}: ${v}`).join("\n");

/** To the shop: what was ordered, who by, where it goes, and a link to the order. */
export function buildShopOrderEmail(event: Exclude<OrderEmailEvent, "refunded">, i: OrderEmailInput, orderUrl: string): Mail {
  const site = oneLine(i.siteName);
  const total = formatNaira(i.totalKobo);
  const free = i.totalKobo === 0;
  const [title, intro] = i.tickets && event !== "attention" ? {
    paid: [free ? "New free tickets taken" : `Tickets sold: ${total}`, `Someone ${free ? "took free tickets" : "bought tickets"} on ${site}.`],
    whatsapp: [
      `Ticket request: ${total}`,
      `Someone wants tickets from ${site} and will message you on WhatsApp to pay. Once they have paid, open the order and press "Mark completed": that gives them their tickets.`,
    ],
  }[event] : {
    paid: [`New paid order: ${total}`, `You have a new order on ${site}, paid by card.`],
    whatsapp: [
      `New WhatsApp order: ${total}`,
      `Someone started an order on ${site} to send you on WhatsApp. It is not paid yet. If their message doesn't arrive, contact them with the details below.`,
    ],
    attention: [
      `Check this payment: order ${i.reference}`,
      `A card payment arrived on ${site}, but the order was already cancelled or the amount is different. Don't send the items until you have checked it.`,
    ],
  }[event];
  const warning = event !== "paid" || !i.stockIssue ? ""
    : i.tickets ? "You have now sold more of these tickets than you have. Make room for this guest, or refund them." : "More was ordered than you had in stock. Check before you promise delivery.";

  const who: Row[] = [];
  if (i.customer.name) who.push(["Name", i.customer.name]);
  if (i.customer.phone) who.push(["Phone", i.customer.phone]);
  if (i.customer.email) who.push(["Email", i.customer.email]);
  if (i.tickets) who.push(...ticketRows(i));
  else who.push(["Delivery or pickup", i.deliveryMethod === "pickup" ? "Pickup" : "Delivery"]);
  if (i.deliveryMethod !== "pickup" && i.deliveryAddress) who.push(["Address", i.deliveryAddress]);
  if (i.notes) who.push(["Notes", i.notes]);
  who.push(["Reference", i.reference]);

  return {
    subject: oneLine(`${title} - ${site}`).slice(0, 200),
    text: `${[intro, warning].filter(Boolean).join("\n\n")}\n\n${lines(itemRows(i))}\n\n${lines(who)}\n\nOpen the order: ${orderUrl}\n`,
    html:
      `<p>${esc(intro)}</p>${warning ? `<p><strong>${esc(warning)}</strong></p>` : ""}${table(itemRows(i))}${table(who)}` +
      link(orderUrl, "Open the order"),
  };
}

/**
 * To the shopper. Nothing they typed goes in here: the address isn't verified, so their name, notes or
 * delivery address would let a stranger send their own words to someone else under the shop's name.
 */
export function buildShopperOrderEmail(
  event: Exclude<OrderEmailEvent, "attention">,
  i: OrderEmailInput,
  shop: { phone: string | null; email: string | null; pickupNote: string | null; address: string | null },
): Mail {
  const site = oneLine(i.siteName);
  const t = i.tickets;
  const [title, intro] = t ? {
    paid: ["Your tickets", `You're going. Open your tickets below and show the code at the door.`],
    whatsapp: ["Your ticket request", `Send the WhatsApp message to ${site} to pay. Your tickets appear at the link below once ${site} confirms.`],
    refunded: ["Your tickets have been refunded", `${site} has refunded ${formatNaira(i.totalKobo)} for your tickets, so they no longer work at the door. ${REFUND_TIME}`],
  }[event] : {
    paid: ["Your order is confirmed", `Thank you. ${site} has your payment and your order.`],
    whatsapp: ["Your order details", `Send the WhatsApp message to ${site} to place this order. Nothing has been paid yet.`],
    refunded: ["Your order has been refunded", `${site} has refunded ${formatNaira(i.totalKobo)} for your order. ${REFUND_TIME}`],
  }[event];
  const rows: Row[] = [...ticketRows(i), ["Reference", i.reference]];
  // Whether a WhatsApp order is delivered can still be undecided, so only a paid one says.
  if (event === "paid" && !t) {
    rows.push(["Delivery or pickup", i.deliveryMethod === "pickup" ? "Pickup" : "Delivery"]);
    if (i.deliveryMethod === "pickup" && shop.address) rows.push(["Pick up from", shop.address]);
    if (i.deliveryMethod === "pickup" && shop.pickupNote?.trim()) rows.push(["Pickup details", shop.pickupNote.trim()]);
  }
  if (shop.phone) rows.push([t ? "Phone" : "Shop phone", shop.phone]);
  if (shop.email) rows.push([t ? "Email" : "Shop email", shop.email]);
  const open = event === "refunded" ? null : t?.url;
  const footer = `If you didn't ${t ? "ask for these tickets" : "make this order"}, you can ignore this email.`;
  return {
    subject: oneLine(`${title} - ${site}`).slice(0, 200),
    text: `${intro}\n\n${open ? `Open your tickets: ${open}\n\n` : ""}${lines(itemRows(i))}\n\n${lines(rows)}\n\n${footer}\n`,
    html: `<p>${esc(intro)}</p>${link(open, "Open your tickets")}${table(itemRows(i))}${table(rows)}<p style="color:#666;font-size:13px">${esc(footer)}</p>`,
  };
}
