import assert from "node:assert/strict";
import { test } from "node:test";

import {
  addSection, displayPage, editPage, moveSection, pictureTarget, removeSection, replaceGalleryPhoto, rowPatch, rowPhotoPatch, setPagePicture, storeEdit,
} from "../src/lib/liveEditor.ts";
import { toServiceItem } from "../src/lib/businessData/merge.ts";
import { heroPhotos, itemPhoto } from "../src/templates/shared/photos.ts";

const data = (...sections) => ({ seo: { title: "", description: "" }, sections });
const hero = (x = {}) => ({ type: "hero", headline: "Hi", subtext: "", ctaText: "", ctaHref: "", ...x });
const gallery = (...urls) => ({ type: "gallery", title: "", images: urls.map((url) => ({ url, alt: "" })) });
const works = (...titles) => ({ type: "use_cases", title: "Works", description: "", items: titles.map((title) => ({ title, description: "" })) });
const page = (key, d) => ({ id: key, key, home: key === "home", data: d });
const row = (x) => ({ id: "r1", site_id: "s", kind: "project", position: 0, name: "Duplex", price_kobo: null, data: {}, active: true, ...x });
const names = (d, i = 0) => d.sections[i].items.map((x) => x.title);

test("an edit on one page shows on every page with the same item, and only those pages change", () => {
  const pages = [page("home", data(works("A", "B"))), page("work", data(works("A", "B", "C"))), page("about", data(hero()))];
  const next = editPage(pages, "home", data(works("A2", "B")));
  assert.deepEqual(names(next[1].data), ["A2", "B", "C"]);
  assert.equal(next[2], pages[2]);
  assert.equal(editPage(pages, "home", structuredClone(pages[0].data)), pages);
});

test("hidden sections are left out and each shown section keeps its stored place", () => {
  const d = data(hero(), { type: "services", items: [] }, works("A"));
  const { page: shown, index } = displayPage(d, [], { templateKey: "t12", hiddenSections: ["services"] });
  assert.deepEqual(shown.sections.map((s) => s.type), ["hero", "use_cases"]);
  assert.deepEqual(index, [0, 2]);
});

test("a section added to a page starts with what the site already has", () => {
  const pages = [page("home", data(hero())), page("work", data(works("A", "B")))];
  const next = addSection(pages, "home", 1, works());
  assert.deepEqual(names(next, 1), ["A", "B"]);
  assert.deepEqual(moveSection(next, 1, 0).sections.map((s) => s.type), ["use_cases", "hero"]);
  assert.equal(removeSection(next, 0).sections.length, 1);
});

test("text edits store only what changed, never the content merged in from Business", () => {
  const items = [row({ data: { description: "Nice", location: "Lekki", photos: ["https://e.test/p.jpg"] } })];
  const d = data(works("Old copy"), gallery("https://e.test/1.jpg"));
  const shown = displayPage(d, items, { templateKey: "t12" }).page;

  const title = storeEdit(d.sections[0], shown.sections[0], { ...shown.sections[0], title: "Our work" }, true);
  assert.equal(title.section.title, "Our work");
  assert.deepEqual(names({ sections: [title.section] }), ["Old copy"]);

  const next = structuredClone(shown.sections[0]);
  next.items[0].title = "Duplex 2";
  const edit = storeEdit(d.sections[0], shown.sections[0], next, true);
  assert.deepEqual(edit.items, [{ item: 0, patch: { title: "Duplex 2" } }]);
  assert.deepEqual(edit.section, d.sections[0]);

  const g = structuredClone(shown.sections[1]);
  assert.equal(g.images.length, 2, "the project's photo is shown in the gallery");
  g.images[0].alt = "Front";
  assert.deepEqual(storeEdit(d.sections[1], shown.sections[1], g, false).section.images, [{ url: "https://e.test/1.jpg", alt: "Front" }]);
});

test("a design that drops fields it does not show cannot delete them", () => {
  const stored = { type: "services", items: [{ title: "Cut", desc: "Short", photoUrl: "https://e.test/c.jpg" }] };
  const { section } = storeEdit(stored, stored, { type: "services", items: [{ title: "Cut", desc: "Long" }] }, false);
  assert.deepEqual(section.items, [{ title: "Cut", desc: "Long", photoUrl: "https://e.test/c.jpg" }]);
});

test("text on a Business item goes to its own field; price and tags are left to the item's form", () => {
  const dish = row({ kind: "menu_item", name: "Jollof", price_kobo: 250000, data: { description: "Smoky", dietary: ["spicy"] } });
  const line = toServiceItem(dish).desc;
  assert.deepEqual(rowPatch(dish, "services", { desc: line.replace("Smoky", "Smoky and hot") }).data.description, "Smoky and hot");
  assert.deepEqual(rowPatch(dish, "services", { title: "Party jollof" }), { name: "Party jollof" });
  assert.equal(rowPatch(dish, "services", { desc: "₦1 · Smoky · (Spicy)" }), null);
  assert.equal(rowPatch(dish, "services", { title: "  " }), null);
  const cleared = rowPatch(dish, "services", { desc: line.replace("Smoky · ", "") });
  assert.deepEqual(cleared, { data: { dietary: ["spicy"] } });
  const doctor = row({ kind: "doctor", price_kobo: 500000, data: { bio: "Kind.", specialty: "GP" } });
  assert.deepEqual(rowPatch(doctor, "team", { role: "Dentist" }).data, { bio: "Kind.", specialty: "Dentist" });
});

test("pictures on Business items: replaced in place, added as the main one, or cleared", () => {
  const p = row({ data: { photos: ["a", "b"] } });
  assert.deepEqual(rowPhotoPatch(p, "n", "b").data.photos, ["a", "n"]);
  assert.deepEqual(rowPhotoPatch(p, "n", "z").data.photos, ["n", "a", "b"]);
  assert.deepEqual(rowPhotoPatch(p, null, "a").data.photos, ["b"]);
  assert.deepEqual(rowPhotoPatch(row({ kind: "doctor", data: { photo: "a" } }), null, "a").data, {});
  assert.equal(rowPhotoPatch(row({ kind: "service" }), "n", ""), null);
});

function tap(d, over, { templateKey = "t1", items = [], others = [], home = true, logoUrl = "logo" } = {}) {
  const pages = [{ ...page("home", d), home }, ...others];
  const { page: shown, index } = displayPage(d, items, { templateKey });
  return pictureTarget({ nth: 0, count: 1, ...over }, { templateKey, place: { page: home ? "home" : "extra", first: over.shownIndex === 0 }, logoUrl, pages, shown, index, items, hidden: [] });
}

test("a tapped picture leads to the one place it is kept", () => {
  const d = data(hero(), works("A", "B"), gallery("g1", "g2"));
  assert.deepEqual(tap(d, { url: "g1", shownIndex: 0 }), { kind: "section", section: 0, label: "Main picture" });
  assert.equal(tap(d, { url: "g2", shownIndex: 0, nth: 1, count: 2 }).kind, "gallery", "the banner's second photo comes from the gallery");
  assert.deepEqual(tap(d, { url: "g2", shownIndex: 1, nth: 1, count: 2 }), { kind: "item", section: 1, item: 1, field: "photoUrl", label: "Picture for B" });
  assert.deepEqual(tap(d, { url: "g2", shownIndex: 2, nth: 1, count: 2 }), { kind: "gallery", url: "g2", label: "Picture" });
  assert.equal(tap(d, { url: "logo", shownIndex: null }).kind, "logo");
  assert.equal(tap(d, { url: "drawn-by-the-design", shownIndex: null }), null);
  const own = data(hero({ image: { url: "mine", alt: "" } }), gallery("g1"));
  assert.equal(tap(own, { url: "mine", shownIndex: 0 }).kind, "section");
  assert.equal(tap(own, { url: "g1", shownIndex: 0, nth: 1, count: 2 }).kind, "gallery");
  const other = tap(data(hero()), { url: "g9", shownIndex: 0 }, { home: false, templateKey: "t12", others: [page("work", data(gallery("g8", "g9")))] });
  assert.equal(other.kind, "section", "other pages show one banner picture, whichever it was borrowed from");
});

test("a tapped picture of a Business item is changed on the item", () => {
  const items = [row({ id: "p1", data: { photos: ["x1", "x2"] } })];
  const d = data(works(), gallery("g1"));
  assert.equal(tap(d, { url: "x1", shownIndex: 0 }, { templateKey: "t12", items }).rowId, "p1");
  assert.equal(tap(d, { url: "x2", shownIndex: 1, nth: 2, count: 3 }, { templateKey: "t12", items }).rowId, "p1");
});

test("a gallery photo is swapped on every page; a section or item picture on its own", () => {
  const pages = [page("home", data(gallery("a", "b"))), page("work", data(gallery("b", "c"))), page("about", data(hero()))];
  const next = replaceGalleryPhoto(pages, "b", "n");
  assert.deepEqual(next.slice(0, 2).map((p) => p.data.sections[0].images.map((i) => i.url)), [["a", "n"], ["n", "c"]]);
  assert.equal(next[2], pages[2]);
  assert.deepEqual(replaceGalleryPhoto(pages, "b", null)[0].data.sections[0].images.length, 1);

  const d = setPagePicture(data(hero(), works("A")), { kind: "section", section: 0 }, "n", "New");
  assert.deepEqual(d.sections[0].image, { url: "n", alt: "New" });
  assert.equal("image" in setPagePicture(d, { kind: "section", section: 0 }, null).sections[0], false);
  assert.equal(setPagePicture(d, { kind: "item", section: 1, item: 0, field: "photoUrl" }, "n").sections[1].items[0].photoUrl, "n");
});

test("own pictures win over borrowed ones", () => {
  const pool = [{ url: "a", alt: "" }, { url: "b", alt: "" }];
  const s = { image: { url: "b", alt: "" } };
  assert.deepEqual(heroPhotos(s, pool, true).map((p) => p.url), ["b", "a"]);
  assert.deepEqual(heroPhotos(s, pool, false).map((p) => p.url), ["b"]);
  assert.equal(heroPhotos({}, pool, true), pool);
  assert.equal(itemPhoto({ photoUrl: "x" }, pool[0]).url, "x");
  assert.equal(itemPhoto({}, pool[0]).url, "a");
  assert.equal(itemPhoto(undefined, undefined), null);
});
