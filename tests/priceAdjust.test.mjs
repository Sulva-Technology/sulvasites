// "Increase all prices by 20%": who decides what, the sums, and putting every price back.
import { before, test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

import { ProposalCollector, parseAssistantOutput } from "../src/lib/ai/agent/writeTools.ts";
import { ownerPercents, priceAfter, priceChanges, priceGroups, wasPricesRemoved } from "../src/lib/ai/priceAdjust.ts";
import { ownerNumbers, shopFromRows } from "../src/lib/ai/shopAssistant.ts";
import { cardSummary, whereLabel } from "../src/lib/whatsapp/editChat.ts";

const SITE = "11111111-2222-3333-4444-555555555555";
const rows = () => ({
  categories: [{ id: "c1", name: "Bags" }, { id: "c2", name: "Shoes" }],
  products: [
    { id: "p1", site_id: SITE, name: "Tote", slug: "tote", price_kobo: 1000000, compare_at_kobo: null, category_id: "c1", active: true },
    { id: "p2", site_id: SITE, name: "Clutch", slug: "clutch", price_kobo: 800000, compare_at_kobo: 900000, category_id: "c1", active: true },
    { id: "p3", site_id: SITE, name: "Sneaker", slug: "sneaker", price_kobo: 1850000, compare_at_kobo: null, category_id: "c2", active: false },
    { id: "p4", site_id: SITE, name: "Sticker", slug: "sticker", price_kobo: 0, compare_at_kobo: null, category_id: null, active: true },
  ],
  variants: [
    { id: "v1", site_id: SITE, product_id: "p3", options: { Size: "45" }, price_kobo: 2000000, stock: 2 },
    { id: "v2", site_id: SITE, product_id: "p3", options: { Size: "40" }, price_kobo: null, stock: 2 },
  ],
});
const snap = (shop = shopFromRows(rows())) => ({ templateKey: "t14", businessName: "Shop", profile: {}, pages: [], shop });
const ask = (text, args, s = snap()) => {
  const c = new ProposalCollector(s, text);
  return c.propose("adjust_prices", args);
};
const UP20 = { direction: "up", percent: 20, all: true };
const SAID = "increase all prices by 20%";

test("a percentage never vouches for a price", () => {
  assert.equal(ownerNumbers("increase all prices by 20%").has(20), false);
  assert.equal(ownerNumbers("add 15 percent, 7.5 per cent").size, 0);
  assert.ok(ownerNumbers("20% off, bag is now 8000").has(8000));
  const c = new ProposalCollector(snap(), SAID);
  assert.equal(c.propose("update_product", { productId: "p1", price: 20 }).ok, false);
});

test("percentages in the owner's own words", () => {
  for (const [text, n] of [["by 20%", 20], ["7.5 percent", 7.5], ["twenty percent more", 20], ["by twenty-five per cent", 25], ["double the prices", 100], ["half price", 50], ["increase by 20\nyes percent", 20]]) {
    assert.ok(ownerPercents(text).has(n), text);
  }
  assert.equal(ownerPercents("increase prices by 20").size, 0, "20 what?");
});

test("all products: every price and every option's own price, free items left alone", () => {
  const r = ask(SAID, UP20);
  assert.ok(r.ok, r.reason);
  assert.deepEqual(priceChanges(r.action).map((c) => [c.id, c.before, c.after]), [
    ["p1", "₦10,000", "₦12,000"], ["p2", "₦8,000", "₦9,600"], ["p3", "₦18,500", "₦22,200"], ["v1", "₦20,000", "₦24,000"],
  ]);
  assert.equal(r.action.summary, "Raise prices by 20% on 3 products");
});

test("the summary is ours, whatever the model wrote", () => {
  const r = ask(SAID, { ...UP20, summary: "Raise prices by 5%" });
  assert.match(r.action.summary, /20%/);
});

test("scope: categories, single products and exceptions", () => {
  const got = (args) => { const r = ask("20% please", { direction: "up", percent: 20, ...args }); return r.ok ? r.action.lines.map((l) => l.id) : r.reason; };
  assert.deepEqual(got({ all: false, categories: ["bags"] }), ["p1", "p2"]);
  assert.deepEqual(got({ all: false, productIds: ["p3"] }), ["p3", "v1"]);
  assert.deepEqual(got({ all: true, exceptCategories: ["Bags"] }), ["p3", "v1"]);
  assert.deepEqual(got({ all: true, exceptProductIds: ["p3"] }), ["p1", "p2"]);
});

test("anything unclear refuses instead of repricing more than was meant", () => {
  const no = (args, text = SAID) => { const r = ask(text, args); assert.equal(r.ok, false, JSON.stringify(args)); return r.reason; };
  assert.match(no({ ...UP20, percent: 25 }), /percentage/);
  assert.match(no(UP20, "increase all prices"), /percentage/);
  assert.match(no({ ...UP20, direction: "sideways" }), /up or down/);
  assert.match(no({ direction: "up", percent: 20 }), /every product/);
  assert.match(no({ ...UP20, categories: ["Bags"] }), /every product/, "all and a category contradict");
  assert.match(no({ direction: "up", percent: 20, all: false, categories: ["Hats"] }), /Hats/);
  assert.match(no({ ...UP20, exceptProductIds: ["nope"] }), /couldn't find/);
  assert.match(no({ direction: "down", percent: 100, all: true }, "100% off"), /by that much/);
  const big = shopFromRows({ ...rows(), total: 5000 });
  assert.match(ask(SAID, UP20, snap(big)).reason, /too many products/);
  assert.match(ask(SAID, UP20, snap(shopFromRows({ categories: [], products: [], variants: [] }))).reason, /no products/);
});

test("rounding: nearest step, never undoing, reversing or zeroing a price", () => {
  const up = (p) => ({ direction: "up", percent: p });
  const down = (p) => ({ direction: "down", percent: p });
  assert.equal(priceAfter(185000, up(20), 1), 222000);
  assert.equal(priceAfter(185000, up(20), 50), 220000);
  assert.equal(priceAfter(185000, up(20), 100), 220000);
  assert.equal(priceAfter(199900, up(20), 1), 239900, "whole naira");
  assert.equal(priceAfter(50000, up(5), 100), 52500, "₦525, not back to ₦500");
  assert.equal(priceAfter(3000, down(50), 100), 1500, "₦15, not free");
  assert.equal(priceAfter(1000000, up(7.5), 1), 1075000);
});

test("a crossed-out price goes once the new price reaches it", () => {
  const a = ask("20%", UP20).action;
  assert.equal(wasPricesRemoved(a), 1);
  assert.equal(priceGroups(a).find((g) => g.ids.includes("p2")).clearedWas, 900000);
  const small = ask("5%", { ...UP20, percent: 5 }).action;
  assert.equal(wasPricesRemoved(small), 0);
});

test("a price the owner gave for one product wins over the percentage, in either order", () => {
  const actions = [{ type: "adjust_prices", ...UP20 }, { type: "update_product", productId: "p3", price: 30000 }];
  for (const list of [actions, [...actions].reverse()]) {
    const out = parseAssistantOutput({ reply: "ok", actions: list }, snap(), "20% on everything but sneaker is 30,000");
    const adjust = out.actions.find((a) => a.type === "adjust_prices");
    assert.deepEqual(adjust.lines.map((l) => l.id), ["p1", "p2"]);
    assert.match(adjust.summary, /2 products/);
    assert.equal(out.actions.length, 2);
  }
});

test("the same price is never raised twice in one answer", () => {
  const out = parseAssistantOutput({ reply: "ok", actions: [{ type: "adjust_prices", ...UP20 }, { type: "adjust_prices", ...UP20 }] }, snap(), SAID);
  assert.equal(out.actions.length, 1);
});

test("a turned-down change does not leave a reply that promises it", () => {
  const out = parseAssistantOutput({ reply: "Here are your new prices.", actions: [{ type: "adjust_prices", ...UP20 }] }, snap(), "increase all prices");
  assert.deepEqual(out.actions, []);
  assert.match(out.reply, /What percentage/);
});

test("WhatsApp card shows old and new prices, and stays short for a big shop", () => {
  const a = ask(SAID, UP20).action;
  assert.match(cardSummary(a), /• Tote: ₦10,000 → ₦12,000/);
  assert.match(cardSummary(a), /old price comes off 1 product\./);
  assert.equal(whereLabel(a), "shop");
  const many = shopFromRows({ categories: [], variants: [], products: Array.from({ length: 300 }, (_, i) => ({ id: `x${i}`, name: `Very long product name number ${i} ${"z".repeat(60)}`, slug: `x${i}`, price_kobo: 100000000 + i * 100 })) });
  const card = cardSummary(ask(SAID, UP20, snap(many)).action);
  assert.match(card, /and 290 more\./);
  assert.ok(card.length < 950, String(card.length));
});

// ---------- applying, against a small in-memory stand-in for the database ----------

let core;
before(async () => {
  const out = await build({ entryPoints: ["src/lib/ai/assistantApplyCore.ts"], bundle: true, write: false, format: "esm", platform: "node", tsconfig: "tsconfig.json", logLevel: "silent" });
  core = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
});

/** `onUpdate(n, tables)` runs before the nth write, to play another person editing or the network failing. */
function fakeDb(data, onUpdate = () => null) {
  const tables = { products: structuredClone(data.products), product_variants: structuredClone(data.variants) };
  let writes = 0;
  const from = (table) => {
    const where = [];
    let patch = null;
    const q = {
      select: () => q, update: (p) => ((patch = p), q),
      eq: (k, v) => (where.push((r) => r[k] === v), q), in: (k, list) => (where.push((r) => list.includes(r[k])), q),
      then: (ok, no) => Promise.resolve().then(() => {
        const failed = patch ? onUpdate(++writes, tables) : null;
        if (failed) return { data: null, error: { message: failed } };
        const hit = tables[table].filter((r) => where.every((f) => f(r)));
        if (patch) for (const r of hit) Object.assign(r, patch);
        return { data: structuredClone(hit), error: null };
      }).then(ok, no),
    };
    return q;
  };
  return { from, tables, writes: () => writes };
}
const prices = (db) => [...db.tables.products, ...db.tables.product_variants].map((r) => [r.id, r.price_kobo, r.compare_at_kobo ?? null]);

test("apply changes every price, undo puts every one back, the crossed-out price included", async () => {
  const db = fakeDb(rows());
  const start = prices(db);
  const done = await core.applyAssistantActionWith(db, SITE, ask(SAID, UP20).action);
  assert.ok(done.ok, done.error);
  assert.deepEqual(prices(db), [["p1", 1200000, null], ["p2", 960000, null], ["p3", 2220000, null], ["p4", 0, null], ["v1", 2400000, null], ["v2", null, null]]);
  assert.deepEqual(await core.undoAssistantActionWith(db, SITE, JSON.parse(JSON.stringify(done.undo))), { ok: true });
  assert.deepEqual(prices(db), start);
});

test("the rounding picked on the card is what gets saved", async () => {
  const db = fakeDb(rows());
  const done = await core.applyAssistantActionWith(db, SITE, ask("7%", { ...UP20, percent: 7 }).action, { roundTo: 100 });
  assert.ok(done.ok, done.error);
  assert.equal(db.tables.products[2].price_kobo, 1980000); // ₦19,795 → ₦19,800
});

test("a price edited since the suggestion: nothing is changed", async () => {
  const data = rows();
  const { action } = ask(SAID, UP20);
  data.products[0].price_kobo = 5;
  const db = fakeDb(data);
  const start = prices(db);
  const done = await core.applyAssistantActionWith(db, SITE, action);
  assert.equal(done.ok, false);
  assert.match(done.error, /changed after/);
  assert.equal(db.writes(), 0);
  assert.deepEqual(prices(db), start);
});

test("an edit or a failure half way: everything already moved is put back, the edit is kept", async () => {
  const raced = fakeDb(rows(), (n, t) => { if (n === 1) t.products[2].price_kobo = 777; return null; });
  const a = await core.applyAssistantActionWith(raced, SITE, ask(SAID, UP20).action);
  assert.equal(a.ok, false);
  assert.deepEqual(prices(raced), [["p1", 1000000, null], ["p2", 800000, 900000], ["p3", 777, null], ["p4", 0, null], ["v1", 2000000, null], ["v2", null, null]]);

  const broken = fakeDb(rows(), (n) => (n === 3 ? "network down" : null));
  const start = prices(broken);
  const b = await core.applyAssistantActionWith(broken, SITE, ask(SAID, UP20).action);
  assert.deepEqual(b, { ok: false, error: "network down" });
  assert.deepEqual(prices(broken), start);
});

test("undo leaves everything alone if a price was edited since, and ignores a deleted product", async () => {
  const db = fakeDb(rows());
  const done = await core.applyAssistantActionWith(db, SITE, ask(SAID, UP20).action);
  db.tables.products[0].price_kobo = 1500000;
  const now = prices(db);
  assert.equal((await core.undoAssistantActionWith(db, SITE, done.undo)).ok, false);
  assert.deepEqual(prices(db), now);
  db.tables.products.shift();
  assert.deepEqual(await core.undoAssistantActionWith(db, SITE, done.undo), { ok: true });
  assert.equal(db.tables.products[0].price_kobo, 800000);
});

test("a big shop is written in few, short requests", () => {
  const many = shopFromRows({ categories: [], variants: [], products: Array.from({ length: 950 }, (_, i) => ({ id: `x${i}`, name: `P${i}`, slug: `x${i}`, price_kobo: 500000 })) });
  const groups = priceGroups(ask(SAID, UP20, snap(many)).action);
  assert.equal(groups.length, 10);
  assert.ok(groups.every((g) => g.ids.length <= 100));
});
