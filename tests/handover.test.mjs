import assert from "node:assert/strict";
import test from "node:test";

import { buildHandoverEmail, offerText, parseHandover, sitePhoto } from "../src/lib/handover/core.ts";

test("parseHandover tidies the email and accepts both ways to pay", () => {
  assert.deepEqual(parseHandover({ email: "  Ada@Example.com ", tier: "business", billing: "trial" }), {
    ok: true, value: { email: "ada@example.com", tier: "business", billing: "trial" },
  });
  assert.equal(parseHandover({ email: "ada@example.com", tier: "starter", billing: "managed" }).ok, true);
});

test("parseHandover refuses a bad email, plan or way to pay", () => {
  for (const bad of [null, "x", {}, { email: "nope", tier: "business", billing: "trial" },
    { email: "ada@example.com", tier: "gold", billing: "trial" }, { email: "ada@example.com", tier: "business", billing: "free" }]) {
    assert.equal(parseHandover(bad).ok, false);
  }
});

test("the offer names the price only when the client pays online", () => {
  assert.match(offerText("business", "trial", false), /7 days are free.*Business plan is ₦[\d,]+ a month/);
  assert.doesNotMatch(offerText("business", "managed", false), /₦|trial/);
});

test("the email escapes the business name and carries the link in both versions", () => {
  const mail = buildHandoverEmail({
    businessName: "Ada <b>&\r\nSons", siteUrl: "https://ada.example.com", imageUrl: "https://example.com/og?slug=ada",
    claimUrl: "https://example.com/signup/claim#abc", email: "ada@example.com", offer: "Free.", expiresAt: "2027-01-10T12:00:00Z",
  });
  assert.equal(mail.subject, "The website for Ada <b>& Sons is ready");
  assert.doesNotMatch(mail.html, /<b>/);
  for (const body of [mail.html, mail.text]) {
    assert.match(body, /https:\/\/example\.com\/signup\/claim#abc/);
    assert.match(body, /10 January 2027/);
  }
});

test("the email shows the site's own photo: banner first, then gallery, never a video or a broken entry", () => {
  const gallery = { type: "gallery", images: [{ url: "https://x.co/a.mp4" }, { url: "https://x.co/b.jpg" }] };
  assert.equal(sitePhoto({ sections: [{ type: "hero", image: { url: "https://x.co/hero.jpg" } }, gallery] }), "https://x.co/hero.jpg");
  assert.equal(sitePhoto({ sections: [null, { type: "hero" }, gallery] }), "https://x.co/b.jpg");
  for (const none of [null, {}, { sections: "x" }, { sections: [{ type: "hero", image: { url: "/local.jpg" } }] }]) assert.equal(sitePhoto(none), null);
});
