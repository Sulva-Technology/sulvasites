// How the newer "Ask AI" changes (lists, delivery, colours, logo, publishing, blog edits) read on their
// approval cards, in the dashboard panel and on WhatsApp. Written from the change itself, never by the
// model. Pure; relative imports only (Node test runner).
import { formatKobo } from "../businessData/price.ts";
import { settingsChanges } from "./shopSettings.ts";
import { postChanges, type AssistantAction } from "./siteAssistant.ts";

export type CardChange = { path: string; before: string; after: string };

/** Old and new values, for changes that are a set of them. */
export function cardChanges(a: AssistantAction): CardChange[] {
  switch (a.type) {
    case "update_item": return a.changes;
    case "update_shop_settings": return settingsChanges(a);
    case "update_blog_post": return postChanges(a.before, a.after);
    default: return [];
  }
}

/** The items on a card: what is being added or taken off, one per line with its price. */
export function cardItems(a: AssistantAction): Array<{ name: string; price: string; detail: string }> {
  const line = (name: string, kobo: number | null, data: Record<string, unknown>) => ({
    name,
    price: kobo === null ? "" : formatKobo(kobo),
    detail: ["day", "start", "category", "specialty", "duration", "location"].map((k) => data[k]).filter((v): v is string => typeof v === "string" && !!v).join(" · "),
  });
  if (a.type === "add_items") return a.items.map((i) => line(i.name, i.price_kobo, i.data));
  if (a.type === "remove_items") return a.items.map((i) => line(i.name, i.priceKobo, i.data));
  if (a.type === "remove_products") return a.products.map((p) => line(p.name, p.priceKobo, {}));
  if (a.type === "reorder_products") return a.products.map((p, i) => line(`${i + 1}. ${p.name}`, null, {}));
  if (a.type === "mark_orders_done") return a.orders.map((o) => ({ name: o.name || o.reference, price: formatKobo(o.totalKobo), detail: o.name ? o.reference : "" }));
  if (a.type === "set_menu_order") return a.after.map((m, i) => line(`${i + 1}. ${m.label}`, null, {}));
  return [];
}

/** Short title above the card. "" when the caller has its own. */
export function cardHeading(a: AssistantAction): string {
  switch (a.type) {
    case "adjust_prices": return a.lists?.length ? (a.lines.some((l) => l.table !== "business_items") ? "Prices" : `${a.lists.join(" and ")} prices`) : "Shop prices";
    case "add_items": case "update_item": case "remove_items": return a.listLabel;
    case "add_product_photos": return `Product · ${a.productName}`;
    case "update_shop_settings": return "Delivery and collection";
    case "remove_products": case "reorder_products": return "Shop products";
    case "mark_orders_done": return "Orders";
    case "set_menu_order": return "Website menu";
    case "set_colors": return "Colours";
    case "set_logo": return "Logo";
    case "update_blog_post": case "set_post_status": return "Blog post";
    default: return "";
  }
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** What the owner should know before tapping Apply. */
export function cardNotes(a: AssistantAction): string[] {
  const out: string[] = [];
  if (a.fromFile) out.push("I read the prices from your file. Check each one before you apply it.");
  if (a.type === "add_items" && a.dropped) out.push(`${plural(a.dropped, "item")} your page shows here now will stop showing, because this list takes its place.`);
  if (a.type === "remove_items" && a.emptied) out.push("Nothing will be left to show in this list, so the page goes back to the text written on it.");
  if (a.type === "update_item" && a.after.active === false) out.push("It stays in your list, hidden, so you can bring it back any time.");
  if (a.type === "remove_products") out.push("Past orders keep their details. To take something off for a while, ask me to hide it instead.");
  if (a.type === "mark_orders_done") out.push("This can't be undone, so check they have really been delivered or collected.");
  if (a.type === "set_page_status") out.push(a.publish ? "Visitors will see this page as it is saved now." : "Visitors will no longer see this page. Nothing on it is deleted.");
  if (a.type === "set_post_status") out.push(a.publish ? "Everyone can read it on your blog." : "It is kept as a draft, so you can publish it again.");
  if (a.type === "update_shop_settings" && a.after.zones?.length === 0) out.push("Your delivery areas are replaced by one fee everywhere.");
  if (a.type === "update_shop_settings" && a.after.enabled === false) out.push("Customers cannot order from your shop until you open it again.");
  return out;
}

const LIVE_NOW = new Set<AssistantAction["type"]>(["add_items", "update_item", "remove_items", "add_product_photos", "update_shop_settings", "remove_products", "reorder_products", "set_menu_order", "set_colors", "set_logo", "set_page_status", "set_post_status"]);

/** True for the changes here that visitors see as soon as they are applied. */
export function showsAtOnce(a: AssistantAction): boolean {
  return a.type === "update_blog_post" ? a.postLive : LIVE_NOW.has(a.type);
}

/** The message after a change that takes something away from visitors; null for the usual one. */
export function takenDown(a: AssistantAction): boolean {
  return (a.type === "set_page_status" || a.type === "set_post_status") && !a.publish;
}
