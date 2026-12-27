// Error alerts: they reach the owner, say what broke, repeat at most hourly and leak nothing.
import { test } from "node:test";
import assert from "node:assert/strict";

import { alertRecipient, alertsOn, buildAlert, fingerprint, redact } from "../src/lib/alerts/problem.ts";

test("customer details, keys and codes never reach an alert", () => {
  const out = redact("for ada@shop.ng key sk_live_abcdef123456 call +234 803 123 4567 Bearer abc.def token eyJhbGciOi.eyJzdWIi.sig");
  for (const secret of ["ada@shop.ng", "sk_live", "803", "abc.def", "eyJ"]) assert.ok(!out.includes(secret), `${secret}: ${out}`);
  const mail = buildAlert({ what: "Checkout", host: "ada.sulvasites.com", path: "/shop/order/x?reference=SV-123&email=a@b.co", error: new Error("boom <b>") }, new Date("2026-12-27T13:00:00Z"));
  assert.match(mail.text, /Where: ada\.sulvasites\.com\/shop\/order\/x\n/);
  assert.doesNotMatch(mail.text, /reference=|a@b\.co/);
  assert.match(mail.html, /&lt;b>/);
});

test("one fault on many sites is one alert; different faults are not merged", () => {
  const at = (id, message = "timeout") => fingerprint({ what: "Checkout", route: `/api/x/${id}`, error: new Error(`${message} after 3${id.length} ms`) });
  assert.equal(at("11111111-1111-4111-8111-111111111111"), at("22222222-2222-4222-8222-222222222222"));
  assert.notEqual(at("a"), at("a", "refused"));
});

test("database errors are readable", () => {
  const mail = buildAlert({ what: "Customer websites could not be loaded", error: { code: "42P01", message: 'relation "x" does not exist' } }, new Date());
  assert.match(mail.text, /Error: 42P01: relation "x" does not exist/);
  assert.equal(buildAlert({ what: "a\nb" }, new Date()).subject, "Sulva Sites problem: a b");
});

test("only the live site alerts, to the alert address or the sales one", () => {
  assert.equal(alertsOn({ VERCEL_ENV: "production", NODE_ENV: "production" }), true);
  assert.equal(alertsOn({ VERCEL_ENV: "preview", NODE_ENV: "production" }), false);
  assert.equal(alertsOn({ NODE_ENV: "development" }), false);
  assert.equal(alertRecipient({ ERROR_ALERT_EMAIL: " ", SALES_NOTIFY_EMAIL: "s@x.co" }), "s@x.co");
  assert.equal(alertRecipient({ ERROR_ALERT_EMAIL: "e@x.co", SALES_NOTIFY_EMAIL: "s@x.co" }), "e@x.co");
  assert.equal(alertRecipient({}), null);
});
