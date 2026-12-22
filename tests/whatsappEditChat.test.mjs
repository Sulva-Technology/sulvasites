import { test } from "node:test";
import assert from "node:assert/strict";

import { EDIT_COPY, goesLive, handleOwnerButton, handleOwnerMedia, handleOwnerText, pushHistory, whereLabel } from "../src/lib/whatsapp/editChat.ts";

const PHONE = "2348031234567";
const NOW = Date.parse("2026-10-13T10:00:00Z");
const SITE_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SITE_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const editAction = (over = {}) => ({
  id: "x1", type: "edit_section", summary: "Change opening hours to 9am to 6pm", page: "home", pageKind: "core", pageLabel: "Home", pageLive: true,
  sectionIndex: 0, before: { type: "richtext" }, after: { type: "richtext" }, ...over,
});

function world({ sites = [{ siteId: SITE_A, name: "Ada Cakes", role: "owner", staffAlerts: false }], result } = {}) {
  const st = {
    sent: [],
    convo: { siteId: null, state: {} },
    actions: new Map(),
    applied: [],
    undone: [],
    usage: [],
    turns: [],
    roles: new Map(sites.map((s) => [`u1:${s.siteId}`, s.role])),
    quotaOk: true,
    burstOk: true,
    applyResult: null,
    undoResult: { ok: true },
  };
  let n = 0;
  const deps = {
    now: () => NOW,
    origin: "https://x.test",
    async sendText(to, body, kind) { st.sent.push({ to, body, kind }); return { ok: true, wamid: "w" }; },
    async sendButtons(to, body, buttons, kind) { st.sent.push({ to, body, buttons, kind }); return { ok: true, wamid: "w" }; },
    async sendList(to, body, button, rows, kind) { st.sent.push({ to, body, rows, kind }); return { ok: true, wamid: "w" }; },
    async getConversation() { return structuredClone(st.convo); },
    async saveConversation(_p, c) { st.convo = structuredClone(c); },
    async createAction(a) {
      const id = `cccccccc-cccc-4ccc-8ccc-${String(++n).padStart(12, "0")}`;
      st.actions.set(id, { id, status: "pending", ...a });
      return id;
    },
    async getAction(id) { return st.actions.get(id) ?? null; },
    async transitionAction(id, from, to, payload) {
      const a = st.actions.get(id);
      if (!a || a.status !== from) return false;
      a.status = to;
      if (payload) a.payload = payload;
      return true;
    },
    async lastApplied() { return [...st.actions.values()].reverse().find((a) => a.status === "done") ?? null; },
    async memberRole(userId, siteId) { return st.roles.get(`${userId}:${siteId}`) ?? null; },
    async quota() { return st.quotaOk ? { ok: true } : { ok: false, message: "quota used" }; },
    async runTurn(i) { st.turns.push(i); return result ?? { reply: "Here's what I'd change.", actions: [editAction()] }; },
    async recordUsage(siteId, userId) { st.usage.push([siteId, userId]); },
    async apply(siteId, action) { st.applied.push([siteId, action.id]); return st.applyResult ?? { ok: true, key: "home", undo: { kind: "page", table: "pages", id: "p1", prev: {}, written: {} } }; },
    async undo(siteId, undo) { st.undone.push([siteId, undo.kind]); return st.undoResult; },
    async storeImage(siteId) { return { url: `https://store.test/${siteId}/assistant/wa-1.jpg` }; },
    async transcribe() { return { text: "change my hours to nine to six" }; },
    allowBurst: () => st.burstOk,
  };
  const ctx = { phone: PHONE, contact: { userId: "u1", optedOut: false }, sites };
  return { st, deps, ctx };
}

const text = (t) => ({ type: "text", from: PHONE, wamid: "w1", text: t, timestamp: 0, profileName: null });
const button = (p) => ({ type: "button", from: PHONE, wamid: "w2", payload: p, timestamp: 0, profileName: null });

test("a request runs the assistant and sends an Approve / Skip card per proposal", async () => {
  const { st, deps, ctx } = world();
  await handleOwnerText(text("change my hours to 9 to 6"), ctx, deps);
  assert.equal(st.turns.length, 1);
  assert.deepEqual(st.turns[0].messages, [{ role: "user", content: "change my hours to 9 to 6" }]);
  assert.equal(st.usage.length, 1);
  assert.equal(st.sent[0].body, "Here's what I'd change.");
  const card = st.sent[1];
  assert.equal(card.kind, "approval");
  assert.match(card.body, /Home, live/);
  assert.deepEqual(card.buttons.map((b) => b.title), ["Approve", "Skip"]);
  assert.equal(st.applied.length, 0, "nothing is applied before Approve");
  assert.equal(st.convo.siteId, SITE_A);
  assert.equal(st.convo.state.history.length, 2);
});

test("Approve applies once, offers Undo; a second tap does nothing", async () => {
  const { st, deps, ctx } = world();
  await handleOwnerText(text("change hours"), ctx, deps);
  const approveId = st.sent[1].buttons[0].id;
  await handleOwnerButton(button(approveId), ctx, deps);
  assert.equal(st.applied.length, 1);
  const done = st.sent.at(-1);
  assert.equal(done.kind, "applied");
  assert.match(done.body, /live on your site/);
  assert.equal(done.buttons[0].title, "Undo");
  await handleOwnerButton(button(approveId), ctx, deps);
  assert.equal(st.applied.length, 1);
  assert.equal(st.sent.at(-1).body, EDIT_COPY.alreadyApplied);

  // Undo, then undo again.
  await handleOwnerButton(button(done.buttons[0].id), ctx, deps);
  assert.deepEqual(st.undone, [[SITE_A, "page"]]);
  assert.equal(st.sent.at(-1).body, EDIT_COPY.undone);
  await handleOwnerButton(button(done.buttons[0].id), ctx, deps);
  assert.equal(st.undone.length, 1);
});

test("Skip cancels without applying", async () => {
  const { st, deps, ctx } = world();
  await handleOwnerText(text("change hours"), ctx, deps);
  await handleOwnerButton(button(st.sent[1].buttons[1].id), ctx, deps);
  assert.equal(st.applied.length, 0);
  assert.equal(st.sent.at(-1).body, EDIT_COPY.skipped);
  await handleOwnerButton(button(st.sent[1].buttons[0].id), ctx, deps);
  assert.equal(st.applied.length, 0, "a skipped proposal cannot be approved later");
});

test("a failed apply reports the reason and can be retried", async () => {
  const { st, deps, ctx } = world();
  await handleOwnerText(text("change hours"), ctx, deps);
  st.applyResult = { ok: false, error: "This part of the page changed" };
  const id = st.sent[1].buttons[0].id;
  await handleOwnerButton(button(id), ctx, deps);
  assert.match(st.sent.at(-1).body, /couldn't make that change: This part/);
  st.applyResult = null;
  await handleOwnerButton(button(id), ctx, deps);
  assert.equal(st.sent.at(-1).kind, "applied");
});

test("approval is refused after the owner loses access, and from another phone", async () => {
  const { st, deps, ctx } = world();
  await handleOwnerText(text("change hours"), ctx, deps);
  const id = st.sent[1].buttons[0].id;
  await handleOwnerButton(button(id), { ...ctx, phone: "2348000000000" }, deps);
  assert.equal(st.sent.at(-1).body, EDIT_COPY.expired);
  st.roles.set(`u1:${SITE_A}`, "staff");
  await handleOwnerButton(button(id), ctx, deps);
  assert.equal(st.sent.at(-1).body, EDIT_COPY.noAccess);
  assert.equal(st.applied.length, 0);
});

test("expired proposals cannot be approved", async () => {
  const { st, deps, ctx } = world();
  await handleOwnerText(text("change hours"), ctx, deps);
  const [action] = st.actions.values();
  action.expiresAt = new Date(NOW - 1).toISOString();
  await handleOwnerButton(button(`approve:${action.id}`), ctx, deps);
  assert.equal(st.sent.at(-1).body, EDIT_COPY.expired);
  assert.equal(action.status, "expired");
});

test("staff and site-less users are refused; quota and burst limits stop the turn", async () => {
  {
    const { st, deps, ctx } = world({ sites: [{ siteId: SITE_A, name: "A", role: "staff", staffAlerts: true }] });
    await handleOwnerText(text("change hours"), ctx, deps);
    assert.equal(st.sent[0].body, EDIT_COPY.staffOnly);
    assert.equal(st.turns.length, 0);
  }
  {
    const { st, deps, ctx } = world();
    st.quotaOk = false;
    await handleOwnerText(text("change hours"), ctx, deps);
    assert.equal(st.sent[0].body, "quota used");
    assert.equal(st.turns.length, 0);
  }
  {
    const { st, deps, ctx } = world();
    st.burstOk = false;
    await handleOwnerText(text("change hours"), ctx, deps);
    assert.equal(st.sent[0].body, EDIT_COPY.slowDown);
  }
});

test("owners of several sites pick one first; the waiting message then runs", async () => {
  const sites = [
    { siteId: SITE_A, name: "Ada Cakes", role: "owner", staffAlerts: false },
    { siteId: SITE_B, name: "Ada Catering", role: "owner", staffAlerts: false },
  ];
  const { st, deps, ctx } = world({ sites });
  await handleOwnerText(text("add a FAQ"), ctx, deps);
  assert.equal(st.sent[0].kind, "site_picker");
  assert.equal(st.turns.length, 0);
  assert.equal(st.convo.state.pending.text, "add a FAQ");
  await handleOwnerButton(button(`site:${SITE_B}`), ctx, deps);
  assert.equal(st.convo.siteId, SITE_B);
  assert.equal(st.turns.length, 1);
  assert.equal(st.turns[0].siteId, SITE_B);
  // A site the user doesn't own is refused.
  await handleOwnerButton(button("site:dddddddd-dddd-4ddd-8ddd-dddddddddddd"), ctx, deps);
  assert.equal(st.sent.at(-1).body, EDIT_COPY.noAccess);
});

test("UNDO command reverses the latest applied change", async () => {
  const { st, deps, ctx } = world();
  await handleOwnerText(text("UNDO"), ctx, deps);
  assert.equal(st.sent.at(-1).body, EDIT_COPY.nothingToUndo);
  await handleOwnerText(text("change hours"), ctx, deps);
  await handleOwnerButton(button(st.sent.at(-1).buttons[0].id), ctx, deps);
  await handleOwnerText(text("undo"), ctx, deps);
  assert.equal(st.undone.length, 1);
});

test("HELP, NEW and an AI failure", async () => {
  const { st, deps, ctx } = world();
  await handleOwnerText(text("help"), ctx, deps);
  assert.equal(st.sent[0].body, EDIT_COPY.help);
  st.convo = { siteId: SITE_A, state: { history: [{ role: "user", content: "x" }] } };
  await handleOwnerText(text("NEW"), ctx, deps);
  assert.deepEqual(st.convo.state.history, []);
  deps.runTurn = async () => { throw new Error("boom"); };
  await handleOwnerText(text("change hours"), ctx, deps);
  assert.equal(st.sent.at(-1).body, EDIT_COPY.aiDown);
});

test("voice notes are transcribed, echoed and run; photos become attachments", async () => {
  const { st, deps, ctx } = world();
  await handleOwnerMedia({ type: "audio", from: PHONE, wamid: "a", mediaId: "m", mime: "audio/ogg", caption: null, timestamp: 0, profileName: null }, ctx, deps);
  assert.match(st.sent[0].body, /I heard: "change my hours/);
  assert.equal(st.turns[0].messages.at(-1).content, "change my hours to nine to six");

  await handleOwnerMedia({ type: "image", from: PHONE, wamid: "b", mediaId: "m2", mime: "image/jpeg", caption: "add this cake to the gallery", timestamp: 0, profileName: null }, ctx, deps);
  const turn = st.turns.at(-1);
  assert.equal(turn.messages.at(-1).content, "add this cake to the gallery");
  assert.deepEqual(turn.attachments, [{ kind: "photo", url: `https://store.test/${SITE_A}/assistant/wa-1.jpg`, name: "whatsapp-photo" }]);

  deps.transcribe = async () => ({ error: "nope" });
  await handleOwnerMedia({ type: "audio", from: PHONE, wamid: "c", mediaId: "m3", mime: "audio/ogg", caption: null, timestamp: 0, profileName: null }, ctx, deps);
  assert.equal(st.sent.at(-1).body, EDIT_COPY.voiceFailed);
});

test("a photo stays with the owner's answer to a question, until a change is proposed or the site switches", async () => {
  const image = { type: "image", from: PHONE, wamid: "b", mediaId: "m2", mime: "image/jpeg", caption: "use this", timestamp: 0, profileName: null };
  const { st, deps, ctx } = world({ result: { reply: "Which page?", actions: [] } });
  await handleOwnerMedia(image, ctx, deps);
  await handleOwnerText(text("the home page"), ctx, deps);
  assert.equal(st.turns.length, 2);
  assert.deepEqual(st.turns[1].attachments, st.turns[0].attachments);

  const done = world();
  await handleOwnerMedia(image, done.ctx, done.deps);
  await handleOwnerText(text("change my hours"), done.ctx, done.deps);
  assert.deepEqual(done.st.turns[1].attachments, []);
});

test("history keeps the last turns and always starts with the owner", () => {
  let h = [];
  for (let i = 0; i < 10; i++) {
    h = pushHistory(h, { role: "user", content: `u${i}` });
    h = pushHistory(h, { role: "assistant", content: `a${i}` });
  }
  assert.equal(h.length, 8);
  assert.equal(h[0].role, "user");
  assert.equal(h.at(-1).content, "a9");
});

test("labels: where an edit lands and whether it goes live", () => {
  assert.equal(whereLabel(editAction()), "Home, live");
  assert.equal(whereLabel(editAction({ pageLive: false })), "Home, draft");
  assert.equal(whereLabel({ type: "add_page" }), "new page, draft");
  assert.equal(goesLive({ type: "add_blog_post", post: { publish: false } }), false);
  assert.equal(goesLive({ type: "update_profile" }), true);
});
