// Measures the signup build the way createTrialSite.server.ts runs it (same brief, same 40s AI budget,
// same offline fallback, same finishing touches) for the five test businesses in
// tests/fixtures/signupBusinesses.mjs, and prints time, providers, fallbacks and content gaps.
//
//   node --env-file-if-exists=.env.local --experimental-strip-types --no-warnings scripts/measure-signup-build.mjs
//   ... -- ankara-boutique campus-food   only these businesses
//   ... -- --input=paste|answers         use the pasted JSON (default) or the signup answers alone
//   ... -- --offline                     no AI at all (the floor: what owners get when every call fails)
//   ... -- --budget=40000                AI time budget in ms (production: 40000)
//   ... -- --delay=20000                 pause between businesses so free-tier per-minute limits recover
//   ... -- --out=/path/report.json       also write the full traces as JSON
// Business details stay on this machine: only numbers are printed.
import { writeFileSync } from "node:fs";

import { BuildTrace } from "../src/lib/ai/buildTrace.ts";
import { contentReport } from "../src/lib/ai/buildReport.ts";
import { buildSite, buildSiteOffline } from "../src/lib/ai/siteBuilder.ts";
import { briefFromAnswers, finishTrialBuild } from "../src/lib/signup/fallbackSite.ts";
import { parseDetails } from "../src/lib/signup/ownerDetails.ts";
import { SIGNUP_BUSINESSES } from "../tests/fixtures/signupBusinesses.mjs";

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const a = args.find((x) => x.startsWith(`--${name}=`));
  return a ? a.slice(name.length + 3) : fallback;
};
const offline = args.includes("--offline");
const budget = Number(flag("budget", "40000"));
const delay = Number(flag("delay", "0"));
const input = flag("input", "paste");
const out = flag("out", "");
const only = args.filter((a) => !a.startsWith("--"));
const cases = only.length ? SIGNUP_BUSINESSES.filter((b) => only.includes(b.id)) : SIGNUP_BUSINESSES;

if (!offline && !process.env.GEMINI_API_KEY && !process.env.OPENROUTER_API_KEY && !process.env.GROQ_API_KEY) {
  console.error("No AI key set (GEMINI_API_KEY, OPENROUTER_API_KEY or GROQ_API_KEY). Use --offline for the no-AI floor.");
  process.exit(2);
}

function withTimeout(p, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

const rows = [];
for (const b of cases) {
  if (rows.length && delay) await new Promise((r) => setTimeout(r, delay));
  const details = parseDetails(input === "paste" ? b.paste : "");
  const state = briefFromAnswers(b.answers, "owner@example.com", details);
  const trace = new BuildTrace();
  let result;
  if (offline) {
    trace.path = "offline";
    result = await buildSiteOffline({ state, templateOverride: b.templateKey });
  } else {
    try {
      result = await withTimeout(buildSite({ state, templateOverride: b.templateKey }, { deadline: Date.now() + budget, trace }), budget + 5_000);
    } catch (e) {
      trace.path = "offline";
      trace.extra.offlineReason = e?.code ?? (e?.message === "timeout" ? "timeout" : "error");
      result = await buildSiteOffline({ state, templateOverride: b.templateKey });
    }
  }
  if (result.quality) trace.gate = { ...result.quality };
  const summary = trace.summary();
  const finished = finishTrialBuild({ templateKey: b.templateKey, profile: result.profile, pages: result.pages, extraPages: result.extraPages }, details, null);
  const content = contentReport(finished);
  const fallbackPages = summary.path === "offline" ? content.pages : summary.pages.filter((p) => p.aiFailed || p.hitDeadline).length;
  const row = {
    id: b.id,
    details: details.kind,
    path: summary.path,
    totalMs: summary.totalMs,
    stages: summary.stages,
    calls: summary.calls.length,
    failedCalls: summary.calls.filter((c) => !c.ok).length,
    providers: [...new Set(summary.calls.filter((c) => c.ok).map((c) => `${c.provider}:${c.model}${c.upstream ? `@${c.upstream}` : ""}`))],
    repairs: summary.pages.reduce((n, p) => n + p.repairRounds, 0),
    pages: content.pages,
    fallbackPages,
    deadlinePages: summary.pages.filter((p) => p.hitDeadline).map((p) => p.key),
    fallbackSections: summary.pages.reduce((n, p) => n + p.fallbackSections.length, 0),
    gateRemoved: summary.gate.removedSentences,
    emptySections: content.empty.length,
    genericSections: content.generic.length,
    products: content.products,
    businessItems: content.businessItems,
    offlineReason: summary.extra.offlineReason ?? "",
  };
  rows.push({ ...row, trace: summary, content });
  console.log(
    `${b.id.padEnd(22)} ${row.path.padEnd(7)} ${String(Math.round(row.totalMs / 100) / 10).padStart(5)}s  calls ${row.calls} (failed ${row.failedCalls})  repairs ${row.repairs}  ` +
      `fallback pages ${row.fallbackPages}/${row.pages}  deadline ${row.deadlinePages.length}  gate -${row.gateRemoved}  empty ${row.emptySections}  generic ${row.genericSections}  ` +
      `products ${row.products}  items ${row.businessItems}${row.offlineReason ? `  (${row.offlineReason})` : ""}`,
  );
}

if (out) writeFileSync(out, JSON.stringify({ input, offline, budget, at: new Date().toISOString(), rows }, null, 2));
// Abandoned calls keep sockets open for up to the per-call timeout; do not wait for them.
process.exit(0);
