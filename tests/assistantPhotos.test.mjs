// An owner's attached photo, from chat to page: proposing without seeing it, choosing which picture it
// replaces, applying next to saved-but-unpublished edits, undoing, and surviving a follow-up question.
import { before, test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

import { carriedFiles } from "../src/lib/ai/agent/attachments.ts";
import { placePhoto } from "../src/lib/ai/agent/photoPlacement.ts";
import { runAssistantTurn } from "../src/lib/ai/agent/run.server.ts";
import { ProposalCollector } from "../src/lib/ai/agent/writeTools.ts";
import { FREE_VISION_SPARES, openRouterVisionChat } from "../src/lib/ai/openrouter.server.ts";
import { renderSnapshot } from "../src/lib/ai/siteAssistant.ts";
import { emptyHomeSite, fixtureSite, gallerySite } from "./eval/assistantCases.mjs";

const SITE = "11111111-2222-3333-4444-555555555555";
const SUPA = "https://proj.supabase.co";
const url = (n) => `${SUPA}/storage/v1/object/public/site-assets/${SITE}/assistant/${n}.jpg`;
const photos = (...names) => names.map((n) => ({ kind: "photo", url: url(n) }));
const gallery = (page) => page.sections.find((s) => s.type === "gallery");

function propose(site, args, files = photos("new")) {
  const c = new ProposalCollector(site, "use this photo", files);
  return c.propose("set_photo", args);
}

test("by default the photo replaces the homepage's main picture, and the card offers the others", () => {
  const site = gallerySite();
  const { action } = propose(site, { page: "home", photo: 1 });
  assert.equal(action.slot, 0);
  assert.deepEqual(action.slots.map((s) => s.label), ["Jollof", "Soup"]);
  const home = site.pages[0].data;
  assert.deepEqual(gallery(placePhoto(home, action)).images.map((i) => i.url), [url("new"), "https://example.com/2.jpg"]);
  assert.deepEqual(gallery(placePhoto(home, action, 1)).images.map((i) => i.url), ["https://example.com/1.jpg", url("new")]);
  assert.equal(gallery(placePhoto(home, action, null)).images.length, 3);
  // Pointing at the banner means the same picture: designs take it from the gallery.
  assert.equal(propose(gallerySite(), { page: "home", photo: 1, section: 0 }).action.slot, 0);
});

test("a page with no pictures, or nothing at all, gets its first one", () => {
  const home = fixtureSite().pages[0].data;
  const made = placePhoto(home, propose(fixtureSite(), { page: "home", photo: 1 }).action);
  assert.equal(made.sections.length, home.sections.length + 1);
  assert.ok(made.sections.findIndex((s) => s.type === "gallery") < made.sections.findIndex((s) => s.type === "faq"));
  const empty = placePhoto({ seo: {}, sections: [] }, propose(emptyHomeSite(), { page: "home", photo: 1 }).action);
  assert.deepEqual(empty.sections.map((s) => s.type), ["gallery"]);
  assert.match(renderSnapshot(emptyHomeSite()), /PAGE "home"[\s\S]*this page is empty/);
});

test("several photos never replace the same picture, and share one new gallery", () => {
  const c = new ProposalCollector(gallerySite(), "", photos("a", "b", "c"));
  assert.deepEqual([1, 2, 3].map((photo) => c.propose("set_photo", { page: "home", photo }).action.slot), [0, 1, null]);
  const n = new ProposalCollector(fixtureSite(), "", photos("a", "b"));
  let page = fixtureSite().pages[0].data;
  for (const photo of [1, 2]) page = placePhoto(page, n.propose("set_photo", { page: "home", photo }).action);
  assert.deepEqual(gallery(page).images.map((i) => i.url), [url("a"), url("b")]);
});

test("team photos change only that person; unknown files, pages and people are refused", () => {
  const { action } = propose(fixtureSite(), { page: "home", photo: 1, section: 2 });
  assert.equal(action.target, "team");
  const team = placePhoto(fixtureSite().pages[0].data, action).sections[2];
  assert.equal(team.members[0].photoUrl, url("new"));
  assert.equal(team.members[0].name, "Ada");
  assert.equal(propose(fixtureSite(), { page: "home", photo: 1, section: 2, replace: 4 }).ok, false);
  assert.equal(propose(gallerySite(), { page: "home", photo: 1, replace: 9 }).ok, false);
  assert.equal(propose(gallerySite(), { page: "nope", photo: 1 }).ok, false);
  assert.equal(propose(gallerySite(), { page: "home", photo: 2 }).ok, false);
  assert.equal(propose(gallerySite(), { page: "home", photo: 1 }, []).ok, false);
});

test("a picture changed since the suggestion is left alone; a moved section is still found", () => {
  const { action } = propose(gallerySite(), { page: "home", photo: 1 });
  const home = gallerySite().pages[0].data;
  assert.equal(gallery(placePhoto({ ...home, sections: [...home.sections].reverse() }, action)).images[0].url, url("new"));
  gallery(home).images[0].url = "https://example.com/other.jpg";
  assert.equal(placePhoto(home, action), null);
});

test("a photo no model could look at is still placed", async () => {
  let prompt = "";
  const fetch = async (_u, init) => {
    const body = JSON.parse(init.body);
    const user = body.messages.at(-1).content;
    if (Array.isArray(user)) return new Response("down", { status: 503 });
    prompt = user;
    const answer = { reply: "I'll make it your main picture.", actions: [{ type: "set_photo", page: "home", photo: 1, alt: "" }] };
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }] }), { status: 200 });
  };
  const r = await runAssistantTurn({
    snapshot: gallerySite(), messages: [{ role: "user", content: "Add this picture to my homepage as a replacement" }],
    attachments: photos("new"), readEnv: { snapshot: gallerySite(), traffic: async () => null },
    deadline: Date.now() + 55_000, env: { OPENROUTER_API_KEY: "k" }, fetch, skipProductPhotos: true,
  });
  assert.equal(r.actions[0].type, "set_photo");
  assert.equal(r.actions[0].photo.url, url("new"));
  assert.match(prompt, /place it with set_photo/);
  assert.doesNotMatch(prompt, /vision model/);
});

test("free vision has stand-ins from other companies; a paid model is used alone and keeps private routing", async () => {
  const bodies = [];
  const fetch = async (_u, init) => {
    bodies.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ choices: [{ message: { content: "seen" } }] }), { status: 200 });
  };
  await openRouterVisionChat({ user: "look", images: ["data:x"] }, { env: { OPENROUTER_API_KEY: "k" }, fetch });
  await openRouterVisionChat({ user: "look", images: ["data:x"] }, { env: { OPENROUTER_API_KEY: "k", OPENROUTER_VISION_MODEL: "acme/see" }, fetch });
  assert.deepEqual(bodies[0].models.slice(1), FREE_VISION_SPARES);
  assert.ok(bodies[0].models.length <= 3, "OpenRouter takes at most three");
  assert.equal(bodies[1].models, undefined);
  assert.deepEqual(bodies[1].provider, { data_collection: "deny" });
});

test("a photo survives the assistant's question but not a finished request", () => {
  const ask = { role: "user", files: ["p"] };
  const question = { role: "assistant", actions: [] };
  const reply = { role: "user" };
  assert.deepEqual(carriedFiles([ask, question, reply]), ["p"]);
  assert.deepEqual(carriedFiles([ask, { role: "assistant", error: true, actions: [] }, reply]), ["p"]);
  assert.deepEqual(carriedFiles([ask, { role: "assistant", actions: [{}] }, reply]), []);
  assert.deepEqual(carriedFiles([reply]), []);
});

// ---------- applying, against a tiny in-memory stand-in for the database ----------

let core;
before(async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = SUPA;
  const out = await build({
    entryPoints: ["src/lib/ai/assistantApplyCore.ts"], bundle: true, write: false, format: "esm", platform: "node", tsconfig: "tsconfig.json", logLevel: "silent",
  });
  core = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
});

/** A home page (with or without saved edits) and any extra pages. Supports only the calls the page code makes. */
function fakeDb(data, draft, extras = []) {
  let rev = 0;
  const tables = {
    pages: [{ id: "p1", site_id: SITE, key: "home", status: "published", updated_at: "r0", data }],
    extra_pages: extras.map((e, i) => ({ id: `x${i}`, site_id: SITE, status: "published", updated_at: "r0", ...e })),
    pages_drafts: draft ? [{ page_id: "p1", data: draft }] : [],
    extra_pages_drafts: [],
  };
  const from = (table) => {
    const where = [];
    let act = null;
    const run = () => {
      const rows = tables[table].filter((r) => where.every(([k, v]) => r[k] === v));
      const isDraft = table.endsWith("_drafts");
      if (!act) return { data: structuredClone(rows.map((r) => ({ ...r, draft: tables[`${table}_drafts`]?.find((d) => d.page_id === r.id) ?? null }))), error: null };
      if (act.upsert) {
        const old = tables[table].find((r) => r.page_id === act.upsert.page_id);
        if (old) old.data = act.upsert.data;
        else tables[table].push(structuredClone(act.upsert));
        return { data: [{}], error: null };
      }
      if (act.del) tables[table] = tables[table].filter((r) => !rows.includes(r));
      else for (const r of rows) Object.assign(r, act.patch, isDraft ? {} : { updated_at: `r${++rev}` });
      return { data: rows.map(() => ({})), error: null };
    };
    const q = {
      select: () => q, update: (patch) => ((act = { patch }), q), upsert: (upsert) => ((act = { upsert }), q), delete: () => ((act = { del: true }), q),
      eq: (k, v) => (where.push([k, v]), q), then: (ok, no) => Promise.resolve(run()).then(ok, no),
    };
    return q;
  };
  const state = { get page() { return tables.pages[0]; }, get draft() { return tables.pages_drafts[0]?.data ?? null; }, tables };
  return { from, state };
}

test("apply changes the page, the owner's pick wins, and undo puts the old picture back", async () => {
  const before = gallerySite().pages[0].data;
  const db = fakeDb(structuredClone(before));
  const { action } = propose(gallerySite(), { page: "home", photo: 1 });
  const done = await core.applyAssistantActionWith(db, SITE, action, { photoSlot: 1 });
  assert.ok(done.ok, done.error);
  assert.deepEqual(gallery(db.state.page.data).images.map((i) => i.url), ["https://example.com/1.jpg", url("new")]);
  assert.deepEqual(await core.undoAssistantActionWith(db, SITE, done.undo), { ok: true });
  assert.deepEqual(db.state.page.data, before);
});

test("with saved edits waiting, changes join them instead of hiding behind them", async () => {
  const live = emptyHomeSite().pages[0].data;
  const draft = gallerySite().pages[0].data;
  const db = fakeDb(structuredClone(live), structuredClone(draft));
  const site = gallerySite();
  site.pages[0].unpublishedEdits = true;
  const { action } = propose(site, { page: "home", photo: 1 });
  assert.equal(action.pageLive, false);
  assert.equal(action.pageUnpublishedEdits, true);
  const done = await core.applyAssistantActionWith(db, SITE, action);
  assert.ok(done.ok, done.error);
  assert.equal(gallery(db.state.draft).images[0].url, url("new"));
  assert.deepEqual(db.state.page.data, live, "visitors see nothing until it is published");
  assert.notEqual(db.state.page.updated_at, "r0", "an editor left open must notice");
  assert.deepEqual(await core.undoAssistantActionWith(db, SITE, done.undo), { ok: true });
  assert.deepEqual(db.state.draft, draft);
});

test("apply refuses a photo from outside this site's own uploads", async () => {
  const { action } = propose(gallerySite(), { page: "home", photo: 1 }, [{ kind: "photo", url: "https://evil.example/x.jpg" }]);
  const r = await core.applyAssistantActionWith(fakeDb(gallerySite().pages[0].data), SITE, action);
  assert.equal(r.ok, false);
});

test("one change reaches every page that shows the item, live and draft, and undo takes it all back", async () => {
  const works = (...t) => ({ seo: { title: "", description: "" }, sections: [{ type: "use_cases", title: "Works", description: "", items: t.map((title) => ({ title, description: "" })) }] });
  const home = works("Duplex", "Clinic");
  const db = fakeDb(structuredClone(home), null, [
    { key: "work", data: works("Duplex", "Clinic", "Mall") },
    { key: "stories", data: works("Duplex") },
  ]);
  db.state.tables.extra_pages_drafts.push({ page_id: "x1", data: { ...works("Duplex"), seo: { title: "Unpublished title", description: "" } } });
  // What the assistant is shown: the site's one list of projects.
  const before = works("Duplex", "Clinic", "Mall").sections[0];
  const after = structuredClone(before);
  after.items[0].title = "Duplex, Lekki";
  const done = await core.applyAssistantActionWith(db, SITE, { type: "edit_section", page: "home", pageKind: "core", sectionIndex: 0, before, after });
  assert.ok(done.ok, done.error);
  const names = (d) => d.sections[0].items.map((i) => i.title);
  const [work, stories] = db.state.tables.extra_pages;
  assert.deepEqual(names(work.data), ["Duplex, Lekki", "Clinic", "Mall"]);
  assert.deepEqual(names(stories.data), ["Duplex, Lekki", "Clinic", "Mall"], "visitors see it");
  const waiting = db.state.tables.extra_pages_drafts[0].data;
  assert.deepEqual([names(waiting), waiting.seo.title], [["Duplex, Lekki", "Clinic", "Mall"], "Unpublished title"], "other saved edits are kept, still unpublished");
  assert.equal(stories.data.seo.title, "");
  assert.deepEqual(await core.undoAssistantActionWith(db, SITE, done.undo), { ok: true });
  assert.deepEqual(db.state.page.data, home);
  for (const d of [...db.state.tables.extra_pages, ...db.state.tables.extra_pages_drafts]) assert.deepEqual(names(d.data), ["Duplex", "Clinic", "Mall"]);
  assert.equal(db.state.tables.extra_pages_drafts[0].data.seo.title, "Unpublished title");
});

test("a change saved as an edit waiting to be published stays hidden on other pages too", async () => {
  const works = (...t) => ({ seo: { title: "", description: "" }, sections: [{ type: "faq", title: "", items: t.map((question) => ({ question, answer: "a" })) }] });
  const db = fakeDb(works("Q1"), works("Q1"), [{ key: "help", data: works("Q1") }]);
  const before = works("Q1").sections[0];
  const after = works("Q1", "Q2").sections[0];
  const done = await core.applyAssistantActionWith(db, SITE, { type: "edit_section", page: "home", pageKind: "core", sectionIndex: 0, before, after });
  assert.ok(done.ok, done.error);
  assert.equal(db.state.tables.extra_pages[0].data.sections[0].items.length, 1);
  assert.equal(db.state.tables.extra_pages_drafts[0].data.sections[0].items.length, 2);
});

test("when the banner has its own picture, the new photo replaces that one", async () => {
  const site = gallerySite();
  const at = site.pages[0].data.sections.findIndex((s) => s.type === "hero");
  site.pages[0].data.sections[at].image = { url: "https://example.com/banner.jpg", alt: "" };
  const { action } = propose(site, { page: "home", photo: 1 });
  assert.equal(action.target, "hero");
  const db = fakeDb(structuredClone(site.pages[0].data));
  const done = await core.applyAssistantActionWith(db, SITE, action);
  assert.ok(done.ok, done.error);
  assert.equal(db.state.page.data.sections[at].image.url, url("new"));
});

test("a photo for a text section goes in that section, and never over the banner's picture", () => {
  const site = (templateKey) => {
    const s = { ...fixtureSite(), templateKey };
    s.pages[0].data.sections[0].image = { url: "https://example.com/banner.jpg", alt: "" };
    s.pages[0].data.sections.splice(1, 0, { type: "richtext", title: "Our story", body: "<p>x</p>" });
    return s;
  };
  const args = { page: "home", photo: 1, section: 1, summary: "Put her photo in Our story" };
  const { action } = propose(site("t20"), args);
  assert.deepEqual([action.target, action.sectionIndex, action.slot], ["richtext", 1, null]);
  const placed = placePhoto(site("t20").pages[0].data, action);
  assert.equal(placed.sections[1].image.url, url("new"));
  assert.equal(placed.sections[0].image.url, "https://example.com/banner.jpg");
  assert.equal(propose({ ...site("t20"), pages: [{ ...site("t20").pages[0], data: placed }] }, args).action.slot, 0);

  // Where the design has no picture there, the card says what really happens, not what was asked for.
  const other = propose(site("t7"), args).action;
  assert.equal(other.target, "hero");
  assert.match(other.summary, /main picture.*no picture in the section you asked for/);
});
