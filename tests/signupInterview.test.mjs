// The plain questions at signup: everyday answers must reach the builder without any format to follow.
import { test } from "node:test";
import assert from "node:assert/strict";

import { answeredCount, composeDetails, interviewQuestions, parseOffer } from "../src/lib/signup/interview.ts";
import { detailsFactsText, parseDetails } from "../src/lib/signup/ownerDetails.ts";
import { TEMPLATE_KEYS } from "../src/lib/ai/templateChoice.ts";

const ask = (templateKey, whatTheyDo = "business") => interviewQuestions({ businessName: "Ada", whatTheyDo, city: "Lagos", templateKey });

test("every design gets six plain questions with no technical words", () => {
  for (const k of TEMPLATE_KEYS) {
    const qs = ask(k);
    assert.equal(qs.length, 6, k);
    assert.equal(new Set(qs.map((q) => q.id)).size, 6, k);
    for (const q of qs) assert.doesNotMatch(`${q.ask} ${q.hint} ${q.example}`, /[{}<>]|json|prompt|\bAI\b|\bSEO\b|section/i, `${k}: ${q.ask}`);
  }
  assert.match(ask("t7", "restaurant")[0].ask, /menu/);
  assert.match(ask("t5", "hair salon braids")[1].ask, /home service/);
});

test("prices are read the way people write them", () => {
  const priceOf = (line) => parseOffer(line).items[0];
  for (const [line, name, price] of [
    ["Knotless braids - 15k", "Knotless braids", "₦15,000"],
    ["Knotless braids 15,000", "Knotless braids", "₦15,000"],
    ["Jollof rice 2000", "Jollof rice", "₦2,000"],
    ["Jollof rice N2500", "Jollof rice", "₦2,500"],
    ["Jollof rice #2500", "Jollof rice", "₦2,500"],
    ["Bridal makeup for 1.5m", "Bridal makeup", "₦1,500,000"],
    ["Cakes from ₦20,000", "Cakes", "from ₦20,000"],
    ["Deluxe room = 40,000 naira per night", "Deluxe room", "₦40,000 per night"],
    ["Consulting $200", "Consulting", "$200"],
    ["1. Fried rice: 3,500", "Fried rice", "₦3,500"],
    ["iPhone 15", "iPhone 15", ""],
    ["Toyota Camry 2015", "Toyota Camry 2015", ""],
    ["2 bedroom flat", "2 bedroom flat", ""],
    ["Wigs", "Wigs", ""],
  ]) assert.deepEqual(priceOf(line), { name, price }, line);
});

test("items split on lines and commas; sentences stay whole as notes", () => {
  assert.deepEqual(parseOffer("braids 15,000, wigs 20k, makeup").items, [
    { name: "braids", price: "₦15,000" }, { name: "wigs", price: "₦20,000" }, { name: "makeup", price: "" },
  ]);
  const spoken = parseOffer("I do braids and wigs, and I also sell hair cream");
  assert.deepEqual(spoken.items, []);
  assert.equal(spoken.notes, "I do braids and wigs, and I also sell hair cream");
  assert.deepEqual(parseOffer(""), { items: [], notes: "" });
});

test("answers become owner details, quotes and all", () => {
  const qs = ask("t5", "hair salon braids");
  const a = { offer: "Knotless braids 15k\nWe also sell hair cream", [qs[1].id]: "Yes, “anywhere” in Ikeja", hours: "Every day, 8am to 8pm", story: 'I started in "2019"', address: "  " };
  assert.equal(answeredCount(qs, a), 4);
  const r = parseDetails(composeDetails(qs, a, ""));
  assert.equal(r.kind, "json");
  const facts = detailsFactsText(r.details);
  assert.match(facts, /Knotless braids \(₦15,000\)/);
  assert.match(facts, /home service.*Yes, “anywhere” in Ikeja/);
  assert.match(facts, /Every day, 8am to 8pm/);
  assert.match(facts, /We also sell hair cream/);
  assert.equal(r.details.address, "");
});

test("answers win over a paste, and neither loses the other", () => {
  const qs = ask("t7", "restaurant");
  assert.equal(composeDetails(qs, {}, "my price list"), "my price list", "a paste alone goes through untouched");
  assert.equal(composeDetails(qs, {}, ""), "");
  const withText = parseDetails(composeDetails(qs, { hours: "Open 24 hours" }, "We cater for weddings"));
  assert.equal(withText.details.notes, "We cater for weddings");
  const withJson = parseDetails(composeDetails(qs, { hours: "Open 24 hours" }, '{"openingHours":"9-5","tagline":"Hot and fresh"}'));
  assert.equal(withJson.details.openingHours, "Open 24 hours");
  assert.equal(withJson.details.tagline, "Hot and fresh");
});

test("answers from a different trade's questions are not sent", () => {
  const salon = ask("t5", "hair salon braids");
  const r = parseDetails(composeDetails(ask("t7", "restaurant"), { [salon[1].id]: "Yes", story: "Began in 2019" }, ""));
  assert.deepEqual(r.details.goodToKnow, []);
});

test("the longest paste plus full answers still arrives whole", () => {
  const qs = ask("t7", "restaurant");
  const full = Object.fromEntries(qs.map((q) => [q.id, "We cook. ".repeat(222)]));
  assert.equal(parseDetails(composeDetails(qs, full, "note ".repeat(4000))).kind, "json");
});
