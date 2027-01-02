import test from "node:test";
import assert from "node:assert/strict";

import { buildShopOrderEmail, buildShopperOrderEmail } from "../src/lib/shop/orderEmail.ts";

const order = {
  siteName: "Ada <Shoes>", reference: "SV-ABC123-XYZ789", deliveryMethod: "delivery",
  deliveryAddress: "4 Allen Avenue\nIkeja", notes: "Call <b>first</b>",
  customer: { name: "Kemi", email: "kemi@example.com", phone: "08030000000" },
  items: [{ name: "Loafers", variantLabel: "42 / Black", quantity: 2, lineTotalKobo: 5_000_000 }],
  subtotalKobo: 5_000_000, deliveryKobo: 200_000, totalKobo: 5_200_000, stockIssue: false,
};
const url = "https://sulvasites.com/dashboard/s/shop/orders/o";
const shop = { phone: "0800", email: "ada@example.com", pickupNote: "Ask for Bola", address: "12 Market Road" };

test("a paid order tells the shop what to send, to whom, and links to it", () => {
  const m = buildShopOrderEmail("paid", order, url);
  assert.match(m.subject, /New paid order: ₦52,000/);
  for (const s of ["2 × Loafers (42 / Black): ₦50,000", "Delivery: ₦2,000", "Phone: 08030000000", "4 Allen Avenue", "Call <b>first</b>", url]) {
    assert.ok(m.text.includes(s), s);
  }
  assert.doesNotMatch(m.text, /in stock/);
  assert.ok(m.html.includes("Ada &lt;Shoes&gt;") && m.html.includes("Call &lt;b&gt;first&lt;/b&gt;"), "escaped");
  assert.match(buildShopOrderEmail("paid", { ...order, stockIssue: true }, url).text, /More was ordered than you had in stock/);
});

test("a WhatsApp order is never called paid, and a doubtful payment says to check first", () => {
  const wa = buildShopOrderEmail("whatsapp", { ...order, customer: { name: "", email: "", phone: "" } }, url);
  assert.match(wa.text, /not paid yet/);
  assert.doesNotMatch(wa.text, /Name:|Phone:|Email:/);
  assert.match(buildShopOrderEmail("attention", order, url).text, /Don't send the items until/);
});

test("the shopper's email repeats nothing they typed", () => {
  for (const event of ["paid", "whatsapp"]) {
    const m = buildShopperOrderEmail(event, order, shop);
    for (const s of ["Kemi", "Allen Avenue", "Call", "08030000000"]) assert.ok(!(m.text + m.html + m.subject).includes(s), `${event}: ${s}`);
    assert.match(m.text, /Total: ₦52,000/);
  }
  assert.match(buildShopperOrderEmail("whatsapp", order, shop).text, /Nothing has been paid yet/);
});

test("pickup details only go out for pickup orders", () => {
  assert.match(buildShopperOrderEmail("paid", { ...order, deliveryMethod: "pickup" }, shop).text, /Pick up from: 12 Market Road\nPickup details: Ask for Bola/);
  assert.doesNotMatch(buildShopperOrderEmail("paid", order, shop).text, /Market Road|Bola/);
});
