import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

import { maskPhone, normalisePhone } from "../src/lib/whatsapp/phone.ts";
import { verifySignature, webhookGate } from "../src/lib/whatsapp/signature.ts";
import { parseWebhook } from "../src/lib/whatsapp/webhookPayload.ts";
import { generateCode, hashCode, linkDeepLink, parseLinkCommand, LINK_CODE_TTL_MS } from "../src/lib/whatsapp/linkCodes.ts";
import { alertCapFor, buildAlertTemplate, monthStartLagos, selectRecipients, snippet } from "../src/lib/whatsapp/alerts.ts";

test("phone: Nigerian local, +234, spaces and dashes normalise to E.164 digits", () => {
  assert.equal(normalisePhone("08031234567"), "2348031234567");
  assert.equal(normalisePhone("+234 803 123 4567"), "2348031234567");
  assert.equal(normalisePhone("234-803-123-4567"), "2348031234567");
  assert.equal(normalisePhone("(0803) 123 4567"), "2348031234567");
  assert.equal(normalisePhone("+44 7700 900123"), "447700900123");
  assert.equal(normalisePhone("2348031234567"), "2348031234567");
});

test("phone: rejects junk and wrong lengths", () => {
  assert.equal(normalisePhone(""), null);
  assert.equal(normalisePhone("abc"), null);
  assert.equal(normalisePhone("1234"), null);
  assert.equal(normalisePhone("+1234567890123456"), null);
  assert.equal(normalisePhone(null), null);
  assert.equal(normalisePhone("0803 123 456x"), null);
});

test("phone: mask keeps country, prefix and last four", () => {
  assert.equal(maskPhone("2348031234567"), "+234 803 *** 4567");
  assert.equal(maskPhone("447700900123"), "+447 *** 0123");
});

test("signature: valid HMAC passes, tampering or wrong secret fails", () => {
  const body = '{"object":"whatsapp_business_account"}';
  const sig = "sha256=" + createHmac("sha256", "s3cret").update(body).digest("hex");
  assert.equal(verifySignature(body, sig, "s3cret"), true);
  assert.equal(verifySignature(body + " ", sig, "s3cret"), false);
  assert.equal(verifySignature(body, sig, "other"), false);
  assert.equal(verifySignature(body, null, "s3cret"), false);
  assert.equal(verifySignature(body, "sha256=zz", "s3cret"), false);
  assert.equal(verifySignature(body, sig, ""), false);
});

const envelope = (value) => ({ object: "whatsapp_business_account", entry: [{ id: "WABA", changes: [{ field: "messages", value }] }] });

test("webhook: text, quick-reply button, interactive reply, status, unsupported", () => {
  const events = parseWebhook(
    envelope({
      messaging_product: "whatsapp",
      contacts: [{ profile: { name: "Ada" }, wa_id: "2348031234567" }],
      messages: [
        { from: "2348031234567", id: "wamid.T1", timestamp: "1700000000", type: "text", text: { body: " LINK 123456 " } },
        { from: "2348031234567", id: "wamid.B1", timestamp: "1700000001", type: "button", button: { payload: "done:abc", text: "Mark done" } },
        { from: "2348031234567", id: "wamid.I1", timestamp: "1700000002", type: "interactive", interactive: { type: "button_reply", button_reply: { id: "approve:x", title: "Approve" } } },
        { from: "2348031234567", id: "wamid.L1", timestamp: "1700000003", type: "interactive", interactive: { type: "list_reply", list_reply: { id: "site:9", title: "Shop" } } },
        { from: "2348031234567", id: "wamid.IMG", timestamp: "1700000004", type: "image", image: { id: "MEDIA1", mime_type: "image/jpeg", caption: "new cake" } },
        { from: "2348031234567", id: "wamid.AUD", timestamp: "1700000005", type: "audio", audio: { id: "MEDIA2", mime_type: "audio/ogg; codecs=opus", voice: true } },
        { from: "2348031234567", id: "wamid.S1", timestamp: "1700000006", type: "sticker", sticker: { id: "M3" } },
      ],
    }),
  );
  assert.deepEqual(events[0], { type: "text", from: "2348031234567", wamid: "wamid.T1", text: "LINK 123456", timestamp: 1700000000, profileName: "Ada" });
  assert.deepEqual(events[1], { type: "button", from: "2348031234567", wamid: "wamid.B1", payload: "done:abc", timestamp: 1700000001, profileName: "Ada" });
  assert.equal(events[2].type, "button");
  assert.equal(events[2].payload, "approve:x");
  assert.equal(events[3].type, "button");
  assert.equal(events[3].payload, "site:9");
  assert.deepEqual(
    { type: events[4].type, mediaId: events[4].mediaId, mime: events[4].mime, caption: events[4].caption },
    { type: "image", mediaId: "MEDIA1", mime: "image/jpeg", caption: "new cake" },
  );
  assert.deepEqual({ type: events[5].type, mediaId: events[5].mediaId }, { type: "audio", mediaId: "MEDIA2" });
  assert.equal(events[6].type, "unsupported");

  const statuses = parseWebhook(
    envelope({
      statuses: [
        { id: "wamid.O1", status: "delivered", timestamp: "1700000010", recipient_id: "2348031234567" },
        { id: "wamid.O2", status: "failed", timestamp: "1700000011", recipient_id: "2348031234567", errors: [{ code: 131047, title: "Re-engagement message" }] },
      ],
    }),
  );
  assert.deepEqual(statuses[0], { type: "status", wamid: "wamid.O1", status: "delivered", errorCode: null, timestamp: 1700000010 });
  assert.deepEqual(statuses[1], { type: "status", wamid: "wamid.O2", status: "failed", errorCode: "131047", timestamp: 1700000011 });
});

test("webhook: garbage input yields no events", () => {
  assert.deepEqual(parseWebhook(null), []);
  assert.deepEqual(parseWebhook({ object: "page" }), []);
  assert.deepEqual(parseWebhook({ object: "whatsapp_business_account", entry: "x" }), []);
  assert.deepEqual(parseWebhook(envelope({ messages: [{ type: "text" }] })), []);
});

test("link codes: six digits, peppered hash, deep link, command parse", () => {
  for (let i = 0; i < 50; i++) assert.match(generateCode(), /^[0-9]{6}$/);
  assert.notEqual(hashCode("123456", "a"), hashCode("123456", "b"));
  assert.equal(hashCode("123456", "a"), hashCode("123456", "a"));
  assert.equal(linkDeepLink("2348000000000", "482913"), "https://wa.me/2348000000000?text=LINK%20482913");
  assert.equal(parseLinkCommand("LINK 482913"), "482913");
  assert.equal(parseLinkCommand("  link   482913 "), "482913");
  assert.equal(parseLinkCommand("Link:482913"), "482913");
  assert.equal(parseLinkCommand("482913"), null, "bare digits are onboarding email codes");
  assert.equal(parseLinkCommand("LINK 48291"), null);
  assert.equal(parseLinkCommand("hello"), null);
  assert.equal(parseLinkCommand("my number is 4829131"), null);
  assert.equal(LINK_CODE_TTL_MS, 15 * 60_000);
});

test("alert cap follows the plan; unlimited sites have none", () => {
  assert.equal(alertCapFor({ status: "active", tier: "starter" }), 15);
  assert.equal(alertCapFor({ status: "trialing", tier: "business" }), 40);
  assert.equal(alertCapFor({ status: "active", tier: "commerce" }), 50);
  assert.equal(alertCapFor({ status: "manual", tier: "starter" }), null);
  assert.equal(alertCapFor(null), null);
});

test("month start is midnight Lagos (UTC+1) on the 1st", () => {
  assert.equal(monthStartLagos(Date.parse("2026-10-13T12:00:00Z")).toISOString(), "2026-09-30T23:00:00.000Z");
  // 23:30 UTC on 31 Oct is already 1 Nov in Lagos.
  assert.equal(monthStartLagos(Date.parse("2026-10-31T23:30:00Z")).toISOString(), "2026-10-31T23:00:00.000Z");
});

test("recipients: owners always, staff only when enabled, opted out and unlinked skipped", () => {
  const members = [
    { userId: "o1", role: "owner" },
    { userId: "o2", role: "owner" },
    { userId: "s1", role: "staff" },
    { userId: "s2", role: "staff" },
  ];
  const contacts = [
    { userId: "o1", phone: "2341", optedOut: false },
    { userId: "o2", phone: "2342", optedOut: true },
    { userId: "s1", phone: "2343", optedOut: false },
  ];
  assert.deepEqual(selectRecipients(members, contacts, false), [{ userId: "o1", phone: "2341", role: "owner" }]);
  assert.deepEqual(selectRecipients(members, contacts, true), [
    { userId: "o1", phone: "2341", role: "owner" },
    { userId: "s1", phone: "2343", role: "staff" },
  ]);
});

test("snippet collapses whitespace, truncates, never empty", () => {
  assert.equal(snippet("hi\n\nthere\t you"), "hi there you");
  assert.equal(snippet(""), "(no message)");
  assert.equal(snippet("  "), "(no message)");
  const long = "a".repeat(300);
  assert.equal(snippet(long).length, 200);
  assert.ok(snippet(long).endsWith("…"));
});

test("alert template: phone variant uses wa.me suffix, email variant uses inbox", () => {
  const withPhone = buildAlertTemplate({
    kind: "booking", siteName: "Ada Cakes", visitorName: "Tunde", message: "Saturday 2pm?", phone: "0803 123 4567", email: null,
    actionId: "act-1", siteId: "site-1",
  });
  assert.equal(withPhone.name, "sulva_new_booking");
  assert.equal(withPhone.language, "en");
  const body = withPhone.components.find((c) => c.type === "body");
  assert.deepEqual(body.parameters.map((p) => p.text), ["Ada Cakes", "Tunde", "Saturday 2pm?", "+2348031234567"]);
  const url = withPhone.components.find((c) => c.type === "button" && c.sub_type === "url");
  assert.equal(url.index, "0");
  assert.equal(url.parameters[0].text, "2348031234567");
  const quick = withPhone.components.find((c) => c.type === "button" && c.sub_type === "quick_reply");
  assert.equal(quick.index, "1");
  assert.equal(quick.parameters[0].payload, "done:act-1");

  const withEmail = buildAlertTemplate({
    kind: "enquiry", siteName: "Ada Cakes", visitorName: "Tunde", message: "", phone: null, email: "t@x.com",
    actionId: "act-2", siteId: "site-1",
  });
  assert.equal(withEmail.name, "sulva_new_enquiry_email");
  const ebody = withEmail.components.find((c) => c.type === "body");
  assert.deepEqual(ebody.parameters.map((p) => p.text), ["Ada Cakes", "Tunde", "(no message)", "t@x.com"]);
  const eurl = withEmail.components.find((c) => c.type === "button" && c.sub_type === "url");
  assert.equal(eurl.parameters[0].text, "site-1/inbox");
});

test("trial nudge: Paystack link in one tap, dashboard billing as the fallback", async () => {
  const { buildTrialNudge } = await import("../src/lib/whatsapp/trialNudge.ts");
  const pay = buildTrialNudge({ businessName: "Ada\nCakes", daysLeft: 2, checkoutUrl: "https://checkout.paystack.com/abc123xyz", siteId: "s1" });
  assert.equal(pay.name, "sulva_trial_ending");
  assert.deepEqual(pay.components[0].parameters.map((p) => p.text), ["Ada Cakes", "2 days"]);
  assert.equal(pay.components[1].parameters[0].text, "abc123xyz");
  const fallback = buildTrialNudge({ businessName: "", daysLeft: 0.4, checkoutUrl: null, siteId: "s1" });
  assert.equal(fallback.name, "sulva_trial_ending_dashboard");
  assert.deepEqual(fallback.components[0].parameters.map((p) => p.text), ["your website", "1 day"]);
  assert.equal(fallback.components[1].parameters[0].text, "s1/billing");
  const odd = buildTrialNudge({ businessName: "A", daysLeft: 1, checkoutUrl: "https://evil.example/x", siteId: "s1" });
  assert.equal(odd.name, "sulva_trial_ending_dashboard");
});

test("scorecard ratios, cost per owner and empty weeks", async () => {
  const { buildScorecard, pct } = await import("../src/lib/whatsapp/scorecard.ts");
  const s = buildScorecard({
    linkedOwners: 10, inboundMessages: 45, alertsSent: 40, alertsDelivered: 39, editsProposed: 20, editsApproved: 15, editsUndone: 3,
    paidTemplates: 50, templateCostNgn: 12, whatsappSites: { total: 4, paid: 1 }, dashboardSites: { total: 0, paid: 0 }, openHandoffs: 2,
  });
  assert.equal(s.messagesPerOwner, 4.5);
  assert.equal(s.alertDeliveryRate, 0.975);
  assert.equal(s.editSuccessRate, 0.75);
  assert.equal(s.undoRate, 0.2);
  assert.equal(s.costPerOwnerNgn, 60);
  assert.deepEqual(s.trialToPaid, { whatsapp: 0.25, dashboard: null });
  assert.equal(pct(s.alertDeliveryRate), "98%");
  assert.equal(pct(null), "-");
  const empty = buildScorecard({
    linkedOwners: 0, inboundMessages: 0, alertsSent: 0, alertsDelivered: 0, editsProposed: 0, editsApproved: 0, editsUndone: 0,
    paidTemplates: 0, templateCostNgn: 0, whatsappSites: { total: 0, paid: 0 }, dashboardSites: { total: 0, paid: 0 }, openHandoffs: 0,
  });
  assert.equal(empty.messagesPerOwner, null);
  assert.equal(empty.costPerOwnerNgn, null);
});

test("webhook: production refuses every message until the app secret is set, test mode included", () => {
  const body = "{}";
  const mock = { appSecret: "", mode: "mock" };
  assert.equal(webhookGate(mock, body, null, true), "not_configured");
  assert.equal(webhookGate({ appSecret: "", mode: "live" }, body, null, false), "not_configured");
  assert.equal(webhookGate(mock, body, null, false), "ok", "local development");
  assert.equal(webhookGate({ appSecret: "s", mode: "mock" }, body, null, false), "bad_signature");
  const good = "sha256=" + createHmac("sha256", "s").update(body).digest("hex");
  assert.equal(webhookGate({ appSecret: "s", mode: "live" }, body, good, true), "ok");
});
