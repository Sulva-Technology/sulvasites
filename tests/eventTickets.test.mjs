import { test } from "node:test";
import assert from "node:assert/strict";

import { TEMPLATE_META, templateSellsTickets, templateSupportsShop } from "../src/templates/meta.ts";
import { guestListCsv, readTicketCode, showCode, ticketCheckoutSettings, ticketLink } from "../src/lib/shop/tickets.ts";
import { buildWhatsAppOrderMessage } from "../src/lib/shop/whatsappOrder.ts";
import { eventInfo, eventPassed, parseEventDate } from "../src/templates/template11/tickets/eventInfo.ts";

test("t11 Soirée sells tickets through the shop engine; no other template does", () => {
  assert.equal(templateSupportsShop("t11"), true);
  assert.equal(templateSellsTickets("t11"), true);
  assert.deepEqual(TEMPLATE_META.filter((t) => t.tickets).map((t) => t.key), ["t11"]);
  // Still an events template for the AI, not an online store.
  assert.notEqual(TEMPLATE_META.find((t) => t.key === "t11")?.shop, true);
});

test("ticket sites always collect at the door: pickup on, no delivery fee or zones", () => {
  const shopSettings = { delivery_fee_kobo: 250000, delivery_zones: [{ name: "Lekki", feeKobo: 1000 }], pickup_enabled: false, platform_fee_bps: 0 };
  assert.deepEqual(ticketCheckoutSettings("t11", shopSettings), {
    delivery_fee_kobo: 0,
    delivery_zones: [],
    pickup_enabled: true,
    platform_fee_bps: 0,
  });
  assert.equal(ticketCheckoutSettings("t7", shopSettings), shopSettings);
  assert.equal(ticketCheckoutSettings(null, shopSettings), shopSettings);
});

test("event details come out of 'Label: value' lines; the rest stays as the description", () => {
  const info = eventInfo(
    "Date: Saturday 13 March 2027\nTime: 7pm till late\nVenue: Sky Lounge, Eko Hotel, Lagos\nDress code: All white\n\nA live band and a DJ until late.",
  );
  assert.deepEqual(info.facts.map((f) => f.label), ["Date", "Time", "Venue", "Dress code"]);
  assert.equal(info.venue, "Sky Lounge, Eko Hotel, Lagos");
  assert.equal(info.body, "A live band and a DJ until late.");
  assert.equal(info.shortDate, "Sat 13 Mar");
  assert.equal(info.date?.getFullYear(), 2027);
});

test("ordinary descriptions are untouched", () => {
  const info = eventInfo("Three founders on growing a business.\nNote: limited seats");
  assert.deepEqual(info.facts, []);
  assert.equal(info.body, "Three founders on growing a business.\nNote: limited seats");
  assert.equal(info.date, null);
  assert.equal(eventPassed(info), false);
});

test("event dates in common formats; impossible dates are rejected", () => {
  const ymd = (d) => (d ? [d.getFullYear(), d.getMonth() + 1, d.getDate()] : null);
  assert.deepEqual(ymd(parseEventDate("14th Feb, 2027")), [2027, 2, 14]);
  assert.deepEqual(ymd(parseEventDate("February 14, 2027")), [2027, 2, 14]);
  assert.deepEqual(ymd(parseEventDate("2027-02-14")), [2027, 2, 14]);
  assert.deepEqual(ymd(parseEventDate("Sat 1st of May 2027, 6pm")), [2027, 5, 1]);
  assert.equal(parseEventDate("31 February 2027"), null);
  assert.equal(parseEventDate("Every Friday"), null);
});

test("sales close the day after the event", () => {
  const info = { date: new Date(2027, 2, 13) };
  assert.equal(eventPassed(info, new Date(2027, 2, 13, 23, 59)), false);
  assert.equal(eventPassed(info, new Date(2027, 2, 14, 0, 0)), true);
});

test("WhatsApp ticket bookings say the reference is shown at the door", () => {
  const message = buildWhatsAppOrderMessage({
    businessName: "Soirée",
    reference: "ORD-1",
    items: [{ name: "Rooftop Party", variantLabel: "VIP", quantity: 2, unitKobo: 4500000, lineTotalKobo: 9000000, url: null }],
    subtotalKobo: 9000000,
    deliveryMethod: "pickup",
    deliveryKobo: 0,
    tickets: true,
  });
  assert.match(message, /Entry: show the reference at the door/);
  assert.doesNotMatch(message, /Pickup/);
});

test("the door reads a scanned link or a typed code, and nothing else", () => {
  const link = ticketLink("https://x.test", "site", "A1B2C3D4E5F6");
  for (const raw of [link, "a1b2 c3d4 e5f6", "A1B2-C3D4-E5F6", "?code=a1b2c3d4e5f6"]) assert.equal(readTicketCode(raw), "A1B2C3D4E5F6");
  for (const raw of ["", "SV-ABCDEF-123456", "https://evil.test/", "A1B2C3D4E5F", "A1B2C3D4E5F6A"]) assert.equal(readTicketCode(raw), null);
  assert.equal(showCode("A1B2C3D4E5F6"), "A1B2 C3D4 E5F6");
});

test("a name that looks like a formula cannot run when the guest list opens in a spreadsheet", () => {
  const csv = guestListCsv([{ code: "A1B2C3D4E5F6", event: "Brunch", tier: null, seat: 1, quantity: 1, checkedInAt: null, name: '=HYPERLINK("x")', phone: "+2348", email: "", reference: "SV-1" }]);
  assert.match(csv, /"'=HYPERLINK\(""x""\)","'\+2348"/);
});
