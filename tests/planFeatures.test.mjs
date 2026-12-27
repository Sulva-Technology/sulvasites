import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { COMPARE_ROWS, INSIGHTS_KEPT_BEFORE, effectiveAiLimit, featuresForSite, insightsIncluded, planFeatures } from "../src/lib/billing/planFeatures.ts";

test("tier features match the spec table", () => {
  assert.deepEqual(planFeatures("starter"), { badge: true, customDomain: false, businessData: false, insights: false, aiMonthly: 15, staffSeats: 0, cardCheckout: false, waAlertsMonthly: 15 });
  assert.deepEqual(planFeatures("business"), { badge: false, customDomain: true, businessData: true, insights: true, aiMonthly: 25, staffSeats: 2, cardCheckout: false, waAlertsMonthly: 40 });
  assert.deepEqual(planFeatures("commerce"), { badge: false, customDomain: true, businessData: true, insights: true, aiMonthly: 40, staffSeats: 5, cardCheckout: true, waAlertsMonthly: 50 });
});

test("manual, missing or unknown subscriptions have no plan limits", () => {
  assert.equal(featuresForSite(null), null);
  assert.equal(featuresForSite({ status: "manual", tier: "starter" }), null);
  assert.equal(featuresForSite({ status: "active", tier: "gold" }), null);
});

test("trial sites always show the badge", () => {
  assert.equal(featuresForSite({ status: "trialing", tier: "commerce" }).badge, true);
  assert.equal(featuresForSite({ status: "active", tier: "commerce" }).badge, false);
});

test("AI limit: admins unlimited, plans use their allowance, otherwise the fallback", () => {
  assert.equal(effectiveAiLimit("admin", { status: "active", tier: "starter" }, null), null);
  assert.equal(effectiveAiLimit("owner", { status: "active", tier: "business" }, 50), 25);
  assert.equal(effectiveAiLimit("owner", { status: "manual", tier: "starter" }, 50), 50);
  assert.equal(effectiveAiLimit("staff", null, 50), 50);
});

test("compare rows render for every tier", () => {
  for (const row of COMPARE_ROWS) {
    for (const t of ["starter", "business", "commerce"]) {
      const v = row.value(planFeatures(t));
      assert.ok(typeof v === "string" || typeof v === "boolean", row.label);
    }
  }
});

test("insights: Business and up, and Starter sites from before the change", () => {
  const created_at = "2027-01-05T09:00:00+00:00";
  assert.equal(insightsIncluded({ status: "active", tier: "starter", created_at }), false);
  assert.equal(insightsIncluded({ status: "trialing", tier: "starter", created_at }), false);
  assert.equal(insightsIncluded({ status: "active", tier: "starter", created_at: "2026-12-20T09:00:00+00:00" }), true);
  assert.equal(insightsIncluded({ status: "trialing", tier: "business", created_at }), true);
  assert.equal(insightsIncluded({ status: "active", tier: "commerce", created_at }), true);
  assert.equal(insightsIncluded({ status: "manual", tier: "starter", created_at }), true);
  assert.equal(insightsIncluded(null), true);
});

test("the insights cut-off is the same in the database", () => {
  const sql = readFileSync(new URL("../supabase/migrations/046_insights_plan_gate.sql", import.meta.url), "utf8");
  assert.ok(sql.includes(`timestamptz '${INSIGHTS_KEPT_BEFORE}'`));
});
