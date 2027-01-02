import { test } from "node:test";
import assert from "node:assert/strict";

import { parsePriceList, readPrice } from "../src/lib/signup/priceList.ts";
import { parseDetails, withPriceList } from "../src/lib/signup/ownerDetails.ts";
import { parseSignupBody, briefFromAnswers } from "../src/lib/signup/fallbackSite.ts";
import { offerIsProducts, startingItems } from "../src/lib/signup/startingItems.ts";
import { kindsForTemplate } from "../src/lib/businessData/kinds.ts";
import { itemToForm, parseItemForm } from "../src/lib/businessData/validate.ts";
import { kindDefForTemplate } from "../src/lib/businessData/kinds.ts";
import { mergeBusinessData } from "../src/lib/businessData/merge.ts";
import { TEMPLATE_META } from "../src/templates/meta.ts";
import { SIGNUP_BUSINESSES } from "./fixtures/signupBusinesses.mjs";

const read = (text) => parsePriceList(text).items.map((i) => {
  const p = readPrice(i.price);
  return p ? `${i.name} | ${p.from ? "from " : ""}${p.kobo / 100}${p.note ? ` | ${p.note}` : ""}` : `${i.name} | -`;
});

test("prices are read the way owners type them", () => {
  const cases = {
    "Braids ₦15,000, Wig install ₦10,000, Pedicure ₦5,000": ["Braids | 15000", "Wig install | 10000", "Pedicure | 5000"],
    "Knotless braids - 25k\nPepper 500": ["Knotless braids | 25000", "Pepper | 500"],
    "1. Rice N1,200 per plate\n2) Gown #18000": ["Rice | 1200 | per plate", "Gown | 18000"],
    "Jollof rice 2500/plate": ["Jollof rice | 2500 | per plate"],
    "Bag 15000.": ["Bag | 15000"],
    "Logo design: 50,000 naira": ["Logo design | 50000"],
    "Wig (₦15,000)": ["Wig | 15000"],
    "We do braids for 15k": ["Braids | 15000"],
    "Toyota Camry 2015 - 4.5m": ["Toyota Camry 2015 | 4500000"],
    "Cake, vanilla, 6 inches 15k": ["Cake, vanilla, 6 inches | 15000"],
    "20W charger 12k\nCable 5m 3k": ["20W charger | 12000", "Cable 5m | 3000"],
    "iPhone 13 Pro 128GB ₦450,000": ["iPhone 13 Pro 128GB | 450000"],
    "braids, wigs": ["Braids | -", "Wigs | -"],
  };
  for (const [text, want] of Object.entries(cases)) assert.deepEqual(read(text), want, text);
});

test("a number that is not a naira price is never taken for one", () => {
  for (const text of ["iPhone 15", "Toyota Camry 2015", "Consulting $500", "Shoes ₦0", "50% off sale", "Call 08030000002", "A4 paper 100 sheets", "Open 24/7"]) {
    assert.ok(read(text).every((r) => r.endsWith("| -")), `${text}: ${read(text)}`);
  }
  for (const text of ["", "Call us", "15", "30%", "$200", "0", "08030000002"]) assert.equal(readPrice(text), null, text);
});

test("starting prices, ranges and price-per-size are marked as not exact", () => {
  assert.deepEqual(readPrice("from ₦18,000"), { kobo: 1_800_000, from: true, note: "" });
  assert.deepEqual(read("Wig install 15k - 20k"), ["Wig install | from 15000 | 15k - 20k"]);
  assert.deepEqual(read("Braids 10-20k"), ["Braids | from 10000 | 10k-20k"]);
  assert.deepEqual(read("Aso ebi 30,000 and above"), ["Aso ebi | from 30000"]);
  assert.equal(readPrice("₦10k (small), ₦15k (large)").from, true);
});

test("a delivery fee and sentences stay as notes", () => {
  const r = parsePriceList("Spag 1,500\nDelivery to hostels 300\nWe need 3 days notice for big orders");
  assert.deepEqual(r.items.map((i) => i.name), ["Spag"]);
  assert.match(r.notes, /Delivery to hostels 300/);
  assert.match(r.notes, /3 days notice/);
  assert.deepEqual(read("Home visit, ask us\nMessage therapy 9k"), ["Home visit | -", "Message therapy | 9000"]);
});

test("the price box joins what was pasted, and wins on price", () => {
  const pasted = parseDetails('{"tagline":"Hi","services":[{"name":"Braids","description":"Neat.","price":"₦9,000"},{"name":"Wigs","price":"₦30,000"}]}');
  const d = withPriceList(pasted, "braids 15k\nPedicure 5k").details;
  assert.deepEqual(d.services.map((s) => [s.name, s.price, s.description]), [["Braids", "₦15,000", "Neat."], ["Pedicure", "₦5,000", ""], ["Wigs", "₦30,000", ""]]);
  assert.equal(d.tagline, "Hi");
  assert.equal(withPriceList({ kind: "text", text: "Open on Sundays" }, "Braids 15k").details.notes, "Open on Sundays");
  assert.deepEqual(withPriceList({ kind: "empty" }, "  "), { kind: "empty" });
});

test("the signup form sends the price box through to the writer", () => {
  const body = { answers: { businessName: "Ada Hair", whatTheyDo: "Salon", city: "Lagos", whatsapp: "08031234567" }, templateKey: "t5", tier: "business", interval: "monthly", priceList: "Braids 15k" };
  const { value } = parseSignupBody(body, () => true);
  assert.match(briefFromAnswers(value.answers, "a@b.co", value.details).facts, /Braids \(₦15,000\)/);
  assert.equal(parseSignupBody({ ...body, priceList: 7 }, () => true).value.details.kind, "empty");
});

const details = (services, projects = []) => parseDetails(JSON.stringify({ services, projects }));
const run = (templateKey, d, extra = {}) => startingItems({ templateKey, sellOnline: false, details: d, pages: [], ...extra });

test("a salon gets its price list, with the page's own copy kept", () => {
  const page = { seo: { title: "", description: "" }, sections: [{ type: "services", items: [{ title: "Wig install", desc: "Clean, secure installs." }, { title: "Pedicure", desc: "Only ₦1,000!" }] }] };
  const r = run("t5", details([{ name: "Braids", description: "Neat.", price: "from ₦15,000", duration: "4 hours" }, { name: "Wig install", price: "10k" }, { name: "Pedicure", price: "Ask us" }]), { pages: [page] });
  assert.deepEqual(r.products, []);
  assert.deepEqual(r.items.map((i) => [i.kind, i.name, i.price_kobo, i.data]), [
    ["service", "Braids", 1_500_000, { duration: "4 hours", description: "Starting price. Neat." }],
    ["service", "Wig install", 1_000_000, { description: "Clean, secure installs." }],
    ["service", "Pedicure", null, { description: "Price: Ask us." }],
  ]);
  const shown = mergeBusinessData(page, r.items.map((i, n) => ({ ...i, id: String(n), site_id: "s" })), { templateKey: "t5" });
  assert.equal(shown.sections[0].items[0].desc, "₦15,000 · 4 hours · Starting price. Neat.");
});

test("a shop gets products; prices that are not exact stay hidden, missing ones are left out and said", () => {
  const r = run("t14", details([{ name: "Charger", price: "12000" }, { name: "Charger", price: "1" }, { name: "Phone cases", price: "from 3000" }, { name: "Airpods" }, { name: "Cart", price: "5k" }]));
  assert.deepEqual(r.products.map((p) => [p.name, p.slug, p.price_kobo, p.active, p.position]), [
    ["Charger", "charger", 1_200_000, true, 0], ["Phone cases", "phone-cases", 300_000, false, 1], ["Cart", "cart-item", 500_000, true, 2],
  ]);
  assert.deepEqual(r.items, []);
  assert.equal(r.notes.length, 2);
  assert.match(r.notes[0], /1 product had a "from" price/);
  assert.match(r.notes[1], /1 product had no clear price/);
});

test("a restaurant keeps one list: dishes for sale when it sells online, a menu otherwise", () => {
  const d = details([{ name: "Jollof", price: "2,500", category: "Mains", description: "Smoky." }]);
  assert.equal(run("t7", d, { sellOnline: true }).products.length, 1);
  assert.equal(run("t7", d, { sellOnline: true }).items.length, 0);
  assert.deepEqual(run("t7", d).items[0].data, { category: "Mains", description: "Smoky." });
  assert.equal(offerIsProducts("t5", true), false);
});

test("priced cars become listings; unpriced ones stay with the page", () => {
  const r = run("t15", details([], [{ name: "Toyota Camry 2015", description: "Clean title.", location: "Abuja", price: "₦4.5m" }]));
  assert.deepEqual(r.items, [{ kind: "project", position: 0, name: "Toyota Camry 2015", price_kobo: 450_000_000, active: true, data: { location: "Abuja", description: "Clean title." } }]);
  assert.deepEqual(run("t15", details([], [{ name: "Toyota Camry" }])).items, []);
});

test("every design's rows pass the dashboard's own validation", () => {
  const long = "word ".repeat(80);
  for (const { key } of TEMPLATE_META) {
    for (const b of SIGNUP_BUSINESSES) {
      const d = withPriceList(parseDetails(b.paste), `${b.ownerWords}\nExtra thing 15k`);
      d.details.services.push({ name: "Long", description: long, price: "₦5,000 per kg", duration: long.slice(0, 60), category: "Mains" });
      const r = run(key, d);
      for (const p of r.products) {
        assert.ok(p.price_kobo > 0 && Number.isSafeInteger(p.price_kobo));
        assert.match(p.slug, /^[a-z0-9]+(-[a-z0-9]+)*$/);
      }
      assert.equal(new Set(r.products.map((p) => p.slug)).size, r.products.length);
      for (const i of r.items) {
        assert.ok(kindsForTemplate(key).includes(i.kind));
        const def = kindDefForTemplate(i.kind, key);
        assert.deepEqual(parseItemForm(i.kind, key, itemToForm(def, i)), { ok: true, value: { name: i.name, price_kobo: i.price_kobo, data: i.data, active: true } }, key);
      }
    }
  }
});

test("a gym's classes and plans are saved with their prices, beside the timetable", () => {
  const out = run("t9", withPriceList({ kind: "empty" }, "Monthly membership 20k\nYoga class 5,000"));
  assert.deepEqual(out.items.map((i) => [i.kind, i.name, i.price_kobo]), [["service", "Monthly membership", 2_000_000], ["service", "Yoga class", 500_000]]);

  const row = (id, kind, data, price_kobo = null) => ({ id, site_id: "s", kind, name: id, position: 0, active: true, data, price_kobo });
  const classes = Array.from({ length: 8 }, (_, i) => row(`Spin ${i}`, "timetable_slot", { day: "mon", start: `0${i}:00` }));
  const page = { seo: {}, sections: [{ type: "services", items: [] }] };
  const all = [...classes, row("Membership", "service", {}, 2_000_000)];
  const full = mergeBusinessData(page, all, { templateKey: "t9" }).sections[0].items;
  assert.equal(full.length, 9);
  const home = mergeBusinessData(page, all, { templateKey: "t9", pageKey: "home", homeTeaser: true }).sections[0].items;
  assert.equal(home.length, 7, "the first classes, and still every price");
  assert.match(home.at(-1).desc, /₦20,000/);
});

test("a hotel's rooms go to Bookings; one without an exact price waits for the owner", () => {
  const out = run("t18", withPriceList({ kind: "empty" }, "Standard room 25,000\nFamily suite for 4 guests 60k\nDeluxe room from 40k\nPenthouse"));
  assert.deepEqual(out.rooms.map((r) => [r.name, r.price_kobo, r.max_guests, r.active]), [
    ["Standard room", 2_500_000, 2, true], ["Family suite for 4 guests", 6_000_000, 4, true], ["Deluxe room", 4_000_000, 2, false], ["Penthouse", 0, 2, false],
  ]);
  assert.deepEqual([out.products, out.items], [[], []]);
  assert.match(out.notes.join(" "), /2 rooms need an exact price/);
});
