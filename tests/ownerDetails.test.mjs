import { test } from "node:test";
import assert from "node:assert/strict";

import {
  applyDetailsToBrief,
  applyDetailsToPages,
  buildDetailsPrompt,
  detailsSummary,
  hoursRows,
  parseDetails,
} from "../src/lib/signup/ownerDetails.ts";
import { briefFromAnswers, finishTrialBuild, parseSignupBody } from "../src/lib/signup/fallbackSite.ts";
import { briefToText, normalizeBrief } from "../src/lib/ai/brief.ts";
import { TEMPLATE_KEYS } from "../src/lib/ai/templateChoice.ts";

const answers = { businessName: "Bola's Bakes", whatTheyDo: "Custom cakes", city: "Ibadan", whatsapp: "08031234567", sellOnline: false };

const pasted = `Here is your block!
\`\`\`json
{
  "sulva": 1,
  "businessName": "Bola's Bakes",
  "tagline": "Cakes that make the day",
  "whatWeDo": "Custom celebration cakes and pastries in Ibadan.",
  "story": "Bola started baking in 2016 from her mum's kitchen.",
  "openingHours": "Mon-Sat 9am-6pm",
  "contact": { "phone": "0803 123 4567", "email": "hi@bolasbakes.ng", "instagram": "@bolasbakes", "x": "bolasbakes" },
  "services": [{ "name": "Wedding cakes", "description": "Tiered cakes.", "price": "from ₦150,000" }, { "name": "Cupcakes", "description": "", "price": "" }],
  "testimonials": [{ "name": "Kemi A.", "role": "Bride", "quote": “Best cake ever” }, { "name": "", "quote": "no name, dropped" }],
  "team": [{ "name": "Bola Ade", "role": "Head baker", "bio": "Trained at Le Cordon Bleu." }],
  "faqs": [{ "question": "Do you deliver?", "answer": "Yes, across Ibadan." }],
  "partners": ["Ibadan Hotel", "Events Co"],
  "brandColors": "pink and maroon",
  "sellOnline": true
}
\`\`\`
Good luck!`;

test("prompt is tailored to the design", () => {
  const p = buildDetailsPrompt({ ...answers, templateKey: "t7" });
  assert.match(p, /Bola's Bakes/);
  assert.match(p, /Menu/);
  assert.match(p, /dishes and drinks/);
  assert.match(p, /"testimonials"/);
  assert.match(p, /Never make up/);
  for (const k of TEMPLATE_KEYS) assert.ok(buildDetailsPrompt({ ...answers, templateKey: k }).length > 500, k);
});

test("parses fenced JSON with smart quotes and drops incomplete items", () => {
  const r = parseDetails(pasted);
  assert.equal(r.kind, "json");
  const d = r.details;
  assert.equal(d.tagline, "Cakes that make the day");
  assert.equal(d.services.length, 2);
  assert.equal(d.services[0].price, "from ₦150,000");
  assert.equal(d.testimonials.length, 1);
  assert.equal(d.testimonials[0].quote, "Best cake ever");
  assert.equal(d.contact.x, "bolasbakes");
  assert.equal(d.sellOnline, true);
  assert.ok(detailsSummary(d).includes("1 review"));
});

test("non-JSON paste becomes notes; empty stays empty", () => {
  assert.deepEqual(parseDetails("   "), { kind: "empty" });
  assert.deepEqual(parseDetails(undefined), { kind: "empty" });
  const t = parseDetails("We bake cakes {not json");
  assert.equal(t.kind, "text");
  assert.match(t.text, /bake cakes/);
  assert.equal(parseDetails("{}").kind, "text");
});

test("details enrich the brief and survive normalizeBrief", () => {
  const b = briefFromAnswers({ ...answers, whatsapp: "+2348031234567" }, "bola@example.com", parseDetails(pasted));
  assert.equal(b.businessName, "Bola's Bakes", "wizard name wins");
  assert.equal(b.contact.whatsapp, "+2348031234567", "wizard WhatsApp wins");
  assert.equal(b.contact.email, "hi@bolasbakes.ng");
  assert.deepEqual(b.services, ["Wedding cakes", "Cupcakes"]);
  assert.equal(b.shopIntent, true);
  assert.equal(b.colors, "pink and maroon");
  assert.match(b.facts, /Mon-Sat 9am-6pm/);
  assert.match(b.facts, /from ₦150,000/);
  const again = normalizeBrief(b);
  assert.equal(again.facts, b.facts);
  assert.match(briefToText(again), /More facts from the owner:\n/);
  const notes = applyDetailsToBrief(normalizeBrief({}), { kind: "text", text: "Open late on Fridays" });
  assert.equal(notes.facts, "Open late on Fridays");
});

test("real reviews, team, FAQs and partners land in the pages", () => {
  const d = parseDetails(pasted).details;
  const page = (sections) => ({ seo: { title: "", description: "" }, sections });
  const pages = {
    home: page([{ type: "hero" }, { type: "services", items: [] }, { type: "faq", title: "FAQ", items: [{ question: "Do you deliver?", answer: "ai" }, { question: "Prices?", answer: "ai" }] }, { type: "contact_card" }]),
    about: page([{ type: "hero" }, { type: "richtext" }, { type: "values", items: [] }, { type: "contact_card" }]),
    contact: page([{ type: "hero" }, { type: "contact_card" }]),
  };
  const out = applyDetailsToPages(pages, d, "t7");
  const types = out.home.sections.map((s) => s.type);
  assert.deepEqual(types, ["hero", "services", "backed_by", "testimonials", "faq", "contact_card"]);
  const faq = out.home.sections.find((s) => s.type === "faq");
  assert.deepEqual(faq.items.map((f) => f.answer), ["Yes, across Ibadan.", "ai"], "owner answer wins, duplicate dropped");
  const team = out.about.sections.find((s) => s.type === "team");
  assert.equal(team.members[0].name, "Bola Ade");
  assert.deepEqual(out.about.sections.map((s) => s.type), ["hero", "richtext", "team", "values", "contact_card"]);
  assert.equal(out.contact.sections.length, 2, "contact page untouched");
  assert.equal(pages.home.sections.length, 4, "input not mutated");
});

test("signup body carries details and a valid colour; build gets theme colours", () => {
  const isKey = (k) => TEMPLATE_KEYS.includes(k);
  const base = { answers, templateKey: "t7", tier: "business", interval: "monthly" };
  const r = parseSignupBody({ ...base, details: pasted, color: { accent: "#AA3366", accent2: "#111111", source: "logo" } }, isKey);
  assert.equal(r.ok, true);
  assert.equal(r.value.details.kind, "json");
  assert.equal(r.value.color.accent, "#AA3366");
  assert.equal(parseSignupBody({ ...base, color: { accent: "red", accent2: "#111111" } }, isKey).value.color, null);
  assert.equal(parseSignupBody(base, isKey).value.details.kind, "empty");

  const build = {
    templateKey: "t7",
    profile: { business_name: "Bola's Bakes", tagline: "ai", description: "d", address: null, phone: null, email: "x@y.z", whatsapp: "+234", socials: { instagram: null, facebook: null, twitter: null, tiktok: null } },
    pages: { home: { seo: {}, sections: [] }, about: { seo: {}, sections: [] }, contact: { seo: {}, sections: [] } },
    extraPages: [],
  };
  const done = finishTrialBuild(build, r.value.details, r.value.color);
  assert.equal(done.profile.tagline, "Cakes that make the day");
  assert.equal(done.profile.socials.twitter, "bolasbakes");
  assert.equal(done.profile.socials.hours, "Mon-Sat 9am-6pm");
  assert.equal(done.themeColors.accent2, "#111111");
  const fromWords = finishTrialBuild(build, r.value.details, null);
  assert.ok(fromWords.themeColors, "brand colour words used when there is no logo");
  assert.equal(finishTrialBuild(build, { kind: "empty" }, null).themeColors, undefined);
});

test("the prompt follows each design's own pages and trade", () => {
  const prompt = (templateKey, whatTheyDo) => buildDetailsPrompt({ businessName: "Ada", whatTheyDo, city: "Abuja", templateKey });
  const salon = prompt("t5", "hair salon braids and wigs");
  assert.match(salon, /- Book: /);
  assert.match(salon, /"duration"/);
  assert.match(salon, /home service/);
  assert.doesNotMatch(salon, /"projects"/);
  assert.doesNotMatch(salon, /"team"/);

  const cars = prompt("t15", "we sell cars");
  assert.match(cars, /"mileage"/);
  const clinic = prompt("t8", "family clinic");
  assert.match(clinic, /"team"/);
  assert.match(clinic, /HMOs/);
  // A software firm on the car design is asked about its product, not about cars.
  const tech = prompt("t15", "software app for schools");
  assert.doesNotMatch(tech, /"mileage"/);

  // Every design's JSON block is valid JSON.
  for (const k of TEMPLATE_KEYS) {
    const p = prompt(k, "business");
    assert.doesNotThrow(() => JSON.parse(p.slice(p.indexOf("\n{\n"))), k);
  }
});

test("trade fields and answers reach the writer's facts; unanswered questions do not", () => {
  const r = parseDetails(JSON.stringify({
    services: [{ name: "Knotless braids", description: "Neat and light.", price: "25,000", duration: "4 hours" }],
    projects: [{ name: "Toyota Camry", year: "2018", price: "N9,500,000" }],
    goodToKnow: [
      { question: "Do you do home service?", answer: "Yes, Wuse and Garki." },
      { question: "Do you take a deposit?", answer: "" },
    ],
  }));
  assert.equal(r.details.goodToKnow.length, 1);
  const b = briefFromAnswers(answers, "a@b.co", r);
  assert.match(b.facts, /Duration: 4 hours/);
  assert.match(b.facts, /Price: N9,500,000/);
  assert.match(b.facts, /home service\? Yes, Wuse and Garki/);
  assert.doesNotMatch(b.facts, /deposit/);
});

test("opening hours typed in one line become rows the designs can show", () => {
  assert.equal(hoursRows("Mon to Sat, 9am to 6pm"), "Mon to Sat · 9am to 6pm");
  assert.equal(hoursRows("Mon to Fri 9am to 6pm, Sat 10am to 4pm"), "Mon to Fri 9am to 6pm\nSat 10am to 4pm");
  assert.equal(hoursRows("Mon, Tue and Wed 9am to 5pm"), "Mon, Tue and Wed 9am to 5pm");
  assert.equal(hoursRows("Open 24 hours"), "Open 24 hours");
});

test("the owner's prices are shown next to the services they belong to", () => {
  const d = parseDetails(JSON.stringify({ services: [{ name: "Knotless braids", price: "₦25,000" }, { name: "Wigs", price: "from ₦10,000" }, { name: "Makeup", price: "8,000" }, { name: "Bridal hair" }] })).details;
  const home = { seo: {}, sections: [{ type: "services", items: [
    { title: "Knotless Braids", desc: "Neat and light." },
    { title: "Wigs", desc: "Refreshed, from ₦10,000." },
    { title: "Makeup", desc: "For any event." },
    { title: "Bridal hair", desc: "For the day." },
  ] }] };
  const items = (key) => applyDetailsToPages({ home }, d, key).home.sections.find((s) => s.type === "services").items;
  assert.deepEqual(items("t5").map((i) => i.desc), ["Neat and light. ₦25,000.", "Refreshed, from ₦10,000.", "For any event. ₦8,000.", "For the day."]);
  assert.equal(items("t7")[0].title, "Knotless Braids · ₦25,000");
});

test("prices saved in the shop or price list are not repeated in the page text", () => {
  const d = parseDetails('{"services":[{"name":"Braids","price":"15k"}]}').details;
  const pages = { home: { seo: { title: "", description: "" }, sections: [{ type: "services", title: "", items: [{ title: "Braids", desc: "Neat." }] }] } };
  const desc = (pricesInText) => applyDetailsToPages(pages, d, "t5", pricesInText).home.sections[0].items[0].desc;
  assert.equal(desc(true), "Neat. ₦15,000.");
  assert.equal(desc(false), "Neat.");
});
