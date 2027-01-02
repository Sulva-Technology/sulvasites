import test from "node:test";
import assert from "node:assert/strict";

import { PaystackError } from "../src/lib/shop/paystack.server.ts";
import { checkRefund, mayRefund, refundEventReference, startRefund } from "../src/lib/shop/refunds.ts";

const charge = { reference: "SV-TEST-REF", amountKobo: 20000, liveOnly: true };
const payment = { id: 42, reference: charge.reference, domain: "live", status: "success", currency: "NGN", amount: 20000, paid_at: "2027-01-01T10:00:00.000Z" };
const refund = { id: 13, transaction: 42, status: "pending", currency: "NGN", amount: 20000 };

/** A pretend Paystack that remembers refunds, like the real one. */
function paystack({ tx = payment, refunds = [], make } = {}) {
  const sent = [];
  const call = async (path, body) => {
    if (path.startsWith("/transaction/verify/")) return tx;
    if (path.startsWith("/refund?")) return refunds;
    sent.push(body);
    if (make) return make(refunds);
    refunds.push(refund);
    return { ...refund, transaction: { id: 42 } };
  };
  return { call, sent, refunds };
}

test("a refund is sent once, for the full amount, however often the button is pressed", async () => {
  const p = paystack();
  assert.deepEqual(await startRefund(p.call, charge, "n"), { ok: true, id: "13", state: "started" });
  assert.deepEqual(await startRefund(p.call, charge, "n"), { ok: true, id: "13", state: "started" });
  assert.equal(p.sent.length, 1);
  assert.deepEqual([p.sent[0].transaction, p.sent[0].amount, p.sent[0].currency], [charge.reference, 20000, "NGN"]);
});

test("a lost answer is not a failure, and trying again finds the refund instead of paying twice", async () => {
  const p = paystack({ make: (refunds) => { refunds.push(refund); throw new PaystackError(504, "Paystack timed out"); } });
  const first = await startRefund(p.call, charge, "n");
  assert.equal(first.ok, false);
  assert.match(first.error, /can't tell if the refund started/);
  assert.deepEqual(await startRefund(p.call, charge, "n"), { ok: true, id: "13", state: "started" });
  assert.equal(p.sent.length, 1);
});

test("nothing is sent for another payment, a test payment, an unpaid one or a different amount", async () => {
  for (const tx of [{ ...payment, reference: "SV-OTHER" }, { ...payment, domain: "test" }, { ...payment, status: "abandoned" }, { ...payment, amount: 19999 }, { ...payment, currency: "USD" }, {}]) {
    const p = paystack({ tx });
    assert.equal((await startRefund(p.call, charge, "n")).ok, false);
    assert.equal(p.sent.length, 0);
  }
});

test("a part refund made in Paystack stops a full one here", async () => {
  const p = paystack({ refunds: [{ ...refund, amount: 5000, status: "processed" }] });
  const r = await startRefund(p.call, charge, "n");
  assert.match(r.error, /Part of this payment/);
  assert.equal(p.sent.length, 0);
});

test("only Paystack's 'processed' counts as refunded, and a failed refund counts as none", async () => {
  const state = async (status) => checkRefund(paystack({ refunds: [{ ...refund, status }] }).call, charge);
  assert.equal((await state("processed")).state, "processed");
  assert.equal((await state("pending")).state, "started");
  assert.equal((await state("processing")).state, "started");
  assert.equal((await state("needs-attention")).state, "attention");
  assert.equal(await state("failed"), null);
  // Somebody else's refund in the list is never ours.
  assert.equal(await checkRefund(paystack({ refunds: [{ ...refund, transaction: 43, status: "processed" }] }).call, charge), null);
  // After a failure the owner can try again.
  const p = paystack({ refunds: [{ ...refund, id: 12, status: "failed" }] });
  assert.equal((await startRefund(p.call, charge, "n")).ok, true);
});

test("Paystack's reason is shown when it refuses", async () => {
  const p = paystack({ make: () => { throw new PaystackError(400, "Insufficient balance"); } });
  assert.match((await startRefund(p.call, charge, "n")).error, /Insufficient balance/);
});

test("only a super admin can release money from the platform account", () => {
  assert.equal(mayRefund("own_keys", { role: "owner", superAdmin: false }), "yes");
  assert.equal(mayRefund("own_keys", { role: "staff", superAdmin: false }), "no");
  assert.equal(mayRefund("platform", { role: "owner", superAdmin: false }), "ask");
  assert.equal(mayRefund("platform", { role: "admin", superAdmin: false }), "ask");
  assert.equal(mayRefund("platform", { role: "admin", superAdmin: true }), "yes");
});

test("refund events name their payment; other events are left alone", () => {
  assert.equal(refundEventReference({ event: "refund.processed", data: { transaction_reference: "SV-1" } }), "SV-1");
  assert.equal(refundEventReference({ event: "refund.failed", data: { transaction: { reference: "SV-2" } } }), "SV-2");
  assert.equal(refundEventReference({ event: "refund.pending", data: {} }), null);
  assert.equal(refundEventReference({ event: "charge.success", data: { transaction_reference: "SV-1" } }), null);
});
