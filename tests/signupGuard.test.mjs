import { test } from "node:test";
import assert from "node:assert/strict";

import { normalizeEmail } from "../src/lib/billing/identity.ts";
import { canStartSite, evaluateTrialSignup, isUnlimitedBuilder } from "../src/lib/billing/signupGuard.ts";

const prior = (over = {}) => ({ emailTrials: 0, phoneTrials: 0, deviceTrials: 0, businessMatches: 0, ipLastHour: 0, ipLastDay: 0, ...over });

test("hard denials", () => {
  assert.equal(evaluateTrialSignup({ email: null, disposable: false, prior: prior() }).allow, false);
  const disposable = evaluateTrialSignup({ email: "a@mailinator.com", disposable: true, prior: prior() });
  assert.deepEqual([disposable.allow, disposable.status], [false, 400]);
  const reused = evaluateTrialSignup({ email: "a@gmail.com", disposable: false, prior: prior({ emailTrials: 1 }) });
  assert.deepEqual([reused.allow, reused.status], [false, 409]);
  const burst = evaluateTrialSignup({ email: "a@gmail.com", disposable: false, prior: prior({ ipLastHour: 5 }) });
  assert.deepEqual([burst.allow, burst.status], [false, 429]);
});

test("soft signals only flag", () => {
  const r = evaluateTrialSignup({
    email: "a@gmail.com", disposable: false,
    prior: prior({ phoneTrials: 1, deviceTrials: 1, businessMatches: 1, ipLastDay: 1 }),
  });
  assert.equal(r.allow, true);
  assert.deepEqual(r.flags, ["phone_reused", "device_reused", "business_match", "ip_repeat"]);
  assert.deepEqual(evaluateTrialSignup({ email: "a@gmail.com", disposable: false, prior: prior() }), { allow: true, flags: [] });
});

test("one unpaid site per account; only the first site gets a trial", () => {
  assert.deepEqual(canStartSite([]), { ok: true, trial: true });
  assert.deepEqual(canStartSite([{ status: "active" }, { status: "manual" }]), { ok: true, trial: false });
  assert.deepEqual(canStartSite([{ status: "archived" }]), { ok: true, trial: false });
  const blocked = canStartSite([{ status: "active" }, { status: "paused", businessName: "Ada's Kitchen" }]);
  assert.deepEqual(blocked, { ok: false, error: "Activate Ada's Kitchen before adding another site." });
  assert.equal(canStartSite([{ status: "trialing" }]).ok, false);
});

test("unlimited builders skip the one-unpaid-site rule and the trial", () => {
  assert.equal(isUnlimitedBuilder(normalizeEmail("Ogunjobiniyiola906+test@gmail.com")), true);
  assert.equal(isUnlimitedBuilder("someone@gmail.com"), false);
  assert.equal(isUnlimitedBuilder(null), false);
  assert.equal(isUnlimitedBuilder("ops@sulvatech.com", " Ops@Sulvatech.com , x@y.co"), true);
  assert.deepEqual(canStartSite([{ status: "trialing" }, { status: "paused" }], true), { ok: true, trial: false, comped: true });
  assert.deepEqual(canStartSite([], true), { ok: true, trial: false, comped: true });
});
