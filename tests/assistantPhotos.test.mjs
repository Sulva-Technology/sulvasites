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

/** One home page, with or without saved edits. Supports only the calls the page editor code makes. */
function fakeDb(data, draft) {
  const state = { page: { id: "p1", site_id: SITE, key: "home", status: "published", updated_at: "r0", data }, draft: draft ?? null };
  let rev = 0;
  const from = (table) => {
    const where = [];
    let patch = null;
    const run = () => {
      const isDraft = table === "pages_drafts";
      const row = isDraft ? state.draft && { page_id: "p1", data: state.draft } : state.page;
      const hit = row && where.every(([k, v]) => row[k] === v);
      if (!patch) return { data: hit ? structuredClone({ ...row, draft: state.draft ? { data: state.draft } : null }) : null, error: null };
      if (hit && isDraft) state.draft = patch.data;
      else if (hit) Object.assign(state.page, patch, { updated_at: `r${++rev}` });
      return { data: hit ? [{}] : [], error: null };
    };
    const q = {
      select: () => q, update: (p) => ((patch = p), q), eq: (k, v) => (where.push([k, v]), q),
      maybeSingle: async () => run(), then: (ok, no) => Promise.resolve(run()).then(ok, no),
    };
    return q;
  };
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
