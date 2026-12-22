import { test } from "node:test";
import assert from "node:assert/strict";

import { unsupportedPromise, withoutSpeedWords } from "../src/lib/ai/promises.ts";

const salon = "business name: glow. what they do: hair salon braids wigs and home service. location: abuja";

test("promises the owner never made are caught", () => {
  for (const s of [
    "We sterilise all tools before each client.",
    "We reply within minutes to confirm availability.",
    "We arrive at the agreed time.",
    "We will arrange a replacement or refund after verification.",
    "Yes, you can pay cash when we deliver your meal.",
    "Fast Lagos delivery",
    "Our stylists are trained.",
  ]) {
    assert.ok(unsupportedPromise(s, salon), s);
  }
});

test("ordinary copy and questions are left alone", () => {
  for (const s of [
    "Braids and wigs, at home or salon.",
    "Message us on WhatsApp to book.",
    "Do you offer refunds?",
    "Feel free to ask us about styles.",
    "Yes, we travel within Abuja for home appointments.",
  ]) {
    assert.equal(unsupportedPromise(s, salon), null, s);
  }
});

test("a promise is allowed once the owner raises the subject", () => {
  assert.equal(unsupportedPromise("We deliver to UNN hostels.", "food. delivery to hostels"), null);
  assert.equal(unsupportedPromise("We sterilise all tools.", "we sterilise everything"), null);
  // "membership" must not count as shipping.
  assert.ok(unsupportedPromise("We deliver to your door.", "gym with monthly membership"));
  assert.equal(withoutSpeedWords("Fast Lagos delivery"), "Lagos delivery");
});
