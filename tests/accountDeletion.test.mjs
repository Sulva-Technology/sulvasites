import { test } from "node:test";
import assert from "node:assert/strict";

import { executeAccountDeletion, planAccountDeletion } from "../src/lib/admin/accountDeletion.ts";

const site = (over = {}) => ({
  siteId: "s1", slug: "ada", businessName: "Ada's Kitchen", role: "owner", siteStatus: "published",
  subStatus: "active", subscriptionCode: "SUB_abc", otherOwners: 0, ...over,
});
const plan = (sites, over = {}) => planAccountDeletion({ targetUserId: "u1", requesterId: "me", isAdmin: false, sites, ...over });

test("blocks deleting yourself or an admin", () => {
  assert.deepEqual(plan([], { requesterId: "u1" }).blockers, ["You can't delete your own account."]);
  assert.equal(plan([], { isAdmin: true }).blockers.length, 1);
  assert.deepEqual(plan([]).blockers, []);
});

test("sole-owned site is suspended and its renewing Paystack subscription cancelled", () => {
  const [s] = plan([site()]).sites;
  assert.equal(s.action, "suspend");
  assert.equal(s.cancelPaystack, true);
  assert.equal(s.note, "Paystack subscription cancelled, Unpublished, billing archived, content kept.");
});

test("nothing to cancel when no code, or already cancelling / archived", () => {
  for (const over of [{ subscriptionCode: null }, { subStatus: "cancelling" }, { subStatus: "archived" }]) {
    const [s] = plan([site(over)]).sites;
    assert.equal(s.action, "suspend");
    assert.equal(s.cancelPaystack, false);
  }
  assert.equal(plan([site({ subStatus: null, subscriptionCode: null, siteStatus: "draft" })]).sites[0].note, "Stays offline, billing archived, content kept.");
});

test("co-owned and staff sites are kept untouched", () => {
  const [co, staff] = plan([site({ otherOwners: 1 }), site({ siteId: "s2", role: "staff" })]).sites;
  assert.deepEqual([co.action, co.cancelPaystack], ["keep", false]);
  assert.match(co.note, /update the card/);
  assert.deepEqual([staff.action, staff.note], ["keep", "Staff access removed."]);
});

function execution(failAt) {
  const calls = [];
  const run = (stage, result) => async () => {
    calls.push(stage);
    return failAt === stage ? false : result;
  };
  return {
    calls,
    steps: {
      async read() {
        if (failAt === "read") throw new Error("subscription lookup unavailable");
        return { ...plan([site(), site({ siteId: "co-owned", otherOwners: 1 })]), user: { id: "u1", email: "buyer@example.invalid" } };
      },
      approve: () => failAt !== "preview",
      disable: run("remote cancellation", "ok"),
      checkpoint: run("write cancellation state", true),
      suspend: run("suspend site", true),
      archive: run("archive billing", true),
      deleteLogin: run("delete login", true),
    },
  };
}

test("deletion makes no changes when billing is unreadable or its preview is stale", async () => {
  const unreadable = execution("read");
  await assert.rejects(executeAccountDeletion(unreadable.steps), /lookup unavailable/);
  assert.deepEqual(unreadable.calls, []);
  const stale = execution("preview");
  assert.equal((await executeAccountDeletion(stale.steps)).status, 409);
  assert.deepEqual(stale.calls, []);
});

test("remote cancellation followed by a failed checkpoint keeps the login intact", async () => {
  const failed = execution("write cancellation state");
  assert.equal((await executeAccountDeletion(failed.steps)).ok, false);
  assert.deepEqual(failed.calls, ["remote cancellation", "write cancellation state"]);
});

test("successful cleanup deletes the login last; a suspension or archival failure never deletes it", async () => {
  for (const step of ["suspend site", "archive billing"]) {
    const failed = execution(step);
    assert.equal((await executeAccountDeletion(failed.steps)).ok, false);
    assert.equal(failed.calls.includes("delete login"), false);
  }
  const complete = execution();
  assert.equal((await executeAccountDeletion(complete.steps)).ok, true);
  assert.deepEqual(complete.calls, ["remote cancellation", "write cancellation state", "suspend site", "archive billing", "delete login"]);
});
