// The plain questions at signup: everyday answers must reach the builder without any format to follow.
import { test } from "node:test";
import assert from "node:assert/strict";

import { answeredCount, composeDetails, interviewQuestions } from "../src/lib/signup/interview.ts";
import { detailsFactsText, parseDetails, withPriceList } from "../src/lib/signup/ownerDetails.ts";
import { parsePriceList } from "../src/lib/signup/priceList.ts";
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

const sent = (qs, answers, pasted = "") => withPriceList(parseDetails(composeDetails(qs, answers, pasted)), answers.offer ?? "");

test("prices reach the site written the way customers read them", () => {
  const qs = ask("t5", "hair salon braids");
  for (const [line, name, price] of [
    ["Knotless braids - 15k", "Knotless braids", "₦15,000"],
    ["Jollof rice #2500", "Jollof rice", "₦2,500"],
    ["Bridal makeup for 1.5m", "Bridal makeup", "₦1,500,000"],
    ["Cakes from 20k", "Cakes", "from ₦20,000"],
    ["Deluxe room = 40,000 naira per night", "Deluxe room", "₦40,000 per night"],
    ["Wig install 15k - 20k", "Wig install", "15k - 20k"],
    ["2 bedroom flat", "2 bedroom flat", ""],
  ]) assert.deepEqual(sent(qs, { offer: line }).details.services.map((s) => [s.name, s.price]), [[name, price]], line);
});

test("every example we show is read back as items", () => {
  for (const k of TEMPLATE_KEYS) {
    const example = ask(k)[0].example;
    assert.equal(parsePriceList(example).items.length, example.split("\n").length, `${k}: ${example}`);
  }
});

test("what they sell is not lost when it is the only answer, or beside a paste", () => {
  const qs = ask("t7", "restaurant");
  assert.equal(composeDetails(qs, { offer: "Jollof 2k" }, ""), "");
  assert.equal(sent(qs, { offer: "Jollof 2k" }).details.services[0].price, "₦2,000");
  const both = sent(qs, { offer: "Jollof 2k\nWe also cater", hours: "Open 24 hours" }, "Weddings welcome").details;
  assert.equal(both.notes, "We also cater\nWeddings welcome");
  assert.equal(both.openingHours, "Open 24 hours");
});

test("answers become owner details, quotes and all", () => {
  const qs = ask("t5", "hair salon braids");
  const a = { offer: "Knotless braids 15k\nWe also sell hair cream", [qs[1].id]: "Yes, “anywhere” in Ikeja", hours: "Every day, 8am to 8pm", story: 'I started in "2019"', address: "  " };
  assert.equal(answeredCount(qs, a), 4);
  const r = sent(qs, a);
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
