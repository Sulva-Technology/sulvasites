import { test } from "node:test";
import assert from "node:assert/strict";

import {
  OFFERED_TIERS, TIERS, intervalPrice, isPromoActive, launchMonthly, monthlyPrice, monthlyEquivalentKobo,
  offeredPlans, parsePlanId, planId, priceBookFor, promoEndLabel, setupFee, formatNaira, PROMO_ENDS_AT,
} from "../src/lib/marketing/pricing.ts";

const DURING = new Date("2026-12-21T00:00:00Z");
const AFTER = new Date("2027-05-01T00:00:00Z");

test("v2 founding and standard prices", () => {
  assert.deepEqual(TIERS.map((t) => monthlyPrice(t, true)), [3_500, 7_500, 12_500]);
  assert.deepEqual(TIERS.map((t) => monthlyPrice(t, false)), [5_000, 10_000, 18_000]);
});

test("v1 launch prices are kept exactly for existing subscribers", () => {
  assert.equal(launchMonthly(10_000), 3_500);
  assert.equal(launchMonthly(20_000), 7_000);
  assert.equal(launchMonthly(35_000), 12_000);
  assert.deepEqual(TIERS.map((t) => monthlyPrice(t, true, 1)), [3_500, 7_000, 12_000]);
  assert.deepEqual(TIERS.map((t) => monthlyPrice(t, false, 1)), [10_000, 20_000, 35_000]);
  assert.equal(intervalPrice("commerce", "annually", true, 1), 120_000);
});

test("annual is ten months", () => {
  assert.equal(intervalPrice("starter", "annually", true), 35_000);
  assert.equal(intervalPrice("commerce", "annually", false), 180_000);
  assert.equal(intervalPrice("business", "monthly", true), 7_500);
});

test("setup fee: founding price during the promo, double after", () => {
  assert.deepEqual(TIERS.map((t) => setupFee(t, true)), [25_000, 50_000, 75_000]);
  assert.deepEqual(TIERS.map((t) => setupFee(t, false)), [50_000, 100_000, 150_000]);
});

test("promo window is inclusive of the end instant", () => {
  const end = Date.parse(PROMO_ENDS_AT);
  assert.equal(isPromoActive(new Date(end)), true);
  assert.equal(isPromoActive(new Date(end + 1)), false);
  assert.equal(promoEndLabel(), "8 Apr 2027");
});

test("plan ids round-trip for both price books and reject junk", () => {
  assert.equal(planId("business", "annually", true), "business-annually-founding-v2");
  assert.equal(planId("business", "annually", false), "business-annually-standard-v2");
  assert.equal(planId("business", "annually", true, 1), "business-annually-launch");
  assert.deepEqual(parsePlanId("starter-monthly-standard"), { tier: "starter", interval: "monthly", launch: false, version: 1 });
  assert.deepEqual(parsePlanId("commerce-annually-founding-v2"), { tier: "commerce", interval: "annually", launch: true, version: 2 });
  for (const t of TIERS) for (const i of ["monthly", "annually"]) for (const l of [true, false]) for (const v of [1, 2]) {
    assert.deepEqual(parsePlanId(planId(t, i, l, v)), { tier: t, interval: i, launch: l, version: v });
  }
  assert.equal(parsePlanId("gold-monthly-launch"), null);
  assert.equal(parsePlanId("starter-weekly-launch"), null);
  assert.equal(parsePlanId("starter-monthly-launch-x"), null);
  assert.equal(parsePlanId("starter-monthly-launch-v2"), null);
  assert.equal(parsePlanId("starter-monthly-founding-v3"), null);
  assert.equal(parsePlanId(42), null);
});

test("Starter is offered again: all three tiers, six plans", () => {
  assert.deepEqual([...OFFERED_TIERS], ["starter", "business", "commerce"]);
  const during = offeredPlans(DURING);
  assert.equal(during.length, 6);
  assert.ok(during.every((p) => p.launch));
  const starter = during.find((p) => p.tier === "starter" && p.interval === "monthly");
  assert.deepEqual(starter, { id: "starter-monthly-founding-v2", tier: "starter", interval: "monthly", launch: true, price: 3_500, standardPrice: 5_000 });
  assert.ok(offeredPlans(AFTER).every((p) => !p.launch && p.id.endsWith("-standard-v2")));
});

test("price book: founding and launch subscribers keep their prices after the promo", () => {
  assert.deepEqual(priceBookFor("business-monthly-launch", AFTER), { launch: true, version: 1 });
  assert.deepEqual(priceBookFor("business-monthly-founding-v2", AFTER), { launch: true, version: 2 });
  assert.deepEqual(priceBookFor("business-monthly-standard", DURING), { launch: true, version: 2 });
  assert.deepEqual(priceBookFor("business-monthly-standard", AFTER), { launch: false, version: 2 });
  assert.deepEqual(priceBookFor(null, AFTER), { launch: false, version: 2 });
  // A v1 launch Commerce customer sees exactly what they pay now, on their own plan id.
  const kept = offeredPlans(AFTER, "commerce", priceBookFor("commerce-monthly-launch", AFTER));
  const c = kept.find((p) => p.tier === "commerce" && p.interval === "monthly");
  assert.deepEqual(c, { id: "commerce-monthly-launch", tier: "commerce", interval: "monthly", launch: true, price: 12_000, standardPrice: 18_000 });
});

test("formatting and MRR helpers", () => {
  assert.equal(formatNaira(3_500), "₦3,500");
  assert.equal(formatNaira(1_234_567), "₦1,234,567");
  assert.equal(formatNaira(0), "₦0");
  assert.equal(monthlyEquivalentKobo(1_200_000, "annually"), 100_000);
  assert.equal(monthlyEquivalentKobo(350_000, "monthly"), 350_000);
});
