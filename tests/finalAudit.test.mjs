import assert from "node:assert/strict";
import { test } from "node:test";

import { canResetLegacyPassword } from "../src/lib/passwordPolicy.ts";
import { signupNetworkIp, signupBuildBudgets } from "../src/lib/signup/buildLimits.ts";
import { processEventAttempt } from "../src/lib/whatsapp/eventAttempt.ts";
import { reconcileSubscriptionCancellation } from "../src/lib/billing/reconcileCancellation.ts";
import { executeAccountDeletion, planAccountDeletion } from "../src/lib/admin/accountDeletion.ts";

test("legacy passwords can only be changed after fresh email verification", () => {
  const now = 1_800_000_000;
  const emailUser = { email_confirmed_at: "verified", phone: "" };
  const otp = [{ method: "otp", timestamp: now - 5 }];
  assert.equal(canResetLegacyPassword(emailUser, otp, now), true);
  assert.equal(canResetLegacyPassword(emailUser, [{ method: "password", timestamp: now }], now), false);
  assert.equal(canResetLegacyPassword(emailUser, [...otp, { method: "password", timestamp: now }], now), false);
  assert.equal(canResetLegacyPassword(emailUser, [{ method: "otp", timestamp: now - 901 }], now), false);
  assert.equal(canResetLegacyPassword({ ...emailUser, phone: "+10000000000" }, otp, now), false);
  assert.equal(canResetLegacyPassword({}, null, now), false);
});

test("signup accounts have separate budgets behind the same trusted network address", () => {
  const request = new Request("https://example.invalid", { headers: {
    "x-real-ip": "192.0.2.8", "x-vercel-forwarded-for": "198.51.100.1",
  } });
  assert.equal(signupNetworkIp(request, false), null);
  const network = signupNetworkIp(request, true);
  assert.equal(network, "198.51.100.1");
  assert.deepEqual(signupBuildBudgets("account-a", network), [
    { key: "signup-build-account:account-a", limit: 5 }, { key: "signup-build-network:198.51.100.1", limit: 30 },
  ]);
  assert.deepEqual(signupBuildBudgets("account-b", null), [{ key: "signup-build-account:account-b", limit: 5 }]);
  assert.equal(signupNetworkIp(new Request("https://example.invalid", { headers: { "x-vercel-forwarded-for": "192.0.2.1, 192.0.2.2" } }), true), null);
  const usage = new Map();
  const build = (account) => signupBuildBudgets(account, network).every(({ key, limit }) => {
    const used = usage.get(key) ?? 0;
    if (used >= limit) return false;
    usage.set(key, used + 1);
    return true;
  });
  for (let index = 0; index < 5; index++) assert.equal(build("account-a"), true);
  assert.equal(build("account-a"), false);
  for (let index = 0; index < 25; index++) assert.equal(build(`other-${index}`), true);
  assert.equal(build("new-account"), false);
});

test("WhatsApp retries before the inbound claim but never sends twice after an ambiguous crash", async () => {
  let claimed = false;
  let sent = 0;
  const hasClaim = async () => claimed;
  assert.equal(await processEventAttempt(1, hasClaim, async () => { throw Error("DB unavailable"); }), "pending");
  assert.equal(await processEventAttempt(2, hasClaim, async () => {
    claimed = true;
    sent++;
    throw Error("send acknowledgement lost");
  }), "review");
  assert.equal(await processEventAttempt(3, hasClaim, async () => { sent++; }), "review");
  assert.equal(await processEventAttempt(4, async () => { throw Error("claim unreadable"); }, async () => { sent++; }), "pending");
  assert.equal(sent, 1);
  assert.equal(await processEventAttempt(2, async () => false, async () => {}), "done");
  assert.equal(await processEventAttempt(5, async () => false, async () => { throw Error("down"); }), "review");
});

test("account deletion recovers after a provider success and local checkpoint outage", async () => {
  const preview = { ...planAccountDeletion({ targetUserId: "buyer", requesterId: "admin", isAdmin: false, sites: [
    { siteId: "site", slug: "test", businessName: null, role: "owner", siteStatus: "published", subStatus: "active", subscriptionCode: "SUB_example", otherOwners: 0 },
  ] }), user: { id: "buyer", email: "buyer@example.invalid" } };
  let disabled = false;
  let allowWrite = false;
  let deleted = false;
  let checkedProvider = 0;
  const execution = () => executeAccountDeletion({
    read: async () => preview, approve: () => true,
    disable: async () => {
      await reconcileSubscriptionCancellation(async () => {
        if (disabled) throw Error("already disabled");
        disabled = true;
      }, async () => { checkedProvider++; return disabled ? "non-renewing" : "active"; });
      return "ok";
    },
    checkpoint: async () => allowWrite, suspend: async () => true, archive: async () => true,
    deleteLogin: async () => { deleted = true; return true; },
  });
  assert.equal((await execution()).ok, false);
  assert.equal(deleted, false);
  allowWrite = true;
  assert.equal((await execution()).ok, true);
  assert.equal(checkedProvider, 1);
  assert.equal(deleted, true);
  await assert.rejects(reconcileSubscriptionCancellation(async () => { throw Error("disable failed"); }, async () => "active"), /disable failed/);
});
