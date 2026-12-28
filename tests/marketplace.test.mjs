import assert from "node:assert/strict";
import { test } from "node:test";

import { listingStatus, parseListing, resultPath, sellersInvited } from "../src/lib/marketplace/core.ts";
import { CATEGORIES, CITIES, findCity, guessCategory, isCategory, splitQuery } from "../src/lib/marketplace/places.ts";
import { noteVia, viaField, withVia } from "../src/lib/marketplace/via.ts";
import { parseTrackBody } from "../src/lib/insights/track.ts";
import { parseCheckoutBody } from "../src/lib/shop/checkoutInput.ts";
import { startCheckout } from "../src/lib/shop/checkoutClient.ts";
import { registerWhatsAppOrder } from "../src/lib/shop/whatsappOrderClient.ts";
import { parseWhatsAppOrderBody } from "../src/lib/shop/whatsappOrderInput.ts";
import { TEMPLATE_META } from "../src/templates/meta.ts";

const tab = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
};

test("place keys are unique and fit the database's format", () => {
  for (const list of [CITIES, CATEGORIES]) {
    assert.equal(new Set(list.map((p) => p.key)).size, list.length);
    for (const p of list) assert.match(p.key, /^[a-z][a-z-]{1,39}$/);
  }
});

test("findCity reads the city from what owners type", () => {
  for (const [text, key] of [
    ["Ibadan", "ibadan"], ["12 Ibadan Road, Ikeja, Lagos", "lagos"], ["Lekki phase 1", "lagos"], ["PORT HARCOURT", "port-harcourt"],
    ["Wuse 2, Abuja", "abuja"], ["Benin", "benin-city"], ["Ado Ekiti", "ado-ekiti"], ["Osogbo, Osun State", "osogbo"],
  ]) assert.equal(findCity(text)?.key, key, text);
  for (const none of ["", "London", "Kanopy tents", "Josephine Street"]) assert.equal(findCity(none), null, none);
});

test("splitQuery takes the city out of the words, only from the end", () => {
  assert.deepEqual(splitQuery("wedding cakes in Ibadan", null), { words: "wedding cakes", city: "ibadan" });
  assert.deepEqual(splitQuery("tailor lekki?", null), { words: "tailor", city: "lagos" });
  assert.deepEqual(splitQuery("Lagos party jollof", null), { words: "Lagos party jollof", city: null });
  assert.deepEqual(splitQuery("cakes by Ife", null), { words: "cakes by Ife", city: null });
  assert.deepEqual(splitQuery("  Abuja ", null), { words: "", city: "abuja" });
  assert.deepEqual(splitQuery("cakes in Ibadan", "lagos"), { words: "cakes in Ibadan", city: "lagos" });
});

test("guessCategory follows the words, then the design", () => {
  assert.equal(guessCategory("Ada", "Bridal makeup artist", "t1"), "beauty");
  assert.equal(guessCategory("Tola", "restaurant and catering", "t14"), "food");
  assert.equal(guessCategory("Tola", "zzz", "t12"), "trades");
  assert.equal(guessCategory("Grace", "zzz", "t16"), null);
  for (const t of TEMPLATE_META) {
    const guess = guessCategory("", "", t.key);
    assert.ok(guess === null || isCategory(guess), t.key);
    if (t.shop) assert.ok(guess, `${t.key} is a shop, so it needs a category`);
  }
});

test("joining needs a city and category from the lists", () => {
  assert.deepEqual(parseListing({ city: "ibadan", category: "food", join: true }), { ok: true, value: { city: "ibadan", category: "food", join: true } });
  assert.deepEqual(parseListing({ city: "", category: "", join: false }), { ok: true, value: { city: null, category: null, join: false } });
  for (const bad of [null, {}, { city: "ibadan", join: true }, { city: "paris", category: "food", join: true }, { city: "ibadan", category: "x", join: false }, { city: "ibadan", category: "food", join: "yes" }]) {
    assert.equal(parseListing(bad).ok, false);
  }
});

test("owners are only invited when the switch says on", () => {
  assert.equal(sellersInvited("on"), true);
  for (const off of [undefined, "", "off", "true"]) assert.equal(sellersInvited(off), false);
});

test("listingStatus only says ready when nothing holds the seller back", () => {
  const ready = { city: "ibadan", category: "food", joined: true, verified: true, renamed: false, published: true, live: true, billing: "active", listed: true };
  assert.equal(listingStatus(ready).label, "Ready");
  for (const [patch, label] of [
    [{ joined: false }, "Not joined"], [{ published: false }, "Site not published"], [{ live: false }, "Plan paused"],
    [{ billing: "trialing" }, "Joined"], [{ verified: false }, "Being checked"], [{ verified: false, renamed: true }, "Being checked"],
  ]) assert.equal(listingStatus({ ...ready, ...patch }).label, label);
});

test("results open the product's own page, or the site", () => {
  assert.equal(resultPath({ kind: "product", item_slug: "red-cake" }), "/shop/red-cake");
  assert.equal(resultPath({ kind: "service", item_slug: null }), "/");
});

test("a marketplace visit is remembered for that site and that tab only", () => {
  const store = tab();
  const link = new URL(withVia("https://ada.example.com/shop/red-cake?size=big"));
  assert.equal(link.searchParams.get("size"), "big");
  assert.deepEqual(viaField("a", store), {});
  assert.equal(noteVia("a", "?utm=1", store), false);
  assert.equal(noteVia("a", link.search, store), true);
  assert.deepEqual(viaField("a", store), { via: "marketplace" });
  assert.deepEqual(viaField("b", store), {});
  const blocked = { getItem() { throw new Error("no"); }, setItem() { throw new Error("no"); } };
  assert.equal(noteVia("a", link.search, blocked), true);
  assert.deepEqual(viaField("a", blocked), {});
});

test("only the exact marker is accepted from visitors", () => {
  assert.equal(parseTrackBody('{"path":"/","via":"marketplace"}').value.via, true);
  assert.equal("via" in parseTrackBody('{"path":"/","via":"evil"}').value, false);
  const lines = [{ productId: "11111111-1111-4111-8111-111111111111", variantId: null, quantity: 1 }];
  const order = { lines, customer: { name: "Ada Obi", email: "a@example.com", phone: "08030000000" }, deliveryMethod: "pickup" };
  for (const parse of [parseCheckoutBody, parseWhatsAppOrderBody]) {
    assert.equal(parse({ ...order, via: "marketplace" }).value.via, "marketplace");
    assert.equal("via" in parse({ ...order, via: "evil" }).value, false);
    assert.equal("via" in parse(order).value, false);
  }
});

test("both kinds of order carry the marker from the tab", async () => {
  const lines = [{ productId: "11111111-1111-4111-8111-111111111111", variantId: null, quantity: 1 }];
  const sent = [];
  const fetch = async (_url, init) => { sent.push(JSON.parse(init.body)); return { ok: false, json: async () => ({}) }; };
  const store = tab();
  noteVia("a", "?via=marketplace", store);
  await registerWhatsAppOrder("a", { lines }, { fetch, storage: store, now: () => 1, timeoutMs: 1000 });
  await registerWhatsAppOrder("b", { lines }, { fetch, storage: store, now: () => 1, timeoutMs: 1000 });

  const before = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "sessionStorage", { value: store, configurable: true });
  try {
    await startCheckout("a", { lines }, { fetch, href: "https://a.example.com/", assign() {} });
    await startCheckout("b", { lines }, { fetch, href: "https://a.example.com/", assign() {} });
  } finally {
    if (before) Object.defineProperty(globalThis, "sessionStorage", before);
    else delete globalThis.sessionStorage;
  }
  assert.deepEqual(sent.map((b) => b.via), ["marketplace", undefined, "marketplace", undefined]);
});
