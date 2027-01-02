import test from "node:test";
import assert from "node:assert/strict";

import { buildCustomerEmail } from "../src/lib/booking/email.ts";

const base = {
  stage: "received", siteName: "Palm <Court>", resourceName: "Deluxe room", kind: "room",
  startsAt: "2030-01-07T13:00:00Z", endsAt: "2030-01-09T11:00:00Z", reference: "BK-TEST",
  totalKobo: 9_000_000, depositKobo: 2_700_000, paid: true,
  checkInTime: "14:00", checkOutTime: "12:00", policy: "No parties.", phone: "0800", address: "Lekki",
};

test("a received request is not described as confirmed", () => {
  const mail = buildCustomerEmail(base);
  assert.match(mail.subject, /booking request/);
  assert.doesNotMatch(mail.text, /has confirmed/);
  assert.match(mail.text, /Deposit paid: ₦27,000/);
  assert.match(mail.text, /Balance: ₦63,000/);
  assert.match(mail.html, /Palm &lt;Court&gt;/);
});

test("confirmed, and no deposit rows when nothing was paid", () => {
  const mail = buildCustomerEmail({ ...base, stage: "confirmed", paid: false });
  assert.match(mail.subject, /confirmed/);
  assert.doesNotMatch(mail.text, /Deposit|Balance/);
});

test("a payment for a taken slot offers a refund, with no balance or check-in times", () => {
  const mail = buildCustomerEmail({ ...base, stage: "conflict" });
  assert.match(mail.text, /refund/);
  assert.doesNotMatch(mail.text, /Balance|Check in from|No parties/);
});

test("a cancelled booking says so, and mentions the deposit only when one was paid", () => {
  const mail = buildCustomerEmail({ ...base, stage: "cancelled" });
  assert.match(mail.subject, /cancelled/);
  assert.match(mail.text, /contact Palm <Court> about your deposit/);
  assert.doesNotMatch(mail.text, /Balance|Check in from/);
  assert.doesNotMatch(buildCustomerEmail({ ...base, stage: "cancelled", paid: false }).text, /deposit/i);
});
