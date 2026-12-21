import { test } from "node:test";
import assert from "node:assert/strict";

import { planFeatures } from "../src/lib/billing/planFeatures.ts";

import { COPY, handleEvents, linkedReply, nextStatus } from "../src/lib/whatsapp/inbound.ts";
import { hashCode } from "../src/lib/whatsapp/linkCodes.ts";
import { CAP_NOTICE, sendInboxAlerts } from "../src/lib/whatsapp/sendAlerts.ts";

const PEPPER = "pep";
const NOW = Date.parse("2026-10-13T10:00:00Z");
const ORIGIN = "https://sulvasites.sulvatech.com";
const SITE = "11111111-1111-4111-8111-111111111111";
const MSG = "22222222-2222-4222-8222-222222222222";
const ACT = "33333333-3333-4333-8333-333333333333";
const PHONE = "2348031234567";

function world() {
  const db = {
    seen: new Set(),
    conversations: new Map(),
    contacts: new Map(), // userId -> { phone, optedOut }
    codes: [], // { hash, userId, expiresAt, usedAt }
    fails: new Map(),
    members: [], // { siteId, userId, role }
    sites: new Map([[SITE, { name: "Ada Cakes", staffAlerts: false }]]),
    actions: new Map(),
    inbox: new Map([[MSG, { siteId: SITE, name: "Tunde", status: "new" }]]),
    statuses: new Map(),
    out: [],
    sent: [],
  };
  const store = {
    async claimInbound(e) {
      if (db.seen.has(e.wamid)) return false;
      db.seen.add(e.wamid);
      return true;
    },
    async touchConversation(phone, iso) {
      db.conversations.set(phone, iso);
    },
    async findContactByPhone(phone) {
      for (const [userId, c] of db.contacts) if (c.phone === phone) return { userId, optedOut: c.optedOut };
      return null;
    },
    async setOptedOut(phone, v) {
      for (const c of db.contacts.values()) if (c.phone === phone) c.optedOut = v;
    },
    async linkFailures(phone) {
      return db.fails.get(phone) ?? { count: 0, windowStart: null };
    },
    async setLinkFailures(phone, count, windowStart) {
      db.fails.set(phone, { count, windowStart });
    },
    async consumeLinkCode(hash, iso) {
      const row = db.codes.find((c) => c.hash === hash && !c.usedAt && Date.parse(c.expiresAt) > Date.parse(iso));
      if (!row) return null;
      row.usedAt = iso;
      return { userId: row.userId };
    },
    async linkPhone(userId, phone) {
      for (const [u, c] of db.contacts) if (c.phone === phone && u !== userId) db.contacts.delete(u);
      db.contacts.set(userId, { phone, optedOut: false });
    },
    async userSites(userId) {
      return db.members
        .filter((m) => m.userId === userId)
        .map((m) => ({ siteId: m.siteId, name: db.sites.get(m.siteId).name, role: m.role, staffAlerts: db.sites.get(m.siteId).staffAlerts }));
    },
    async getPendingAction(id) {
      return db.actions.get(id) ?? null;
    },
    async setPendingActionStatus(id, status) {
      db.actions.get(id).status = status;
    },
    async memberRole(userId, siteId) {
      return db.members.find((m) => m.userId === userId && m.siteId === siteId)?.role ?? null;
    },
    async markInboxReplied(siteId, id) {
      const m = db.inbox.get(id);
      if (!m || m.siteId !== siteId) return null;
      m.status = "replied";
      return { name: m.name };
    },
    async applyStatus(wamid, status, errorCode) {
      db.statuses.set(wamid, { status, errorCode });
    },
    async logOutbound(o) {
      db.out.push(o);
    },
    // AlertStore
    async siteMembers(siteId) {
      return db.members.filter((m) => m.siteId === siteId).map((m) => ({ userId: m.userId, role: m.role }));
    },
    async contactsFor(ids) {
      return ids.filter((id) => db.contacts.has(id)).map((id) => ({ userId: id, ...db.contacts.get(id) }));
    },
    async staffAlerts(siteId) {
      return db.sites.get(siteId).staffAlerts;
    },
    async countOutbound(siteId, kind) {
      return db.out.filter((o) => o.siteId === siteId && o.kind === kind).length;
    },
    async lastInboundAt(phone) {
      return db.conversations.get(phone) ?? null;
    },
    async createPendingAction(a) {
      const id = `44444444-4444-4444-8444-${String(db.actions.size).padStart(12, "0")}`;
      db.actions.set(id, { id, status: "pending", ...a });
      return id;
    },
  };
  let n = 0;
  const sendText = async (to, body) => {
    db.sent.push({ to, body });
    return { ok: true, wamid: `wamid.out${++n}` };
  };
  const sendTemplate = async (to, t) => {
    db.sent.push({ to, template: t });
    return { ok: true, wamid: `wamid.out${++n}` };
  };
  const deps = { store, sendText, mock: false, pepper: PEPPER, origin: ORIGIN, now: () => NOW };
  const alertDeps = { store, sendText, sendTemplate, mock: false, now: () => NOW };
  return { db, deps, alertDeps };
}

let wid = 0;
const text = (body, from = PHONE) => ({ type: "text", from, wamid: `wamid.in${++wid}`, text: body, timestamp: 0, profileName: null });
const button = (payload, from = PHONE) => ({ type: "button", from, wamid: `wamid.in${++wid}`, payload, timestamp: 0, profileName: null });
const lastSent = (db) => db.sent.at(-1)?.body;

test("LINK with a valid code binds the number and lists alerting sites", async () => {
  const { db, deps } = world();
  db.members.push({ siteId: SITE, userId: "u1", role: "owner" });
  db.codes.push({ hash: hashCode("482913", PEPPER), userId: "u1", expiresAt: new Date(NOW + 60_000).toISOString(), usedAt: null });
  await handleEvents([text("LINK 482913")], deps);
  assert.deepEqual(db.contacts.get("u1"), { phone: PHONE, optedOut: false });
  assert.match(lastSent(db), /Linked\. You'll get WhatsApp alerts for: Ada Cakes/);
  // Code is single use.
  await handleEvents([text("LINK 482913", "2348099999999")], deps);
  assert.equal(lastSent(db), COPY.linkInvalid);
});

test("expired or unknown codes fail without revealing anything; 5 failures lock the phone", async () => {
  const { db, deps } = world();
  db.codes.push({ hash: hashCode("111111", PEPPER), userId: "u1", expiresAt: new Date(NOW - 1).toISOString(), usedAt: null });
  await handleEvents([text("LINK 111111")], deps);
  assert.equal(lastSent(db), COPY.linkInvalid);
  for (let i = 0; i < 4; i++) await handleEvents([text("LINK 000000")], deps);
  assert.equal(db.fails.get(PHONE).count, 5);
  db.codes.push({ hash: hashCode("222222", PEPPER), userId: "u1", expiresAt: new Date(NOW + 60_000).toISOString(), usedAt: null });
  await handleEvents([text("LINK 222222")], deps);
  assert.equal(lastSent(db), COPY.linkLocked);
  assert.equal(db.contacts.size, 0);
});

test("relinking moves the phone away from its previous user", async () => {
  const { db, deps } = world();
  db.contacts.set("old", { phone: PHONE, optedOut: true });
  db.codes.push({ hash: hashCode("333333", PEPPER), userId: "u2", expiresAt: new Date(NOW + 60_000).toISOString(), usedAt: null });
  await handleEvents([text("LINK 333333")], deps);
  assert.equal(db.contacts.has("old"), false);
  assert.deepEqual(db.contacts.get("u2"), { phone: PHONE, optedOut: false });
});

test("STOP and START toggle alerts for linked numbers", async () => {
  const { db, deps } = world();
  db.contacts.set("u1", { phone: PHONE, optedOut: false });
  await handleEvents([text("stop")], deps);
  assert.equal(db.contacts.get("u1").optedOut, true);
  assert.equal(lastSent(db), COPY.stopped);
  await handleEvents([text("START")], deps);
  assert.equal(db.contacts.get("u1").optedOut, false);
});

test("free text: unknown numbers get the signup reply, linked numbers the coming-soon reply", async () => {
  const { db, deps } = world();
  await handleEvents([text("hello")], deps);
  assert.equal(lastSent(db), COPY.notLinked(ORIGIN));
  db.contacts.set("u1", { phone: PHONE, optedOut: false });
  await handleEvents([text("change my hours")], deps);
  assert.equal(lastSent(db), COPY.comingSoon(ORIGIN));
});

test("duplicate wamid (Meta retry) is ignored", async () => {
  const { db, deps } = world();
  const ev = text("hello");
  await handleEvents([ev, ev], deps);
  assert.equal(db.sent.length, 1);
});

test("chat handlers take over free text and unknown numbers when provided", async () => {
  const { db, deps } = world();
  const seen = [];
  deps.chat = {
    text: async (ev, ctx) => (seen.push(["text", ev.text, ctx.contact.userId]), true),
    unknown: async (ev) => (seen.push(["unknown", ev.from]), true),
  };
  await handleEvents([text("hi", "2348000000001")], deps);
  db.contacts.set("u1", { phone: PHONE, optedOut: false });
  await handleEvents([text("update my hours")], deps);
  assert.deepEqual(seen, [["unknown", "2348000000001"], ["text", "update my hours", "u1"]]);
  assert.equal(db.sent.length, 0);
});

function withAction(db, over = {}) {
  db.contacts.set("u1", { phone: PHONE, optedOut: false });
  db.members.push({ siteId: SITE, userId: "u1", role: "owner" });
  db.actions.set(ACT, {
    id: ACT, phone: PHONE, userId: "u1", siteId: SITE, kind: "inbox_done", payload: { inbox_message_id: MSG },
    status: "pending", expiresAt: new Date(NOW + 60_000).toISOString(), ...over,
  });
}

test("Mark done sets the inbox message to replied, then reports already done", async () => {
  const { db, deps } = world();
  withAction(db);
  await handleEvents([button(`done:${ACT}`)], deps);
  assert.equal(db.inbox.get(MSG).status, "replied");
  assert.equal(db.actions.get(ACT).status, "done");
  assert.equal(lastSent(db), "Marked done ✓ Tunde");
  await handleEvents([button(`done:${ACT}`)], deps);
  assert.equal(lastSent(db), COPY.doneAlready);
});

test("Mark done from another phone looks like an unknown button and changes nothing", async () => {
  const { db, deps } = world();
  withAction(db);
  db.contacts.set("u9", { phone: "2348000000009", optedOut: false });
  await handleEvents([button(`done:${ACT}`, "2348000000009")], deps);
  assert.equal(db.inbox.get(MSG).status, "new");
  assert.equal(lastSent(db), COPY.unknownButton);
});

test("Mark done: expired action, removed member, junk payload", async () => {
  {
    const { db, deps } = world();
    withAction(db, { expiresAt: new Date(NOW - 1).toISOString() });
    await handleEvents([button(`done:${ACT}`)], deps);
    assert.equal(db.actions.get(ACT).status, "expired");
    assert.match(lastSent(db), /expired/);
    assert.equal(db.inbox.get(MSG).status, "new");
  }
  {
    const { db, deps } = world();
    withAction(db);
    db.members.length = 0;
    await handleEvents([button(`done:${ACT}`)], deps);
    assert.equal(db.actions.get(ACT).status, "cancelled");
    assert.equal(lastSent(db), COPY.doneNoAccess);
    assert.equal(db.inbox.get(MSG).status, "new");
  }
  {
    const { db, deps } = world();
    withAction(db);
    await handleEvents([button("done:not-a-uuid")], deps);
    assert.equal(lastSent(db), COPY.unknownButton);
  }
});

test("status ordering never moves backwards; failed wins", () => {
  assert.equal(nextStatus("sent", "delivered"), "delivered");
  assert.equal(nextStatus("read", "delivered"), null);
  assert.equal(nextStatus("delivered", "failed"), "failed");
  assert.equal(nextStatus("failed", "read"), null);
  assert.equal(nextStatus(null, "sent"), "sent");
  assert.equal(nextStatus("mock", "sent"), "sent");
});

test("linked reply mentions staff sites whose alerts are off", () => {
  const msg = linkedReply([
    { siteId: "a", name: "A", role: "owner", staffAlerts: false },
    { siteId: "b", name: "B", role: "staff", staffAlerts: false },
  ]);
  assert.match(msg, /alerts for: A\./);
  assert.match(msg, /staff alerts yet for: B\./);
});

const inboxAlert = (sub = { status: "active", tier: "starter" }) => ({
  siteId: SITE,
  siteName: "Ada Cakes",
  sub,
  message: { id: MSG, kind: "enquiry", name: "Tunde", email: null, phone: "08031112222", message: "Price for 2 cakes?" },
});

test("alerts go to linked owners (and staff when enabled) with a pending action per recipient", async () => {
  const { db, alertDeps } = world();
  db.members.push({ siteId: SITE, userId: "o1", role: "owner" }, { siteId: SITE, userId: "s1", role: "staff" });
  db.contacts.set("o1", { phone: "2341", optedOut: false });
  db.contacts.set("s1", { phone: "2342", optedOut: false });
  let r = await sendInboxAlerts(inboxAlert(), alertDeps);
  assert.deepEqual(r, { sent: 1, failed: 0, capped: false, recipients: 1 });
  assert.equal(db.sent[0].to, "2341");
  assert.equal(db.sent[0].template.name, "sulva_new_enquiry");
  const [action] = db.actions.values();
  assert.equal(action.phone, "2341");
  assert.deepEqual(action.payload, { inbox_message_id: MSG });

  db.sites.get(SITE).staffAlerts = true;
  r = await sendInboxAlerts(inboxAlert(), alertDeps);
  assert.equal(r.sent, 2);
});

test("cap: at the limit nothing is sent, one notice only inside the 24h window", async () => {
  const { db, alertDeps } = world();
  db.members.push({ siteId: SITE, userId: "o1", role: "owner" });
  db.contacts.set("o1", { phone: "2341", optedOut: false });
  for (let i = 0; i < planFeatures("starter").waAlertsMonthly; i++) db.out.push({ siteId: SITE, kind: "alert" });
  db.conversations.set("2341", new Date(NOW - 60_000).toISOString());
  let r = await sendInboxAlerts(inboxAlert(), alertDeps);
  assert.equal(r.capped, true);
  assert.equal(r.sent, 0);
  assert.equal(db.sent.length, 1);
  assert.equal(db.sent[0].body, CAP_NOTICE);
  r = await sendInboxAlerts(inboxAlert(), alertDeps);
  assert.equal(db.sent.length, 1, "notice is sent once per month");

  // Commerce has room for many more.
  r = await sendInboxAlerts(inboxAlert({ status: "active", tier: "commerce" }), alertDeps);
  assert.equal(r.sent, 1);
  // Manual sites are uncapped.
  r = await sendInboxAlerts(inboxAlert({ status: "manual", tier: "starter" }), alertDeps);
  assert.equal(r.sent, 1);
});

test("cap notice is skipped (logged) outside the 24h window", async () => {
  const { db, alertDeps } = world();
  db.members.push({ siteId: SITE, userId: "o1", role: "owner" });
  db.contacts.set("o1", { phone: "2341", optedOut: false });
  for (let i = 0; i < 50; i++) db.out.push({ siteId: SITE, kind: "alert" });
  await sendInboxAlerts(inboxAlert(), alertDeps);
  assert.equal(db.sent.length, 0);
  assert.equal(db.out.at(-1).kind, "alert_cap");
  assert.equal(db.out.at(-1).result.ok, false);
});

test("opted out and unlinked members get nothing; store errors never throw", async () => {
  const { db, alertDeps } = world();
  db.members.push({ siteId: SITE, userId: "o1", role: "owner" }, { siteId: SITE, userId: "o2", role: "owner" });
  db.contacts.set("o1", { phone: "2341", optedOut: true });
  const r = await sendInboxAlerts(inboxAlert(), alertDeps);
  assert.deepEqual(r, { sent: 0, failed: 0, capped: false, recipients: 0 });

  alertDeps.store.siteMembers = async () => {
    throw new Error("db down");
  };
  const r2 = await sendInboxAlerts(inboxAlert(), alertDeps);
  assert.equal(r2.sent, 0);
});
