import { test } from "node:test";
import assert from "node:assert/strict";

import { hashCode } from "../src/lib/whatsapp/linkCodes.ts";
import { MAX_BAD_ANSWERS, ONBOARD_COPY, handleOnboardButton, handleUnknown, isOnboardButton } from "../src/lib/whatsapp/onboarding.ts";

const PHONE = "2348031234567";
const NOW = Date.parse("2026-10-13T10:00:00Z");
const SITE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function world() {
  const st = { sent: [], state: null, emails: [], built: [], published: [], handoffs: [], emailOk: true, buildResult: null, now: NOW };
  const deps = {
    now: () => st.now,
    origin: "https://x.test",
    pepper: "pep",
    async sendText(to, body, kind) { st.sent.push({ to, body, kind }); return { ok: true, wamid: "w" }; },
    async sendButtons(to, body, buttons, kind) { st.sent.push({ to, body, buttons, kind }); return { ok: true, wamid: "w" }; },
    async loadState() { return st.state ? structuredClone(st.state) : null; },
    async saveState(_p, s) { st.state = s ? structuredClone(s) : null; },
    newCode: () => "123456",
    async sendEmailCode(email, code) { st.emails.push([email, code]); return st.emailOk; },
    async buildSite(i) {
      st.built.push(i);
      return st.buildResult ?? {
        ok: true,
        site: { siteId: SITE, slug: "ada-cakes", templateKey: "t9", templateName: "Bistro", siteUrl: "https://ada-cakes.x.test", designUrl: "https://x.test/templates/t9", usedAi: true },
      };
    },
    async publishSite(phone, siteId) { st.published.push([phone, siteId]); return { ok: true, siteUrl: "https://ada-cakes.x.test" }; },
    async handoff(phone, reason, note) { st.handoffs.push({ phone, reason, note }); },
    loginHelp: (email) => `Set a password for ${email}`,
  };
  return { st, deps };
}

const text = (t) => ({ type: "text", from: PHONE, wamid: "w", text: t, timestamp: 0, profileName: null });
const button = (p) => ({ type: "button", from: PHONE, wamid: "w", payload: p, timestamp: 0, profileName: null });
const last = (st) => st.sent.at(-1);

async function answerAll(st, deps) {
  await handleUnknown(text("hi"), deps);
  await handleOnboardButton(button("onb:start"), deps);
  await handleUnknown(text("Ada Cakes"), deps);
  await handleUnknown(text("Custom cakes and small chops"), deps);
  await handleUnknown(text("Lagos"), deps);
  await handleOnboardButton(button("onb:sell:yes"), deps);
  assert.match(last(st).body, /with the price/);
  await handleUnknown(text("Chocolate cake 15k\nMeat pie 1,500"), deps);
  await handleUnknown(text("Small chops"), deps);
  assert.match(last(st).body, /Chocolate cake: ₦15,000\n• Meat pie: ₦1,500\n• Small chops: no price/);
  await handleOnboardButton(button("onb:offer:done"), deps);
  await handleUnknown(text("Ada@Example.com"), deps);
}

test("the full conversation: questions, email code, draft build, publish", async () => {
  const { st, deps } = world();
  await handleUnknown(text("hi"), deps);
  assert.equal(last(st).body, ONBOARD_COPY.welcome);
  assert.deepEqual(last(st).buttons.map((b) => b.id), ["onb:start", "onb:account", "onb:agent"]);

  await answerAll(st, deps);
  assert.deepEqual(st.emails, [["ada@example.com", "123456"]]);
  assert.equal(st.state.step, "email_code");
  assert.equal(st.state.codeHash, hashCode("123456", "pep"));
  assert.equal(st.state.businessName, "Ada Cakes");
  assert.equal(st.state.sellOnline, true);

  await handleUnknown(text("123 456"), deps);
  assert.equal(st.built.length, 1);
  assert.deepEqual(st.built[0], { phone: PHONE, email: "ada@example.com", businessName: "Ada Cakes", whatTheyDo: "Custom cakes and small chops", city: "Lagos", sellOnline: true, offer: "Chocolate cake 15k\nMeat pie 1,500\nSmall chops" });
  const review = last(st);
  assert.equal(review.kind, "onboard_review");
  assert.match(review.body, /Bistro/);
  assert.deepEqual(review.buttons.map((b) => b.id), [`onb:publish:${SITE}`, "onb:change"]);
  assert.equal(st.state.step, "review");
  assert.equal(st.state.codeHash, undefined, "the code hash is dropped once used");

  await handleOnboardButton(button(`onb:publish:${SITE}`), deps);
  assert.deepEqual(st.published, [[PHONE, SITE]]);
  assert.match(last(st).body, /You're live: https:\/\/ada-cakes\.x\.test/);
  assert.match(last(st).body, /Set a password for ada@example.com/);
  assert.equal(st.state.step, "done");
});

test("typing instead of tapping still starts; Yes/No can be typed", async () => {
  const { st, deps } = world();
  await handleUnknown(text("hello"), deps);
  await handleUnknown(text("I want a website"), deps);
  assert.equal(last(st).body, ONBOARD_COPY.askName);
  await handleUnknown(text("Ada Cakes"), deps);
  await handleUnknown(text("Cakes"), deps);
  await handleUnknown(text("Ibadan"), deps);
  await handleUnknown(text("no"), deps);
  assert.equal(st.state.sellOnline, false);
  await handleUnknown(text("skip"), deps);
  assert.equal(st.state.offer, undefined);
  assert.equal(last(st).body, ONBOARD_COPY.askEmail);
});

test("bad answers re-ask, then hand over to a person", async () => {
  const { st, deps } = world();
  await handleUnknown(text("hi"), deps);
  await handleOnboardButton(button("onb:start"), deps);
  await handleUnknown(text("Ada"), deps);
  await handleUnknown(text("Cakes"), deps);
  await handleUnknown(text("Lagos"), deps);
  await handleUnknown(text("maybe"), deps);
  assert.equal(last(st).body, ONBOARD_COPY.badSell);
  for (let i = 1; i < MAX_BAD_ANSWERS; i++) await handleUnknown(text("hmm"), deps);
  assert.equal(st.handoffs.length, 1);
  assert.equal(st.handoffs[0].reason, "confused");
  assert.equal(last(st).body, ONBOARD_COPY.tooManyBad);
});

test("email checks: format, disposable inbox, CHANGE, wrong and expired codes", async () => {
  const { st, deps } = world();
  await handleUnknown(text("hi"), deps);
  await handleOnboardButton(button("onb:start"), deps);
  await handleUnknown(text("Ada"), deps);
  await handleUnknown(text("Cakes"), deps);
  await handleUnknown(text("Lagos"), deps);
  await handleOnboardButton(button("onb:sell:no"), deps);
  await handleOnboardButton(button("onb:offer:skip"), deps);
  await handleUnknown(text("not-an-email"), deps);
  assert.equal(last(st).body, ONBOARD_COPY.badEmail);
  await handleUnknown(text("x@mailinator.com"), deps);
  assert.equal(last(st).body, ONBOARD_COPY.disposableEmail);
  await handleUnknown(text("ada@example.com"), deps);
  await handleUnknown(text("CHANGE"), deps);
  assert.equal(st.state.step, "email");
  await handleUnknown(text("ada2@example.com"), deps);
  await handleUnknown(text("000000"), deps);
  assert.equal(last(st).body, ONBOARD_COPY.codeWrong);
  st.now = NOW + 16 * 60_000;
  await handleUnknown(text("123456"), deps);
  assert.equal(st.emails.length, 3, "an expired code sends a fresh one");
  assert.equal(st.built.length, 0);
});

test("five wrong codes lock and hand over", async () => {
  const { st, deps } = world();
  await answerAll(st, deps);
  for (let i = 0; i < 5; i++) await handleUnknown(text("999999"), deps);
  assert.equal(st.handoffs.length, 1);
  assert.equal(last(st).body, ONBOARD_COPY.codeLocked);
  assert.equal(st.built.length, 0);
});

test("email send failure and build failure hand over to a person", async () => {
  {
    const { st, deps } = world();
    st.emailOk = false;
    await answerAll(st, deps);
    assert.equal(st.handoffs.length, 1);
    assert.equal(last(st).body, ONBOARD_COPY.emailFailed);
  }
  {
    const { st, deps } = world();
    st.buildResult = { ok: false, error: "This email has already used its free trial." };
    await answerAll(st, deps);
    await handleUnknown(text("123456"), deps);
    assert.equal(st.handoffs.length, 1);
    assert.match(last(st).body, /already used its free trial/);
  }
});

test("agent, account, cancel", async () => {
  const { st, deps } = world();
  await handleUnknown(text("agent"), deps);
  assert.equal(st.handoffs[0].reason, "requested");
  await handleOnboardButton(button("onb:account"), deps);
  assert.match(last(st).body, /Link WhatsApp/);
  await handleOnboardButton(button("onb:start"), deps);
  await handleUnknown(text("cancel"), deps);
  assert.equal(st.state, null);
  assert.ok(isOnboardButton("onb:publish:x"));
  assert.ok(!isOnboardButton("approve:x"));
});
