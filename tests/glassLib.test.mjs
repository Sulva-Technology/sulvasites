import { test } from "node:test";
import assert from "node:assert/strict";

import {
  compareRows, coverPoint, describe, detailFacts, factOf, fitCheck, fitNav, groupValues, hasValue, letterLimit, orderNotes, parsePersonal,
  personalLine, pinOf, scentNotes, searchPrompt, smallPhoto, swatchOf, toCm, valuesOf, widthCm,
} from "../src/templates/shared/glass/lib.ts";

const p = (description, variants = []) => ({ description, variants: variants.map((options) => ({ options })) });

test("description lines written as Label: value become facts, the rest stays prose", () => {
  const d = describe("Warm and slightly sweet. Lasts all day.\nMood: Floral, Woody\nTop notes: Bergamot\n\nSee https://example.com for more.\nMade in 1958: a good year");
  assert.equal(d.lead, "Warm and slightly sweet.");
  assert.deepEqual(d.facts, [
    { label: "Mood", value: "Floral, Woody" },
    { label: "Top notes", value: "Bergamot" },
    { label: "Made in 1958", value: "a good year" },
  ]);
  assert.deepEqual(d.body, ["Warm and slightly sweet. Lasts all day.", "See https://example.com for more."]);
  assert.deepEqual(describe(null), { lead: "", body: [], facts: [] });
  assert.equal(describe("Opens at 10:30 daily").facts.length, 0, "a time is not a fact");
});

test("values come from facts and options, without repeats", () => {
  const phone = p("Condition: Brand new", [{ Condition: "UK used" }, { Condition: "brand new" }]);
  assert.deepEqual(valuesOf(phone, ["Condition"]), ["Brand new", "UK used"]);
  assert.ok(hasValue(phone, ["condition"], "uk used"));
  assert.deepEqual(groupValues([phone, p("Condition: UK used")], ["Condition"]), [{ value: "Brand new", count: 1 }, { value: "UK used", count: 2 }]);
});

test("scent notes need two stages, and leave the details list", () => {
  const facts = describe("Top notes: Bergamot\nHeart: Rose\nBase notes: Amber\nSize guide: 50ml\nPin: 20%, 30%").facts;
  assert.deepEqual(scentNotes(facts).map((n) => n.label), ["First", "Then", "Stays"]);
  assert.deepEqual(detailFacts(facts).map((f) => f.label), ["Size guide"]);
  assert.deepEqual(scentNotes(describe("Top: Lemon").facts), []);
});

test("measurements are read as centimetres", () => {
  assert.equal(toCm("210cm wide"), 210);
  assert.equal(toCm("2.1 m"), 210);
  assert.equal(toCm("900 mm"), 90);
  assert.equal(toCm("60 inches"), 152);
  assert.equal(toCm("7 ft"), 213);
  assert.equal(toCm("76"), 76);
  assert.equal(toCm("roomy"), null);
  assert.equal(widthCm(p("Width: 220cm\nDepth: 90cm")), 220);
  assert.deepEqual(fitCheck(260, 220), { fits: true, spare: 40 });
  assert.deepEqual(fitCheck(200, 220), { fits: false, spare: 20 });
});

test("pins follow the photo, however the box crops it", () => {
  assert.deepEqual(pinOf("53%, 45%"), { x: 53, y: 45 });
  assert.equal(pinOf("on the sofa"), null);
  assert.equal(pinOf("150%, 20%"), null);
  // A 200x100 photo covering a 100x100 box shows its middle half.
  assert.deepEqual(coverPoint({ w: 100, h: 100 }, { w: 200, h: 100 }, { x: 50, y: 50 }, { x: 50, y: 50 }), { x: 50, y: 50 });
  assert.deepEqual(coverPoint({ w: 100, h: 100 }, { w: 200, h: 100 }, { x: 50, y: 50 }, { x: 0, y: 0 }), { x: -50, y: 0 });
  assert.equal(coverPoint({ w: 0, h: 0 }, { w: 200, h: 100 }, { x: 50, y: 50 }, { x: 0, y: 0 }), null);
});

test("comparison lists every label either product has", () => {
  const rows = compareRows(p("Battery: 30 hours", [{ Storage: "128GB" }, { Storage: "256GB" }]), p("Battery: 8 hours\nWeight: 250g"));
  assert.deepEqual(rows, [
    { label: "Battery", a: "30 hours", b: "8 hours" },
    { label: "Storage", a: "128GB, 256GB", b: "" },
    { label: "Weight", a: "", b: "250g" },
  ]);
});

test("engraving and card words reach the order's notes and never overflow them", () => {
  assert.equal(letterLimit("up to 12 letters", 20, 40), 12);
  assert.equal(letterLimit("yes", 20, 40), 20);
  const line = personalLine("Signet ring", { label: "engraving", text: "Mama,\n1958" });
  assert.equal(line, "Signet ring: engraving “Mama, 1958”");
  assert.equal(orderNotes([line], " Call on arrival "), `${line}; Call on arrival`);
  assert.equal(orderNotes([], "Call"), "Call");
  assert.equal(orderNotes([line], "x".repeat(900)).length, 500);
  assert.deepEqual(parsePersonal("not json"), []);
  assert.equal(parsePersonal(JSON.stringify([{ productId: "a", variantId: null, label: "engraving", text: "M" }, { productId: 3 }])).length, 1);
});

test("colour names paint a swatch; blurred stock photos are asked for small", () => {
  assert.equal(swatchOf("Rose gold"), "#d9a08b");
  assert.equal(swatchOf("Matte Black"), "#161616");
  assert.equal(swatchOf("128GB"), null);
  assert.match(smallPhoto("https://images.unsplash.com/photo-1?auto=format&w=1600&q=75"), /w=480&/);
  assert.equal(smallPhoto("https://files.example/a.jpg?w=1600"), "https://files.example/a.jpg?w=1600");
});

test("the search box names what the shop stocks, in the owner's order, and never outgrows a phone", () => {
  const shop = (...names) => ({ categories: names.map((name, i) => ({ id: name, name, position: i })), products: names.map((categoryId) => ({ categoryId })) });
  assert.equal(searchPrompt(shop("Earrings")), "Search Earrings");
  assert.equal(searchPrompt(shop("Earrings", "Rings", "Necklaces")), "Search Earrings, Rings");
  assert.equal(searchPrompt(shop("Kitchen and dining accessories", "Rugs")), "Search Rugs");
  assert.equal(searchPrompt({ ...shop("Phones", "Rings"), products: [{ categoryId: "Rings" }] }), "Search Rings");
  assert.equal(searchPrompt({ categories: [], products: [{ categoryId: null }] }), "Search the shop");
  assert.equal(searchPrompt(null), "Search the shop");
});

test("bar links leave for More one at a time as the room shrinks", () => {
  const widths = [60, 80, 80, 80, 80];
  const at = (room, split) => fitNav(widths, 50, 20, room, split).count;
  assert.equal(at(460), 5); // 380 of links + 4 gaps: everything fits, so no More
  const steps = Array.from({ length: 461 }, (_, i) => at(460 - i));
  for (let i = 1; i < steps.length; i++) assert.ok(steps[i] <= steps[i - 1] && steps[i - 1] - steps[i] <= 1, `room ${460 - i}`);
  assert.equal(steps.at(-1), 0);
  assert.equal(at(260, true), 5); // three left of the brand (260), two right
  assert.equal(at(259, true), 4);
  // A side that is full hands a link across the brand instead of dropping two at once.
  assert.deepEqual(fitNav([60, 80, 90, 40, 40, 60], 30, 20, 260, true), { count: 5, left: 2 });
});
