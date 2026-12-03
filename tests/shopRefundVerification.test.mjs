import test from "node:test";
import assert from "node:assert/strict";
import { checkCardRefund } from "../src/lib/shop/refundVerification.ts";

const refund = { id: 13, transaction: 42, status: "processed", currency: "NGN", amount: 20000 };
const tx = { id: 42, reference: "SV-TEST-REF", domain: "live" };
const order = { refundId: "13", reference: tx.reference, totalKobo: refund.amount, liveOnly: true };

test("only a processed full refund for the original transaction is accepted", () => {
  assert.equal(checkCardRefund(refund, tx, order), null);
  assert.match(checkCardRefund({ ...refund, transaction: 44 }, tx, order), /does not belong/);
  assert.match(checkCardRefund(refund, { ...tx, domain: "test" }, order), /does not belong/);
  assert.match(checkCardRefund({ ...refund, amount: 10000 }, tx, order), /Partial refunds/);
  assert.match(checkCardRefund({ ...refund, status: "processing" }, tx, order), /not finished processing/);
});
