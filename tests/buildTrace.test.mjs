import { test } from "node:test";
import assert from "node:assert/strict";

import { BuildTrace, traceLogLine } from "../src/lib/ai/buildTrace.ts";
import { contentReport } from "../src/lib/ai/buildReport.ts";
import { applyQualityGate } from "../src/lib/ai/quality.ts";
import { normalizeBrief } from "../src/lib/ai/brief.ts";
import { buildSite, buildSiteOffline } from "../src/lib/ai/siteBuilder.ts";
import { briefFromAnswers } from "../src/lib/signup/fallbackSite.ts";
import { parseDetails } from "../src/lib/signup/ownerDetails.ts";
import { SIGNUP_BUSINESSES } from "./fixtures/signupBusinesses.mjs";

const section = {
  hero: () => ({ type: "hero", headline: "Fresh bread, baked daily", subtext: "Order loaves and cakes for pickup.", ctaText: "Order today", ctaHref: "#contact" }),
  services: () => ({ type: "services", items: ["Cakes", "Bread", "Pastries"].map((t) => ({ title: t, desc: `${t} baked fresh for you.` })) }),
  values: () => ({ type: "values", items: ["Fresh", "Fast", "Friendly"].map((t) => ({ title: t, desc: `We keep it ${t.toLowerCase()}.` })) }),
  use_cases: () => ({ type: "use_cases", title: "For every occasion", description: "From small treats to big orders.", items: ["Birthdays", "Weddings", "Offices"].map((t) => ({ title: t, description: `Cakes for ${t.toLowerCase()}.`, linkText: "Order now", linkHref: "#contact" })) }),
  richtext: () => ({ type: "richtext", title: "Our story", body: "<p>We bake bread and cakes every morning for our customers.</p>" }),
  faq: () => ({ type: "faq", title: "Questions", items: ["How to order?", "Do you deliver?", "Where are you?", "Can I pay on pickup?"].map((q) => ({ question: q, answer: "Message us and we will confirm the details." })) }),
  team: () => ({ type: "team", title: "Team", subtitle: "Who you meet.", members: ["Lead Baker", "Decorator"].map((n) => ({ name: n, role: "Baking", bio: "Plans the bake.", photoUrl: "", linkedinUrl: "" })) }),
};

function pageJson(user) {
  const types = [...user.matchAll(/^SECTION \d+: (\w+)/gm)].map((m) => m[1]);
  return JSON.stringify({ seo: { title: "Fresh bread | Kings Bakery", description: "Order fresh bread and cakes." }, sections: types.map((t) => section[t]()) });
}

/** A stub model; `slowPages` take `ms` to answer so a deadline can catch them. */
function stub({ ms = 0, slowPages = [] } = {}) {
  return async (opts) => {
    if (opts.system.includes("template selector")) return JSON.stringify({ templateKey: "t7", photoCategory: "food" });
    if (opts.user.includes("tagline: <=")) return JSON.stringify({ tagline: "Fresh bread daily", description: "Kings Bakery bakes bread and cakes." });
    if (opts.user.includes("PAGE JOB")) {
      if (slowPages.some((k) => opts.user.includes(`key: ${k}`) || opts.user.includes(`"${k}"`))) await new Promise((r) => setTimeout(r, ms));
      return pageJson(opts.user);
    }
    throw new Error("unexpected prompt");
  };
}

const brief = { businessName: "Kings Bakery", whatTheyDo: "We bake bread and cakes", location: "Lagos", services: ["Cakes", "Bread"], contact: { phone: "08031234567" } };

test("trace records stages, one call per stage and every page", async () => {
  const trace = new BuildTrace();
  const result = await buildSite({ state: brief, templateOverride: "t7" }, { chat: stub(), trace });
  const s = trace.summary();
  assert.equal(s.path, "ai");
  assert.equal(s.deadlineHit, false);
  for (const stage of ["plan", "profile", "core", "extras", "finish"]) assert.ok(stage in s.stages, stage);
  assert.ok(s.calls.some((c) => c.label === "plan" && c.ok && c.provider === "custom"));
  assert.ok(s.calls.some((c) => c.label === "page:home"));
  assert.equal(s.pages.length, 3 + result.extraPages.length);
  assert.ok(s.pages.every((p) => !p.aiFailed && !p.hitDeadline));
  assert.deepEqual(s.gate, result.quality);
});

test("a page cut off by the build deadline is marked, and only that build's calls are kept", async () => {
  const trace = new BuildTrace();
  // Every page call hangs past the deadline, so pages fall back because of time, not because the AI failed.
  const chat = async (opts) => {
    if (opts.user.includes("PAGE JOB")) await new Promise((r) => setTimeout(r, 200));
    return stub()(opts);
  };
  const result = await buildSite({ state: brief, templateOverride: "t7" }, { chat, trace, deadline: Date.now() + 60 });
  const s = trace.summary();
  assert.equal(s.deadlineHit, true);
  assert.ok(s.pages.every((p) => p.hitDeadline && p.aiFailed));
  assert.ok(result.notes.some((n) => /AI was unavailable/.test(n)));
  const n = s.calls.length;
  await new Promise((r) => setTimeout(r, 250));
  trace.call({ label: "late", provider: "x", model: "x", ms: 1, ok: true });
  assert.equal(trace.calls.length, n, "calls settling after the summary are ignored");
});

test("the quality gate counts the sentences it removes", () => {
  const page = {
    seo: { title: "Kings Bakery", description: "Bread" },
    sections: [{ type: "hero", headline: "Fresh bread", subtext: "We bake daily. Over 5,000 happy customers trust us. Order today.", ctaText: "Order now", ctaHref: "#contact" }],
  };
  const out = applyQualityGate({ home: page }, { brief: normalizeBrief(brief), templateKey: "t7", extraKeys: [], labels: {} });
  assert.equal(out.removedSentences, 1);
  assert.ok(!out.pages.home.sections[0].subtext.includes("5,000"));
});

test("the log line carries numbers and keys only, never the owner's details", async () => {
  const b = SIGNUP_BUSINESSES[0];
  const trace = new BuildTrace();
  trace.extra.template = b.templateKey;
  const state = briefFromAnswers(b.answers, "owner@example.com", parseDetails(b.paste));
  await buildSite({ state, templateOverride: b.templateKey }, { chat: stub(), trace });
  const line = traceLogLine(trace.summary());
  for (const secret of [b.answers.businessName, b.answers.whatsapp, "owner@example.com", "Lagos", "ankara"]) {
    assert.ok(!line.toLowerCase().includes(secret.toLowerCase()), `log leaks ${secret}`);
  }
  assert.ok(JSON.parse(line).totalMs >= 0);
});

test("content report flags the plain fallback copy and empty sections", async () => {
  const offline = await buildSiteOffline({ state: brief, templateOverride: "t7" });
  const r = contentReport(offline);
  assert.ok(r.generic.length > 0, "offline copy is generic");
  assert.equal(r.products, 0);

  const ai = await buildSite({ state: brief, templateOverride: "t7" }, { chat: stub() });
  const good = contentReport(ai);
  assert.equal(good.generic.length, 0);
  assert.equal(good.empty.length, 0);

  const emptied = { ...ai, pages: { ...ai.pages, home: { ...ai.pages.home, sections: [{ type: "faq", title: "Q", items: [] }] } } };
  assert.deepEqual(contentReport(emptied).empty, [{ page: "home", type: "faq" }]);
});
