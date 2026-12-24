import assert from "node:assert/strict";
import { test } from "node:test";

import { carryChanges, fillFromSite, fillPages } from "../src/lib/sharedContent.ts";

const seo = { title: "", description: "" };
const works = (...titles) => ({ type: "use_cases", title: "Works", description: "", items: titles.map((t) => ({ title: t, description: `${t} text` })) });
const page = (...sections) => ({ seo, sections });
const titles = (p, i = 0) => p.sections[i].items.map((x) => x.title);

test("works on the homepage show on an empty Works page, without being added again", () => {
  const home = page(works("Duplex", "Clinic"));
  const blank = page({ type: "hero", headline: "Work" }, { type: "use_cases", title: "", description: "", items: [{ title: "", description: "" }] });
  const out = fillFromSite(blank, [home]);
  assert.deepEqual(titles(out, 1), ["Duplex", "Clinic"]);
  assert.equal(out.sections[1].title, "Works");
  assert.equal(blank.sections[1].items[0].title, "", "the stored page is not changed");
});

test("every kind of list fills, and a page with its own content is left alone", () => {
  const src = page(
    { type: "services", items: [{ title: "A", desc: "a" }] },
    { type: "values", items: [{ title: "V", desc: "v" }] },
    { type: "testimonials", title: "", items: [{ name: "Ada", role: "", quote: "Good" }] },
    { type: "faq", title: "", items: [{ question: "Q", answer: "A" }] },
    { type: "team", title: "", subtitle: "", members: [{ name: "Tolu", role: "", bio: "" }] },
    { type: "gallery", title: "", images: [{ url: "https://x/1.jpg", alt: "" }] },
    { type: "backed_by", title: "", logos: [{ name: "Acme", url: null }] },
  );
  const blank = page(...src.sections.map((s) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, Array.isArray(v) ? [] : v]))));
  assert.deepEqual(fillFromSite(blank, [src]), src);
  assert.equal(fillFromSite(src, [blank]), src);
});

test("a separate section is neither filled nor changed", () => {
  const home = page(works("A"));
  const own = page({ ...works(), separate: true });
  assert.equal(fillFromSite(own, [home]), own);
  const kept = page({ ...works("A"), separate: true });
  assert.equal(carryChanges(home, page(works("B")), kept), kept);
});

test("projects are the same on every page, also when the pages already differed", () => {
  const all = Array.from({ length: 9 }, (_, i) => `W${i}`);
  const pages = fillPages([{ key: "home", data: page(works()) }, { key: "work", data: page(works(...all)) }]);
  assert.deepEqual(titles(pages.get("home")), all);

  const mixed = fillPages([
    { key: "home", data: page(works("Birthday", "Corporate", "Event")) },
    { key: "work", data: page({ ...works("Birthday", "Wedding"), title: "Our work" }) },
    { key: "few", data: page({ ...works("Event"), separate: true }) },
  ]);
  assert.deepEqual(titles(mixed.get("home")), ["Birthday", "Corporate", "Event", "Wedding"]);
  assert.deepEqual(titles(mixed.get("work")), ["Birthday", "Wedding", "Corporate", "Event"]);
  assert.equal(mixed.get("work").sections[0].title, "Our work", "each page keeps its own heading");
  assert.deepEqual(titles(mixed.get("few")), ["Event"]);
});

test("a project's picture shows on a page that has the project without one", () => {
  const home = page({ ...works(), items: [{ title: "A", description: "a", photoUrl: "https://x/a.jpg" }] });
  assert.equal(fillFromSite(page(works("A")), [home]).sections[0].items[0].photoUrl, "https://x/a.jpg");
  assert.equal(fillFromSite(page(works("A")), [home]).sections[0].items[0].description, "A text", "its own words stay");
});

test("services are one list only between pages that have one in common", () => {
  const services = (...t) => page({ type: "services", items: t.map((title) => ({ title, desc: title })) });
  const [home, full, plans] = [services("Photo"), services("Video", "Photo"), services("Basic plan", "Premium plan")];
  assert.deepEqual(titles(fillFromSite(home, [full, plans])), ["Photo", "Video"]);
  assert.equal(fillFromSite(plans, [home, full]), plans);
  assert.deepEqual(titles(carryChanges(services("Photo", "Video"), services("Photo"), full)), ["Photo"]);
  assert.equal(carryChanges(services("Photo", "Video"), services("Photo"), plans), plans);
});

test("two project sections on one page do not repeat each other", () => {
  const out = fillFromSite(page(works("A"), works("B")), [page(works("A", "B", "C"))]);
  assert.deepEqual([titles(out, 0), titles(out, 1)], [["A", "C"], ["B"]]);
});

test("editing an item on one page edits it on the others", () => {
  const before = page(works("Duplex", "Clinic"));
  const after = structuredClone(before);
  after.sections[0].items[0].title = "Duplex, Lekki";
  const out = carryChanges(before, after, page({ type: "hero" }, works("Clinic", "Duplex", "Mall")));
  assert.deepEqual(titles(out, 1), ["Duplex, Lekki", "Clinic", "Mall"]);
});

test("a page's own wording for an item survives an edit elsewhere", () => {
  const before = page(works("Duplex"));
  const after = structuredClone(before);
  after.sections[0].items[0].title = "Duplex 2";
  const target = page({ ...works(), items: [{ title: "Duplex", description: "Longer story", photoUrl: "https://x/p.jpg" }] });
  assert.deepEqual(carryChanges(before, after, target).sections[0].items, [{ title: "Duplex 2", description: "Longer story", photoUrl: "https://x/p.jpg" }]);
  after.sections[0].items[0].description = "new text";
  assert.equal(carryChanges(before, after, target).sections[0].items[0].description, "new text", "an edit is an edit everywhere");
});

test("adding, deleting and reordering projects reach every page", () => {
  const whole = page(works("A", "B", "C"));
  const few = page(works("A"));
  assert.deepEqual(titles(carryChanges(whole, page(works("B", "C", "D")), structuredClone(whole))), ["B", "C", "D"]);
  assert.deepEqual(titles(carryChanges(whole, page(works("D", "A", "B", "C")), few)), ["D", "A", "B", "C"]);
  assert.deepEqual(titles(carryChanges(whole, page(works("C", "A", "B")), page(works("B", "A")))), ["C", "A", "B"]);
  assert.deepEqual(titles(carryChanges(page(works("A", "B")), page(works("A")), whole)), ["A", "C"], "work the edited page had not seen is kept");
});

test("in other lists a chosen few stays as chosen", () => {
  const faq = (...qs) => page({ type: "faq", title: "", items: qs.map((question) => ({ question, answer: "x" })) });
  const list = (p) => p.sections[0].items.map((i) => i.question);
  const [whole, few] = [faq("A", "B", "C"), faq("A")];
  assert.deepEqual(list(carryChanges(whole, faq("A", "B", "C", "D"), few)), ["A"]);
  assert.deepEqual(list(carryChanges(few, faq("A", "D"), whole)), ["A", "B", "C", "D"]);
  assert.deepEqual(list(carryChanges(faq("A", "B"), faq("A"), whole)), ["A", "B", "C"]);
  assert.deepEqual(list(carryChanges(whole, faq("C", "A", "B"), structuredClone(whole))), ["C", "A", "B"]);
  assert.deepEqual(list(carryChanges(whole, faq("C", "A", "B"), faq("B", "A"))), ["B", "A"]);
});

test("replacing a gallery picture replaces it everywhere", () => {
  const g = (...urls) => page({ type: "gallery", title: "", images: urls.map((url) => ({ url, alt: "" })) });
  const out = carryChanges(g("https://x/1", "https://x/2"), g("https://x/9", "https://x/2"), g("https://x/3", "https://x/1"));
  assert.deepEqual(out.sections[0].images.map((i) => i.url), ["https://x/3", "https://x/9"]);
});

test("removing a section, blank rows and unrelated edits change nothing elsewhere", () => {
  const a = page(works("A", "B"));
  const other = structuredClone(a);
  assert.equal(carryChanges(a, page(), other), other);
  const blankRow = structuredClone(a);
  blankRow.sections[0].items.push({ title: "", description: "" });
  assert.equal(carryChanges(a, blankRow, other), other);
  assert.equal(carryChanges(page({ type: "hero", headline: "x" }), page({ type: "hero", headline: "y" }), other), other);
});

test("a change can be taken back the same way", () => {
  const a = page(works("A", "B"));
  const b = page(works("A2", "B", "C"));
  const other = structuredClone(a);
  assert.deepEqual(carryChanges(b, a, carryChanges(a, b, other)), other);
});

test("the map link follows too", () => {
  const c = (mapLink) => page({ type: "contact_card", showForm: true, mapLink });
  assert.equal(fillFromSite(c(""), [c("https://maps/1")]).sections[0].mapLink, "https://maps/1");
  assert.equal(carryChanges(c("https://maps/1"), c("https://maps/2"), c("https://maps/1")).sections[0].mapLink, "https://maps/2");
});
