import { test } from "node:test";
import assert from "node:assert/strict";

import {
  eventJsonLd, eventOver, eventSlug, eventTimes, formatEventWhen, lagosParts, mapLink, maxOf, parseEventOrder, parseEventsPath, priceRange, soldOut, splitEvents, ticketWhatsAppText,
} from "../src/lib/events/core.ts";
import { defaultSection } from "../src/lib/pageSchema.ts";
import { publicPage, withoutIdleBlocks } from "../src/lib/publicContent.ts";
import { buildShopOrderEmail, buildShopperOrderEmail } from "../src/lib/shop/orderEmail.ts";
import { doorKey, ticketLink } from "../src/lib/shop/tickets.ts";

const ID = "11111111-1111-4111-8111-111111111111";
const ID2 = "22222222-2222-4222-8222-222222222222";
const type = (p = {}) => ({ id: ID, name: "Regular", note: "", price_kobo: 500_000, left: null, ...p });
const event = (p = {}) => ({
  id: ID, slug: "harvest", name: "Harvest", description: "", starts_at: "2027-10-02T08:00:00.000Z", ends_at: null, venue: "Main hall", address: "12 Allen Avenue, Ikeja", photo: null, tickets: [type()], ...p,
});

test("event times read in Nigerian time", () => {
  assert.equal(formatEventWhen("2027-10-02T08:00:00Z", null), "Sat, 2 Oct 2027, 9 am");
  assert.equal(formatEventWhen("2027-10-02T08:30:00Z", "2027-10-02T15:00:00Z"), "Sat, 2 Oct 2027, 9:30 am to 4 pm");
  // A party past midnight is one night; a conference is several days.
  assert.equal(formatEventWhen("2027-10-02T21:00:00Z", "2027-10-03T04:00:00Z"), "Sat, 2 Oct 2027, 10 pm to 5 am");
  assert.equal(formatEventWhen("2027-10-02T08:00:00Z", "2027-10-04T15:00:00Z"), "Sat, 2 Oct 2027, 9 am to Mon, 4 Oct 2027, 4 pm");
  assert.equal(formatEventWhen("2027-10-02T23:00:00Z", null), "Sun, 3 Oct 2027, 12 am");
});

test("the form's date and time become moments and back", () => {
  const f = { date: "2027-10-02", time: "09:00", endDate: "", endTime: "" };
  assert.deepEqual(eventTimes(f), { starts_at: "2027-10-02T08:00:00.000Z", ends_at: null });
  assert.deepEqual(lagosParts("2027-10-02T23:30:00.000Z"), { date: "2027-10-03", time: "00:30" });
  assert.equal(eventTimes({ ...f, time: "22:00", endTime: "05:00" }).ends_at, "2027-10-03T04:00:00.000Z");
  assert.equal(eventTimes({ ...f, endDate: "2027-10-04", endTime: "16:00" }).ends_at, "2027-10-04T15:00:00.000Z");
  assert.ok(eventTimes({ ...f, endDate: "2027-10-01", endTime: "16:00" }).error);
  assert.ok(eventTimes({ ...f, endDate: "2027-10-03" }).error);
  assert.ok(eventTimes({ ...f, date: "" }).error);
});

test("events split into what is coming and what has been", () => {
  const now = Date.parse("2027-10-02T12:00:00Z");
  const on = event();
  const later = event({ id: "b", starts_at: "2027-11-01T08:00:00Z" });
  const old = event({ id: "c", starts_at: "2027-09-01T08:00:00Z" });
  const older = event({ id: "d", starts_at: "2027-08-01T08:00:00Z" });
  const s = splitEvents([later, older, on, old], now);
  assert.deepEqual(s.upcoming.map((e) => e.id), [ID, "b"]);
  assert.deepEqual(s.past.map((e) => e.id), ["c", "d"]);
  assert.equal(eventOver(on, Date.parse("2027-10-02T14:00:00Z")), true, "six hours after it began");
  assert.equal(eventOver({ ...on, ends_at: "2027-10-02T09:00:00Z" }, now), true);
});

test("prices, places and what is left", () => {
  assert.equal(priceRange([]), "");
  assert.equal(priceRange([type({ price_kobo: 0 })]), "Free");
  assert.equal(priceRange([type(), type()]), "₦5,000");
  assert.equal(priceRange([type(), type({ price_kobo: 1_500_000 })]), "From ₦5,000");
  assert.equal(priceRange([type(), type({ price_kobo: 0 })]), "Free and paid tickets");
  assert.equal(soldOut([type({ left: 0 }), type({ left: 0 })]), true);
  assert.equal(soldOut([type({ left: 0 }), type()]), false);
  assert.equal(soldOut([]), false);
  assert.equal(maxOf(type({ left: 3 })), 3);
  assert.equal(maxOf(type()), 20);
  assert.equal(mapLink(event({ venue: "", address: " " })), null);
  assert.match(mapLink(event()), /query=Main%20hall%2C%2012%20Allen/);
});

test("addresses", () => {
  assert.equal(eventSlug("Àṣà Live! 2027"), "asa-live-2027");
  assert.equal(eventSlug("🎉"), "event");
  assert.deepEqual(parseEventsPath(undefined), { kind: "list" });
  assert.deepEqual(parseEventsPath(["harvest-2"]), { kind: "event", slug: "harvest-2" });
  assert.deepEqual(parseEventsPath(["order", "SV-ABCDEF-123456"]), { kind: "order", reference: "SV-ABCDEF-123456" });
  for (const bad of [["order"], ["order", "x"], ["Harvest"], ["a", "b"], ["harvest", "b", "c"]]) assert.equal(parseEventsPath(bad), null);
});

test("ticket orders are checked before anything is reserved", () => {
  const body = { eventId: ID, lines: [{ typeId: ID, quantity: 2 }, { typeId: ID2, quantity: 0 }], expectedKobo: 1_000_000, name: " Ada  Obi ", phone: "0803 000 0000", email: "", returnUrl: "https://x.sulvasites.com/events/harvest" };
  const ok = parseEventOrder(body);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.value.lines, [{ typeId: ID, quantity: 2 }]);
  assert.equal(ok.value.name, "Ada Obi");
  assert.equal(ok.value.email, null);
  const bad = (p) => parseEventOrder({ ...body, ...p }).ok;
  assert.equal(bad({ lines: [] }), false);
  assert.equal(bad({ lines: [{ typeId: ID, quantity: 21 }] }), false);
  assert.equal(bad({ lines: [{ typeId: ID, quantity: 11 }, { typeId: ID, quantity: 11 }] }), false);
  assert.equal(bad({ lines: [{ typeId: ID, quantity: -1 }] }), false);
  assert.equal(bad({ lines: [{ typeId: ID, quantity: 1.5 }] }), false);
  assert.equal(bad({ expectedKobo: -1 }), false);
  assert.equal(bad({ expectedKobo: "0" }), false);
  assert.equal(bad({ phone: "call me" }), false);
  assert.equal(bad({ email: "nope" }), false);
  assert.equal(bad({ name: "" }), false);
  assert.equal(bad({ eventId: "1" }), false);
  assert.equal(parseEventOrder({ ...body, website: "spam" }).value.honeypot, true);
});

test("the WhatsApp message carries the order and where the tickets will be", () => {
  const text = ticketWhatsAppText({ business: "Grace Church", event: "Harvest", when: "Sat", lines: [{ name: "VIP", quantity: 2 }], totalKobo: 1_000_000, buyer: "Ada", reference: "SV-ABCDEF-123456", link: "https://x.sulvasites.com/events/order/SV-ABCDEF-123456" });
  for (const part of ["Grace Church", "2 × VIP", "₦10,000", "SV-ABCDEF-123456", "/events/order/"]) assert.ok(text.includes(part), part);
});

test("search engines get the event's date, place and price", () => {
  const now = Date.parse("2027-09-01T00:00:00Z");
  const d = eventJsonLd(event({ tickets: [type({ left: 0 })] }), { url: "https://x/events/harvest", organizer: "Grace", now });
  assert.equal(d["@type"], "Event");
  assert.equal(d.location.name, "Main hall");
  assert.equal(d.offers[0].price, "5000.00");
  assert.match(d.offers[0].availability, /SoldOut/);
  assert.equal(eventJsonLd(event(), { url: undefined, organizer: "Grace", now: Date.parse("2028-01-01") }).offers, undefined);
});

test("blocks show to visitors only with something behind them", () => {
  const page = { seo: { title: "", description: "" }, sections: [defaultSection("events"), defaultSection("booking"), { type: "richtext", title: "Hi", body: "<p>Hello</p>" }] };
  const kinds = (live) => publicPage(withoutIdleBlocks(page, live)).sections.map((s) => s.type);
  assert.deepEqual(kinds({ events: true, booking: true }), ["events", "booking", "richtext"]);
  assert.deepEqual(kinds({ events: false, booking: true }), ["booking", "richtext"]);
  assert.deepEqual(kinds({ events: false, booking: false }), ["richtext"]);
});

test("ticket links open the right door, and the door tells two dates apart", () => {
  assert.equal(ticketLink("https://sulvasites.com", "s", "ABC", "events"), "https://sulvasites.com/dashboard/s/events/door?code=ABC");
  assert.equal(ticketLink("https://sulvasites.com", "s", "ABC"), "https://sulvasites.com/dashboard/s/shop/door?code=ABC");
  assert.equal(doorKey({ eventId: ID, event: "Harvest" }), ID);
  assert.equal(doorKey({ eventId: null, event: "Harvest" }), "Harvest");
});

test("ticket emails talk about tickets, and link to them until they are refunded", () => {
  const order = {
    siteName: "Grace", reference: "SV-ABCDEF-123456", customer: { name: "Ada", email: "a@b.co", phone: "0803" }, subtotalKobo: 0, deliveryMethod: "pickup", deliveryAddress: null, notes: null,
    items: [{ name: "Harvest", variantLabel: "VIP", quantity: 2, lineTotalKobo: 0 }], deliveryKobo: 0, totalKobo: 0, stockIssue: false,
    tickets: { when: "Sat, 2 Oct 2027, 9 am", place: "Main hall", url: "https://x.sulvasites.com/events/order/SV-ABCDEF-123456" },
  };
  const shop = { phone: null, email: null, address: null, pickupNote: null };
  const paid = buildShopperOrderEmail("paid", order, shop);
  assert.match(paid.text, /events\/order\/SV-ABCDEF-123456/);
  assert.match(paid.html, /Open your tickets/);
  assert.match(paid.text, /Main hall/);
  assert.doesNotMatch(paid.text, /pickup|delivery/i);
  assert.doesNotMatch(buildShopperOrderEmail("refunded", order, shop).text, /events\/order/);
  const owner = buildShopOrderEmail("paid", order, "https://sulvasites.com/dashboard/s/events/orders/1");
  assert.match(owner.subject, /free tickets/i);
  assert.doesNotMatch(owner.text, /Delivery or pickup/);
  // A shop order reads as it always did.
  assert.match(buildShopOrderEmail("paid", { ...order, tickets: null, totalKobo: 100 }, "https://x").text, /Delivery or pickup/);
});
