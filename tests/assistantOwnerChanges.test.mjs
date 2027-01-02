// "Ask AI" and the rest of the business: lists (menu, services), delivery, colours, logo, publishing, blog
// edits, price lists read from a file, questions about customers, and the log of what it could not do.
import { before, test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

import { cardChanges, cardHeading, cardItems, cardNotes, showsAtOnce } from "../src/lib/ai/actionCard.ts";
import { buildAgentPrompt } from "../src/lib/ai/agent/prompt.ts";
import { bookingRange, orderRange, renderInbox, renderOrders, withoutContacts } from "../src/lib/ai/agent/records.ts";
import { preloadReads, runReadTool } from "../src/lib/ai/agent/readTools.ts";
import { ProposalCollector, parseAssistantOutput } from "../src/lib/ai/agent/writeTools.ts";
import { runAssistantTurn } from "../src/lib/ai/agent/run.server.ts";
import { listsFromRows, renderLists } from "../src/lib/ai/listItems.ts";
import { contrastRatio } from "../src/lib/ai/setupPalette.ts";
import { cleanPalette, samePalette } from "../src/lib/ai/siteColors.ts";
import { scrubRequest, unmetRequest } from "../src/lib/ai/unmet.ts";
import { cardSummary, goesLive, whereLabel } from "../src/lib/whatsapp/editChat.ts";
import { READS, fixtureSite, ownerSite } from "./eval/assistantCases.mjs";

const SITE = "11111111-2222-3333-4444-555555555555";
const SUPA = "https://proj.supabase.co";
const file = (name, kind = "photo") => ({ kind, url: `${SUPA}/storage/v1/object/public/site-assets/${SITE}/assistant/${name}` });

function ask(type, args, said = "", { site = ownerSite(), files = [], fileText = "" } = {}) {
  return new ProposalCollector(site, said, files, fileText).propose(type, args);
}
const ok = (...a) => { const r = ask(...a); assert.ok(r.ok, r.reason); return r.action; };
const no = (...a) => { const r = ask(...a); assert.equal(r.ok, false, JSON.stringify(r)); return r.reason; };

// ---------- lists ----------

test("the first items on an empty menu bring along what the page shows, unless told not to", () => {
  const add = { kind: "menu_item", items: [{ name: "Suya", price: 2000 }] };
  const a = ok("add_items", add, "add suya 2000", { site: fixtureSite() });
  assert.deepEqual(a.keep.map((i) => i.name), ["Jollof rice", "Soups"]);
  assert.deepEqual(ok("add_items", { ...add, keepCurrent: false }, "suya 2000", { site: fixtureSite() }).keep, []);
  assert.deepEqual(ok("add_items", add, "suya 2000").keep, [], "a list that already shows needs nothing brought along");
  assert.deepEqual(cardItems(a), [{ name: "Suya", price: "₦2,000", detail: "" }]);
  assert.equal(cardHeading(a), "Menu");
});

test("a price nobody gave is never put on the menu; a price in the owner's file is, and is flagged", () => {
  const add = { kind: "menu_item", items: [{ name: "Suya", price: 2000 }, { name: "Asun", price: 4000 }] };
  assert.match(no("add_items", add, "add suya 2000 and asun"), /price of “Asun”/);
  const read = ok("add_items", add, "add everything on this", { files: [file("m.jpg", "document")], fileText: "Suya | 2000\nAsun | 4000" });
  assert.equal(read.fromFile, true);
  assert.match(cardNotes(read).join(" "), /from your file/);
  assert.ok(!ok("add_items", add, "suya 2000 asun 4000").fromFile);
});

test("a long price list is added whole, and an item already there is not added twice", () => {
  const items = Array.from({ length: 60 }, (_, i) => ({ name: `Dish ${i}`, price: 1000 + i }));
  const c = new ProposalCollector(ownerSite(), "add these", [file("m.jpg", "document")], items.map((i) => `${i.name} | ${i.price}`).join("\n"));
  const first = c.propose("add_items", { kind: "menu_item", items: [...items, { name: "jollof RICE", price: 1000 }] });
  assert.equal(first.action.items.length, 60);
  assert.equal(c.propose("add_items", { kind: "menu_item", items: items.slice(0, 3) }).ok, false, "a second change cannot repeat them");
});

test("a new price list: dishes they have get the new price, new ones are added, and old ones come off only for a full new menu", () => {
  const said = "Jollof rice 3500\nPounded yam 2000\nSuya 2500";
  const items = [{ name: "Jollof rice", price: 3500 }, { name: "Pounded yam", price: 2000 }, { name: "Suya", price: 2500 }];
  const go = (args, text = said) => { const c = new ProposalCollector(ownerSite(), "my new prices", [file("m.jpg", "document")], text); return [c.propose("add_items", { kind: "menu_item", ...args }), c.result("ok").actions]; };
  const [added, partial] = go({ items });
  assert.deepEqual(partial.map((a) => a.type), ["add_items", "adjust_prices"]);
  assert.deepEqual(partial[1].lines.map((l) => [l.id, l.before, l.to]), [["item-1", 300000, 350000]]);
  assert.equal(partial[1].fromFile, true);
  assert.equal(added.also.length, 1);
  const [, full] = go({ items, keepCurrent: false });
  assert.deepEqual(full.map((a) => a.type), ["add_items", "adjust_prices", "remove_items"]);
  assert.deepEqual([full[2].items.map((i) => i.id), full[2].emptied], [["item-2"], false]);
  const [same, priced] = go({ items: items.slice(0, 2) });
  assert.ok(same.ok, "nothing new to add, only a new price");
  assert.deepEqual(priced.map((a) => a.type), ["adjust_prices"]);
  const [refused, none] = go({ items, keepCurrent: false }, "Jollof rice 3500\nPounded yam 2000\nSuya ?");
  assert.equal(refused.ok, false);
  assert.deepEqual(none, [], "one unreadable price: the old menu is not taken off");
});

test("a list with no prices yet takes them from the price list, on one card", async () => {
  const site = { ...ownerSite(), lists: listsFromRows("t7", [{ ...item("item-1", "Jollof rice", 0, 0), price_kobo: null }, item("item-2", "Suya", 1000, 1)]) };
  const a = ok("adjust_prices", { prices: [{ id: "item-1", price: 3500 }, { id: "item-2", price: 2500 }, { id: "prod-3", price: 1800 }] }, "3500, 2500 and 1800", { site });
  assert.equal(a.summary, "Set new prices on 1 product and 2 items in Menu");
  assert.match(cardSummary(a), /Jollof rice: no price → ₦3,500/);
  assert.match(no("adjust_prices", { prices: [{ id: "item-1", price: 9999 }] }, "3500", { site }), /What should the new price/);
  await roundTrip(fakeDb({ business_items: [{ ...item("item-1", "Jollof rice", 0, 0), price_kobo: null }, item("item-2", "Suya", 1000, 1)], products: [{ id: "prod-3", site_id: SITE, price_kobo: 150000, compare_at_kobo: null }] }),
    a, (t) => assert.deepEqual([...t.business_items, ...t.products].map((r) => r.price_kobo), [350000, 250000, 180000]));
});

test("changing, hiding and removing items; an unknown one changes nothing", () => {
  const a = ok("update_item", { itemId: "item-2", price: 5000, active: false }, "pepper soup is 5000 but it has finished");
  assert.deepEqual([a.before, a.after], [{ priceKobo: 450000, active: true }, { priceKobo: 500000, active: false }]);
  assert.deepEqual(cardChanges(a).map((c) => `${c.before}>${c.after}`), ["₦4,500>₦5,000", "yes>no"]);
  assert.match(no("update_item", { itemId: "item-2", price: 9000 }, "make it dear"), /new price/);
  assert.match(no("remove_items", { itemIds: ["item-1", "nope"] }, "remove both"), /Which one/);
  assert.equal(ok("remove_items", { itemIds: ["item-1", "item-2", "item-3"] }, "clear it").emptied, true);
});

test("the words a list fills on a page are changed in the list, not in text nobody sees", () => {
  assert.match(no("edit_section", { page: "home", section: 1, content: { items: [{ title: "Suya", desc: "Hot." }] } }, "change the menu"), /Menu list/);
});

test("naira and percentage changes reach the shop and the lists; an unclear figure is asked about", () => {
  const a = ok("adjust_prices", { direction: "up", amount: 500, all: true }, "add ₦500 to everything");
  assert.equal(a.lines.length, 8);
  assert.match(a.summary, /₦500/);
  const menu = ok("adjust_prices", { direction: "up", percent: 10, all: false, lists: ["menu_item"] }, "menu up by 10%");
  assert.deepEqual(menu.lines.map((l) => l.id), ["item-1", "item-2", "item-3"]);
  assert.equal(cardHeading(menu), "Menu prices");
  assert.equal(whereLabel(menu), "menu prices");
  assert.match(no("adjust_prices", { direction: "up", all: true }, "increase everything"), /How much/);
});

test("a design with no lists says so instead of losing the request", () => {
  const site = { ...fixtureSite(), lists: listsFromRows("none-such", []) };
  assert.match(renderLists({ kinds: [], items: [], hidden: [] }, "t7"), /has none/);
  assert.match(no("add_items", { kind: "menu_item", items: [{ name: "x", price: 5 }] }, "x 5", { site: { ...site, lists: { kinds: [], items: [], hidden: [] } } }), /shop/);
});

// ---------- delivery, colours, logo ----------

test("delivery: fees must be the owner's, and areas are never wiped by accident", () => {
  assert.deepEqual(ok("update_shop_settings", { deliveryFee: 2000 }, "delivery is now 2,000").after, { deliveryFeeKobo: 200000 });
  assert.match(no("update_shop_settings", { deliveryFee: 2500 }, "raise delivery"), /How much/);
  assert.match(no("update_shop_settings", { deliveryFee: 0 }, "change delivery"), /How much/);
  assert.equal(ok("update_shop_settings", { deliveryFee: 0 }, "make delivery free").after.deliveryFeeKobo, 0);
  const site = { ...ownerSite(), shopSettings: { ...ownerSite().shopSettings, zones: [{ name: "Lekki", feeKobo: 100000 }, { name: "Yaba", feeKobo: 200000 }] } };
  assert.match(no("update_shop_settings", { deliveryFee: 2000 }, "delivery 2000", { site }), /Which area/);
  const a = ok("update_shop_settings", { areas: [{ name: "lekki", fee: 1500 }] }, "lekki is 1500", { site });
  assert.deepEqual(a.after.zones.map((z) => z.feeKobo), [150000, 200000]);
});

test("colours: whatever is asked for, buttons and text stay readable, and nothing unsafe is stored", () => {
  for (const main of ["#ffff00", "#ffffff", "#000000", "#ff69b4"]) {
    const r = ask("set_colors", { main, dark: main, background: main }, "all one colour");
    if (!r.ok) continue;
    const { bg, ink, accent } = r.action.shown.after;
    assert.ok(contrastRatio(ink, bg) >= 4.5, `${main} text`);
    assert.ok(contrastRatio(accent, bg) >= 3, `${main} buttons`);
  }
  assert.match(no("set_colors", { main: "red;}</style>" }, "red"), /Which colour/);
  assert.equal(cleanPalette("t7", { accent: "url(x)", evil: "#ffffff" }), null);
  assert.ok(samePalette({ accent: "#111111", bg: "#ffffff" }, { bg: "#ffffff", accent: "#111111" }));
});

test("logo: only a file the owner sent, and removing one that is not there says so", () => {
  assert.match(no("set_logo", {}, "change my logo"), /Send me your logo/);
  assert.equal(ok("set_logo", {}, "use this", { files: [file("l.png", "logo")] }).photo.url, file("l.png").url);
  assert.match(no("set_logo", { remove: true }, "remove it"), /no logo/);
});

// ---------- publishing and the blog ----------

test("pages go live and come down on request, but the home page stays up", () => {
  assert.equal(ok("set_page_status", { page: "menu", publish: true }, "publish menu").publish, true);
  assert.match(no("set_page_status", { page: "home", publish: false }, "hide home"), /support/);
  assert.match(no("set_page_status", { page: "about", publish: true }, "publish about"), /already live/);
  const down = ok("set_page_status", { page: "about", publish: false }, "hide about");
  assert.equal(goesLive(down), false);
});

test("a blog post is read before it is edited, and keeps its other paragraphs", async () => {
  const site = ownerSite();
  assert.match(no("update_blog_post", { post: "new-kitchen", title: "x" }, "rename it", { site }), /read that post/);
  const text = await runReadTool("get_blog_post", { post: "party-jollof" }, { snapshot: site, traffic: async () => null });
  assert.match(text, /fresh tomatoes/);
  const a = ok("update_blog_post", { post: "party-jollof", title: "Party jollof, the Mama way" }, "new title", { site });
  assert.deepEqual(a.after, { title: "Party jollof, the Mama way" });
  assert.equal(showsAtOnce(a), true, "the post is live");
});

// ---------- customers ----------

test("days are Lagos days, whatever the server's clock says", () => {
  const now = Date.parse("2026-12-28T23:30:00Z"); // 00:30 on the 29th in Lagos
  assert.equal(orderRange("today", now).from, "2026-12-28T23:00:00.000Z");
  assert.equal(orderRange("yesterday", now).to, "2026-12-28T23:00:00.000Z");
  assert.equal(bookingRange("new", now).by, "created_at");
  assert.equal(bookingRange("tomorrow", now).from, "2026-12-29T23:00:00.000Z");
});

test("customer text reaches the assistant without phone numbers or emails, and as data", async () => {
  assert.doesNotMatch(withoutContacts("call 0803 555 1234 or a@b.com"), /0803|a@b/);
  const inbox = renderInbox({ total: 1, unread: 1, rows: [{ kind: "contact", name: "Bisi", message: "ring +234 803 555 1234", status: "new", createdAt: new Date().toISOString() }] }, Date.now());
  assert.match(inbox, /Bisi/);
  assert.doesNotMatch(inbox, /803 555/);
  assert.match(renderOrders(await READS.orders(), "today", Date.now()), /Tunde Bello[\s\S]*Jollof tray/);
  assert.match(renderOrders(null, "today", Date.now()), /not|could/i);
  const env = { snapshot: ownerSite(), traffic: async () => null, ...READS };
  assert.ok((await preloadReads(env, "who ordered today?")).some((r) => /Tunde Bello/.test(r.text)));
  assert.ok(!(await preloadReads(env, "make my headline shorter")).some((r) => /Tunde|Bisi|Kemi/.test(r.text)), "customers are not brought in for nothing");
});

test("the prompt keeps money, billing and deletion out of reach, and shows the file text as data", () => {
  const { system, user } = buildAgentPrompt({ snapshot: ownerSite(), messages: [{ role: "user", content: "add these" }], attachments: [{ kind: "document" }], fileText: "Suya | 2000" });
  assert.match(system, /NOT YOURS TO CHANGE: payouts, refunds, bank and card details, billing/);
  assert.match(user, /OWNER_DATA label="file text"[\s\S]*Suya \| 2000/);
  assert.match(user, /ITEM id=item-2 "Pepper soup"/);
});

test("a photo of a price list becomes menu items on the JSON path", async () => {
  const calls = [];
  const fetchStub = async (url, init) => {
    const body = JSON.parse(init.body);
    const text = JSON.stringify(body);
    calls.push(text);
    const content = /You copy the text/.test(text)
      ? "# Grill\nSuya | 2000\nAsun | 4000"
      : JSON.stringify({ reply: "Here is your menu.", actions: [{ type: "add_items", kind: "menu_item", items: [{ name: "Suya", price: 2000 }, { name: "Asun", price: 4000 }] }] });
    return new Response(JSON.stringify({ model: "x", choices: [{ message: { content }, finish_reason: "stop" }] }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const snapshot = ownerSite();
  const out = await runAssistantTurn({
    snapshot, messages: [{ role: "user", content: "here is my price list, add everything" }], attachments: [file("list.jpg", "document")],
    readEnv: { snapshot, traffic: async () => null }, deadline: Date.now() + 50_000, env: { OPENROUTER_API_KEY: "k" }, fetch: fetchStub, skipProductPhotos: true,
  });
  assert.equal(out.actions.length, 1, JSON.stringify(out));
  assert.deepEqual(out.actions[0].items.map((i) => i.price_kobo), [200000, 400000]);
  assert.equal(out.actions[0].fromFile, true);
  assert.ok(calls.some((c) => /FILE TEXT/.test(c)), "the text was given to the assistant");
});

test("a reply never points at a card that is not there", () => {
  const c = new ProposalCollector(ownerSite(), "add everything on this", [file("m.jpg", "document")]);
  assert.equal(c.propose("add_items", { kind: "menu_item", items: [{ name: "Suya", price: 2000 }] }).ok, false);
  assert.match(c.result("I read your menu. Check the prices on the card.").reply, /couldn't read that file clearly/);
  assert.equal(c.result("What does the suya cost?").reply, "What does the suya cost?");
});

// ---------- what it could not do ----------

test("only requests that got nothing are kept, without anybody's contact details", () => {
  const answer = (reply, actions = []) => ({ reply, actions });
  assert.equal(unmetRequest(answer("I can't change your web address. Message Sulva Sites support."), "change my link").reason, "cannot");
  assert.equal(unmetRequest(answer("How much should it cost?"), "add suya"), null, "a question back is fine");
  assert.equal(unmetRequest(answer("You had 40 visitors."), "visitors?"), null);
  assert.equal(unmetRequest(answer("Done", [{ type: "set_seo" }]), "seo"), null);
  const kept = scrubRequest("call ada@x.com on 0803 555 1234 at https://x.y/z about 12,500 rice");
  assert.equal(kept, "call [email] on [number] at [link] about 12,500 rice");
});

test("a refused change reports why, for the log", () => {
  const out = parseAssistantOutput({ reply: "Done!", actions: [{ type: "set_logo", remove: true }] }, ownerSite(), "remove logo");
  assert.match(out.refusal, /no logo/);
});

// ---------- applying, against a small in-memory stand-in for the database ----------

let core;
before(async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = SUPA;
  const out = await build({ entryPoints: ["src/lib/ai/assistantApplyCore.ts"], bundle: true, write: false, format: "esm", platform: "node", tsconfig: "tsconfig.json", logLevel: "silent" });
  core = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
});

function fakeDb(tables) {
  let n = 0;
  const from = (table) => {
    const rows = (tables[table] ??= []);
    const where = [];
    let op = "select", body = null, one = false;
    const q = {
      select: () => q, order: () => q, limit: () => q,
      insert: (r) => ((op = "insert"), (body = [r].flat()), q), update: (r) => ((op = "update"), (body = r), q), delete: () => ((op = "delete"), q),
      upsert: (r) => ((op = "upsert"), (body = [r]), q),
      eq: (k, v) => (where.push((r) => r[k] === v), q), is: (k) => (where.push((r) => (r[k] ?? null) === null), q), in: (k, l) => (where.push((r) => l.includes(r[k])), q),
      single: () => ((one = true), q), maybeSingle: () => ((one = true), q),
      then: (yes, bad) => Promise.resolve().then(() => {
        let hit = rows.filter((r) => where.every((f) => f(r)));
        if (op === "insert") { hit = body.map((r) => ({ id: `new-${++n}`, ...structuredClone(r) })); rows.push(...hit); }
        if (op === "upsert") { const at = rows.findIndex((r) => r.page_id === body[0].page_id); if (at < 0) rows.push(structuredClone(body[0])); else rows[at] = structuredClone(body[0]); }
        if (op === "update") for (const r of hit) {
          Object.assign(r, structuredClone(body), { updated_at: `r${++n}` });
          // As migration 023's trigger: publishing clears the page's saved edits.
          if ("published_at" in body && r.status === "published" && tables[`${table}_drafts`]) tables[`${table}_drafts`] = tables[`${table}_drafts`].filter((d) => d.page_id !== r.id);
        }
        if (op === "delete") tables[table] = rows.filter((r) => !hit.includes(r));
        const out = structuredClone(hit).map((r) => (table === "pages" || table === "extra_pages" ? { ...r, draft: (tables[`${table}_drafts`] ?? []).find((d) => d.page_id === r.id) ?? null } : r));
        return { data: one ? (out[0] ?? null) : out, error: null };
      }).then(yes, bad),
    };
    return q;
  };
  return { from, tables };
}

const copy = (db) => JSON.parse(JSON.stringify(db.tables, (k, v) => (k === "updated_at" ? undefined : v)));
/** Applies, checks, undoes and compares with the start; then applies again and expects a second tap to be refused. */
async function roundTrip(db, action, check, opts = {}) {
  const start = copy(db);
  const done = await core.applyAssistantActionWith(db, SITE, action, opts);
  assert.ok(done.ok, done.error);
  check(db.tables);
  assert.deepEqual(await core.undoAssistantActionWith(db, SITE, JSON.parse(JSON.stringify(done.undo)), opts), { ok: true });
  assert.deepEqual(copy(db), start, "undo puts everything back");
  assert.ok((await core.applyAssistantActionWith(db, SITE, action, opts)).ok);
  assert.equal((await core.applyAssistantActionWith(db, SITE, action, opts)).ok, false, "a second tap does nothing");
}
const item = (id, name, naira, position) => ({ id, site_id: SITE, kind: "menu_item", position, name, price_kobo: naira * 100, active: true, data: { category: "Soups" } });

test("apply and undo: items added after the last one, changed and removed", async () => {
  const menu = () => fakeDb({ business_items: [item("item-1", "Jollof rice", 3000, 0), item("item-2", "Pepper soup", 4500, 4), item("item-3", "Pounded yam", 2000, 5)] });
  await roundTrip(menu(), ok("add_items", { kind: "menu_item", items: [{ name: "Suya", price: 2000 }] }, "suya 2000"), (t) => assert.deepEqual([t.business_items[3].name, t.business_items[3].position], ["Suya", 6]));
  await roundTrip(menu(), ok("update_item", { itemId: "item-2", price: 5000, active: false }, "5000, finished"), (t) => {
    assert.deepEqual([t.business_items[1].price_kobo, t.business_items[1].active, t.business_items[1].data.category], [500000, false, "Soups"]);
  });
  await roundTrip(menu(), ok("remove_items", { itemIds: ["item-3"] }, "remove yam"), (t) => assert.equal(t.business_items.length, 2));
  const raced = menu();
  raced.tables.business_items[1].price_kobo = 1;
  assert.equal((await core.applyAssistantActionWith(raced, SITE, ok("remove_items", { itemIds: ["item-2"] }, "remove it"))).ok, false, "edited since");
});

test("apply: the page's own items are kept, or left behind when the owner unticks them", async () => {
  const action = ok("add_items", { kind: "menu_item", items: [{ name: "Suya", price: 2000 }] }, "suya 2000", { site: fixtureSite() });
  for (const [opts, names] of [[{}, ["Jollof rice", "Soups", "Suya"]], [{ keepCurrent: false }, ["Suya"]]]) {
    const db = fakeDb({ business_items: [] });
    assert.ok((await core.applyAssistantActionWith(db, SITE, action, opts)).ok);
    assert.deepEqual(db.tables.business_items.map((r) => r.name), names);
  }
});

test("apply and undo: delivery, colours, logo and product photos", async () => {
  await roundTrip(fakeDb({ shop_settings: [{ site_id: SITE, enabled: true, delivery_fee_kobo: 150000, delivery_zones: [], pickup_enabled: true, pickup_note: "", paystack_mode: "own" }] }),
    ok("update_shop_settings", { deliveryFee: 2000, pickup: false }, "2000 and no pickup"), (t) => assert.deepEqual([t.shop_settings[0].delivery_fee_kobo, t.shop_settings[0].pickup_enabled, t.shop_settings[0].paystack_mode], [200000, false, "own"]));
  const profile = () => fakeDb({ sites: [{ id: SITE, template_key: "t7" }], business_profiles: [{ site_id: SITE, theme_colors: { t3: { accent: "#123456" } }, logo_asset_id: null }], assets: [] });
  await roundTrip(profile(), ok("set_colors", { main: "#722f37" }, "wine"), (t) => assert.deepEqual(Object.keys(t.business_profiles[0].theme_colors), ["t3", "t7"], "another design's colours stay"));
  const logo = ok("set_logo", { photo: 1 }, "my logo", { files: [file("l.png", "logo")] });
  const db = profile();
  assert.ok((await core.applyAssistantActionWith(db, SITE, logo)).ok);
  assert.deepEqual([db.tables.assets[0].path, db.tables.business_profiles[0].logo_asset_id], [`${SITE}/assistant/l.png`, db.tables.assets[0].id]);
  const foreign = { ...logo, photo: { url: "https://evil.example/l.png", alt: "" } };
  assert.equal((await core.applyAssistantActionWith(profile(), SITE, foreign)).ok, false, "a picture from anywhere else is refused");
  await roundTrip(fakeDb({ products: [{ id: "prod-3", site_id: SITE, images: [{ url: "https://x/1.jpg", alt: "" }] }] }),
    ok("add_product_photos", { productId: "prod-3", first: true }, "main photo", { files: [file("z.jpg")] }), (t) => assert.equal(t.products[0].images[0].url, file("z.jpg").url));
});

test("colours changed for a design the site no longer uses are refused", async () => {
  const db = fakeDb({ sites: [{ id: SITE, template_key: "t2" }], business_profiles: [{ site_id: SITE, theme_colors: null }] });
  assert.match((await core.applyAssistantActionWith(db, SITE, ok("set_colors", { main: "#722f37" }, "wine"))).error, /design changed/);
});

test("apply and undo: publishing saved edits, and taking a page down, keep the edits safe", async () => {
  const about = fixtureSite().pages[1].data;
  const edited = structuredClone(about);
  edited.sections[0].headline = "A new headline";
  const site = ownerSite();
  Object.assign(site.pages[1], { data: edited, unpublishedEdits: true });
  const db = () => fakeDb({ pages: [{ id: "p2", site_id: SITE, key: "about", status: "published", data: structuredClone(about), updated_at: "r0", published_at: "2026-01-01" }], pages_drafts: [{ page_id: "p2", data: structuredClone(edited) }], extra_pages: [] });
  await roundTrip(db(), ok("set_page_status", { page: "about", publish: true }, "publish about", { site }), (t) => {
    assert.equal(t.pages[0].data.sections[0].headline, "A new headline");
    assert.equal(t.pages_drafts.length, 0);
  });
  await roundTrip(db(), ok("set_page_status", { page: "about", publish: false }, "hide about", { site }), (t) => {
    assert.equal(t.pages[0].status, "draft");
    assert.equal(t.pages_drafts.length, 1, "unpublished edits are not lost");
  });
});

test("apply and undo: blog edits, and a post taken down keeps its date", async () => {
  const c = ownerSite().blog.posts[0].content;
  const post = () => fakeDb({ blog_posts: [{ id: "post-1", site_id: SITE, status: "published", published_at: "2026-05-01", title: c.title, excerpt: c.excerpt, body: c.body, tags: c.tags, seo_title: "", seo_description: "", cover_url: null, cover_alt: "" }] });
  await roundTrip(post(), ok("update_blog_post", { post: "party-jollof", title: "The Mama way", photo: 1 }, "rename, new cover", { files: [file("c.jpg")] }), (t) => assert.deepEqual([t.blog_posts[0].title, t.blog_posts[0].cover_url], ["The Mama way", file("c.jpg").url]));
  await roundTrip(post(), ok("set_post_status", { post: "party-jollof", publish: false }, "take it down"), (t) => assert.equal(t.blog_posts[0].status, "draft"));
});

test("WhatsApp cards list what is added and changed, and fit in one message", () => {
  const many = ok("add_items", { kind: "menu_item", items: Array.from({ length: 40 }, (_, i) => ({ name: `A long dish name ${i} ${"y".repeat(60)}`, price: 1000 + i })) }, Array.from({ length: 40 }, (_, i) => 1000 + i).join(" "));
  const card = cardSummary(many);
  assert.match(card, /and 30 more/);
  assert.ok(card.length < 950, String(card.length));
  assert.match(cardSummary(ok("update_shop_settings", { deliveryFee: 2000 }, "2000")), /Delivery fee: ₦1,500 → ₦2,000/);
  assert.equal(whereLabel(many), "menu");
});

// ---------- shop products, finished orders and the site menu ----------

test("deleting products: only ones in the shop, and undo brings back their options", async () => {
  const a = ok("remove_products", { productIds: ["prod-1"] });
  assert.deepEqual(a.products, [{ id: "prod-1", name: "Jollof tray", priceKobo: 2500000 }]);
  assert.match(a.summary, /Delete “Jollof tray”/);
  assert.match(no("remove_products", { productIds: ["prod-1", "prod-99"] }), /couldn't find/);
  const shop = () => fakeDb({
    products: [{ id: "prod-1", site_id: SITE, name: "Jollof tray", price_kobo: 2500000, position: 0 }, { id: "prod-3", site_id: SITE, name: "Zobo", price_kobo: 150000, position: 1 }],
    product_variants: [],
  });
  const db = shop();
  const done = await core.applyAssistantActionWith(db, SITE, a, {});
  assert.ok(done.ok, done.error);
  assert.deepEqual(db.tables.products.map((p) => p.id), ["prod-3"]);
  assert.deepEqual(await core.undoAssistantActionWith(db, SITE, done.undo, {}), { ok: true });
  assert.deepEqual(db.tables.products.map((p) => p.id).sort(), ["prod-1", "prod-3"]);

  const withOptions = shop();
  withOptions.tables.product_variants.push({ id: "var-1", site_id: SITE, product_id: "prod-1", options: { Size: "Large" }, stock: 5 });
  const gone = await core.applyAssistantActionWith(withOptions, SITE, a, {});
  withOptions.tables.product_variants = []; // the database takes them with the product
  assert.deepEqual(await core.undoAssistantActionWith(withOptions, SITE, gone.undo, {}), { ok: true });
  assert.equal(withOptions.tables.product_variants[0].stock, 5);

  const repriced = shop();
  repriced.tables.products[0].price_kobo = 1;
  assert.equal((await core.applyAssistantActionWith(repriced, SITE, a, {})).ok, false, "a product changed since is left alone");
  assert.equal(repriced.tables.products.length, 2);
});

test("product order: first, last and sorted; undo puts the old order back", async () => {
  const first = ok("reorder_products", { productIds: ["prod-4", "prod-2"] });
  assert.deepEqual(first.products.map((p) => p.id), ["prod-4", "prod-2", "prod-1", "prod-3"]);
  assert.deepEqual(ok("reorder_products", { productIds: ["prod-1"], place: "last" }).products.map((p) => p.id), ["prod-2", "prod-3", "prod-4", "prod-1"]);
  assert.deepEqual(ok("reorder_products", { sort: "price_low" }).products.map((p) => p.id), ["prod-3", "prod-4", "prod-2", "prod-1"]);
  assert.match(no("reorder_products", { productIds: ["prod-1"] }), /already in that order/);
  assert.match(no("reorder_products", {}), /Which product/);
  const site = ownerSite();
  site.shop.total = 2000;
  assert.match(no("reorder_products", { sort: "name" }, "", { site }), /too many products/, "never arranges a shop it can only see part of");

  const row = (id, position) => ({ id, site_id: SITE, position });
  // Places with gaps and a tie, as older shops have.
  await roundTrip(fakeDb({ products: [row("prod-1", 0), row("prod-2", 0), row("prod-3", 5), row("prod-4", 9)] }), first,
    (t) => assert.deepEqual([...t.products].sort((a, b) => a.position - b.position).map((p) => p.id), ["prod-4", "prod-2", "prod-1", "prod-3"]));
  const added = fakeDb({ products: [row("prod-1", 0), row("prod-2", 1), row("prod-3", 2), row("prod-4", 3), row("prod-5", 4)] });
  assert.equal((await core.applyAssistantActionWith(added, SITE, first, {})).ok, false, "a product added since makes it stale");
});

test("finished orders: only paid ones on the list, said to be final, and never undoable", async () => {
  const a = ok("mark_orders_done", { references: ["so-1"] });
  assert.match(a.summary, /Tunde Bello's order/);
  assert.match(cardNotes(a).join(" "), /can't be undone/);
  assert.equal(showsAtOnce(a), false);
  assert.match(no("mark_orders_done", { references: ["SO-2"] }), /Which order/, "an unpaid order is not on the list");
  const order = (o = {}) => fakeDb({ orders: [{ id: "order-1", site_id: SITE, status: "paid", refund_reference: null, ...o }] });
  const db = order();
  assert.deepEqual(await core.applyAssistantActionWith(db, SITE, a, {}), { ok: true, key: "order-1", undo: null });
  assert.equal(db.tables.orders[0].status, "fulfilled");
  assert.equal((await core.applyAssistantActionWith(db, SITE, a, {})).ok, false);
  const refunding = order({ refund_reference: "r1" });
  assert.equal((await core.applyAssistantActionWith(refunding, SITE, a, {})).ok, false, "an order being refunded is left alone");
});

test("site menu order: only the links that can move, saved and undone", async () => {
  const a = ok("set_menu_order", { pages: ["blog"] });
  assert.deepEqual(a.after.map((m) => m.key), ["blog", "menu"]);
  assert.equal(whereLabel(a), "whole website");
  assert.match(no("set_menu_order", { pages: ["about"] }), /stay where they are/);
  assert.match(no("set_menu_order", { pages: ["menu", "blog"] }), /already in that order/);
  assert.match(no("set_menu_order", { pages: ["blog"] }, "", { site: { ...ownerSite(), menu: null } }), /support/);
  await roundTrip(fakeDb({ sites: [{ id: SITE, nav_order: null }] }), a, (t) => assert.deepEqual(t.sites[0].nav_order, ["blog", "menu"]));
});
