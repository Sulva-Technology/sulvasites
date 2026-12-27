import { test } from "node:test";
import assert from "node:assert/strict";

import { upgradeNudge } from "../src/lib/billing/upgradeNudge.ts";

const on = (tier, status = "active") => ({ status, tier });

test("AI limit points one tier up; Commerce has nowhere to go", () => {
  assert.equal(upgradeNudge(on("starter"), "ai"), "Business gives you 25 AI edits a month.");
  assert.equal(upgradeNudge(on("business", "trialing"), "ai"), "Commerce gives you 40 AI edits a month.");
  assert.equal(upgradeNudge(on("commerce"), "ai"), null);
});

test("domain needs Business, card payments need Commerce", () => {
  assert.equal(upgradeNudge(on("starter"), "domain"), "Your own domain comes with Business.");
  assert.equal(upgradeNudge(on("business"), "domain"), null);
  assert.equal(upgradeNudge(on("starter"), "shop"), "Your shop takes orders on WhatsApp. Card payments come with Commerce.");
  assert.equal(upgradeNudge(on("business"), "shop"), "Your shop takes orders on WhatsApp. Card payments come with Commerce.");
  assert.equal(upgradeNudge(on("commerce"), "shop"), null);
});

test("no nudge without plan limits", () => {
  assert.equal(upgradeNudge(null, "ai"), null);
  assert.equal(upgradeNudge(on("starter", "manual"), "shop"), null);
  assert.equal(upgradeNudge(on("gold"), "ai"), null);
});
