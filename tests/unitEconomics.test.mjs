import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { MIN_MARGIN, customerCost, paystackFee, priceFloor, revenuePerMonth } from "../src/lib/billing/unitEconomics.ts";
import { planFeatures } from "../src/lib/billing/planFeatures.ts";
import { INTERVALS, TIERS, monthlyPrice } from "../src/lib/marketing/pricing.ts";
import { DOC_PATH, render } from "../scripts/pricing-economics.mjs";

test("no plan drops below its cost ÷ 0.3 (70% margin at full use), monthly or yearly", () => {
  for (const tier of TIERS) {
    for (const launch of [true, false]) {
      for (const interval of INTERVALS) {
        const price = monthlyPrice(tier, launch);
        const cost = customerCost(tier, price, planFeatures(tier), interval).total;
        const revenue = revenuePerMonth(price, interval);
        assert.ok(
          revenue >= cost / (1 - MIN_MARGIN),
          `${tier} ${launch ? "founding" : "standard"} ${interval}: ₦${revenue.toFixed(0)}/mo is below the floor ₦${priceFloor(cost).toFixed(0)}`,
        );
      }
    }
  }
});

test("standard prices sit above founding prices, and founding ones stay honest anchors", () => {
  for (const tier of TIERS) assert.ok(monthlyPrice(tier, false) > monthlyPrice(tier, true), tier);
});

test("Paystack fee: waived flat under ₦2,500, capped at ₦2,000", () => {
  assert.equal(paystackFee(2_000), 30);
  assert.equal(paystackFee(10_000), 250);
  assert.equal(paystackFee(1_000_000), 2_000);
});

test("docs/pricing-economics.md matches the code (re-run scripts/pricing-economics.mjs)", () => {
  assert.equal(readFileSync(DOC_PATH, "utf8"), render());
});
