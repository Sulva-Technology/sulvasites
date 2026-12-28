// Creates a signed-up owner's first site end to end: trial checks, site + membership + subscription,
// abuse signals, the AI build and the pages. Shared by the web signup and WhatsApp onboarding. Server only.
import type { SupabaseClient } from "@supabase/supabase-js";
import { createHmac } from "node:crypto";

import { reportProblem } from "@/lib/alerts/report.server";
import { BuildTrace, traceLogLine } from "@/lib/ai/buildTrace";
import type { ColorChoice } from "@/lib/ai/setupPalette";
import { buildSite, buildSiteOffline, type BuildResult } from "@/lib/ai/siteBuilder";
import { sendLifecycleEmail } from "@/lib/billing/email.server";
import { businessKey, isDisposableEmail, normalizeEmail } from "@/lib/billing/identity";
import { canStartSite, evaluateTrialSignup, IP_HOURLY_LIMIT, isUnlimitedBuilder } from "@/lib/billing/signupGuard";
import { collectPriorSignals } from "@/lib/billing/signupSignals.server";
import { DAY_MS } from "@/lib/billing/subscriptionState";
import { listOwnedSites } from "@/lib/billing/subscriptions.server";
import { placeNewSite } from "@/lib/marketplace/marketplace.server";
import { TRIAL_DAYS, type Interval, type Tier } from "@/lib/marketing/pricing";
import { briefFromAnswers, finishTrialBuild, type SignupAnswers } from "@/lib/signup/fallbackSite";
import type { ParsedDetails } from "@/lib/signup/ownerDetails";
import { validatePageData } from "@/lib/pageSchema";
import { safeSlug } from "@/lib/reservedSlugs";
import { shopOnByDefault } from "@/lib/shop/autoEnable";
import { startingItems, type StartingItems } from "@/lib/signup/startingItems";

export type TrialSiteInput = {
  userId: string;
  email: string;
  answers: SignupAnswers;
  templateKey: string;
  tier: Tier;
  interval: Interval;
  details?: ParsedDetails;
  color?: ColorChoice | null;
  /** Hashed device and network signals (see signupSignals.server.ts). */
  deviceHash: string;
  ipHash: string;
  /** Milliseconds the AI build may take before the site is written from the answers instead. */
  aiBudgetMs: number;
  /** false: write the pages but leave the site a draft until the owner says publish. */
  publish?: boolean;
  createdVia?: "dashboard" | "whatsapp";
  attemptId?: string;
  /** The owner asked to be listed on the marketplace when it opens. */
  joinMarketplace?: boolean;
  /** Set only by a server route that has checked who is asking: no trial rules, site is comped. */
  unlimited?: boolean;
};

export type TrialSiteResult =
  | { ok: true; siteId: string; slug: string; usedAi: boolean; warnings: string[]; trial: boolean; reused: boolean }
  | { ok: false; status: number; error: string };

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), ms);
    p.then(
      (v) => { clearTimeout(t); resolve(v); },
      (e) => { clearTimeout(t); reject(e); },
    );
  });
}

/** Puts what the owner sells in their Shop or price-list tab. Returns a sentence for the owner when that failed. */
async function saveStartingItems(db: SupabaseClient, siteId: string, s: StartingItems): Promise<string | null> {
  const rows = s.products.length ? { table: "products", data: s.products } : { table: "business_items", data: s.items };
  if (!rows.data.length) return null;
  // One insert, so it is all or nothing. The site is already saved: this never fails the signup.
  const { error } = await db.from(rows.table).insert(rows.data.map((r) => ({ ...r, site_id: siteId })));
  if (!error) return null;
  console.error("[signup] starting items failed", rows.table, error.code);
  return "We couldn't save your items and prices. Please add them from your dashboard.";
}

export async function createTrialSite(db: SupabaseClient, i: TrialSiteInput): Promise<TrialSiteResult> {
  const secret = process.env.SIGNUP_SECRET;
  if (!secret) return { ok: false, status: 503, error: "Signup is not available right now." };
  const requestKey = createHmac("sha256", secret).update(JSON.stringify([
    i.attemptId ?? null, i.createdVia, i.answers, i.templateKey, i.tier, i.interval, i.details, i.color, i.publish !== false,
  ])).digest("hex");
  async function previousBuild(): Promise<TrialSiteResult | null> {
    const lookup = await db.from("signup_build_receipts").select("site_id, used_ai, trial, warnings, site:sites!inner(slug)")
      .eq("user_id", i.userId).eq("request_key", requestKey).maybeSingle();
    if (lookup.error) return { ok: false, status: 503, error: "Could not confirm your previous build. Please try again." };
    if (!lookup.data) return null;
    const row = lookup.data as unknown as { site_id: string; used_ai: boolean; trial: boolean; warnings: string[]; site: { slug: string } };
    return { ok: true, siteId: row.site_id, slug: row.site.slug, usedAi: row.used_ai, trial: row.trial, warnings: row.warnings, reused: true };
  }
  const previous = await previousBuild();
  if (previous) return previous;
  let owned;
  try {
    owned = await listOwnedSites(db, i.userId);
  } catch {
    return { ok: false, status: 500, error: "Could not check your account. Please try again." };
  }
  const email = normalizeEmail(i.email);
  const unlimited = i.unlimited === true || isUnlimitedBuilder(email, process.env.UNLIMITED_BUILDER_EMAILS);

  const start = canStartSite(owned, unlimited);
  if (!start.ok) return (await previousBuild()) ?? { ok: false, status: 409, error: start.error };

  const keys = {
    emailKey: email,
    phoneKey: i.answers.whatsapp,
    deviceHash: i.deviceHash,
    ipHash: i.ipHash,
    businessKey: businessKey(i.answers.businessName, i.answers.city),
  };

  let flags: string[] = [];
  if (start.trial) {
    let prior;
    try {
      prior = await collectPriorSignals(db, keys);
    } catch {
      return { ok: false, status: 503, error: "Signup is not available right now." };
    }
    const verdict = evaluateTrialSignup({ email, disposable: !!email && isDisposableEmail(email), prior });
    if (!verdict.allow) return (await previousBuild()) ?? { ok: false, status: verdict.status, error: verdict.error };
    flags = verdict.flags;
  }


  // Pages the AI finishes inside the budget keep its copy; the rest are written from the owner's answers.
  // Never the template's sample business: that published car dealers' stock under a tech firm's name.
  const details = i.details ?? { kind: "empty" as const };
  const input = { state: briefFromAnswers(i.answers, i.email, details), templateOverride: i.templateKey };
  let result: BuildResult;
  let usedAi = true;
  const trace = new BuildTrace();
  trace.extra.template = i.templateKey;
  trace.extra.details = details.kind;
  trace.extra.factsChars = input.state.facts.length;
  trace.extra.budgetMs = i.aiBudgetMs;
  try {
    result = await withTimeout(buildSite(input, { deadline: Date.now() + i.aiBudgetMs, trace }), i.aiBudgetMs + 5_000);
  } catch (err) {
    usedAi = false;
    trace.path = "offline";
    trace.extra.offlineReason = err instanceof Error && "code" in err ? String((err as { code: unknown }).code) : err instanceof Error && err.message === "timeout" ? "timeout" : "error";
    console.warn("[signup] AI build failed, writing the site from the owner's answers", err instanceof Error ? err.message : "error");
    await reportProblem({ what: "The AI site builder failed, so a new customer got the plain starter site", route: "signup", error: err });
    result = await buildSiteOffline(input);
  }
  if (result.quality) trace.gate = { ...result.quality };
  // Numbers only (stages, providers, page keys, counts): no business details reach the logs.
  console.info("[signup-build]", traceLogLine(trace.summary()));
  const build = { templateKey: i.templateKey, profile: result.profile, pages: result.pages, extraPages: result.extraPages };
  const starting = startingItems({
    templateKey: i.templateKey, sellOnline: input.state.shopIntent === true, details,
    pages: [...build.extraPages.map((page) => page.data), ...Object.values(build.pages)],
  });
  // One place to change a price: once the shop or price list holds them, the page text does not repeat them.
  const pricesSaved = starting.products.length > 0 || starting.items.some((item) => item.kind !== "project");
  const finished = finishTrialBuild(build, details, i.color ?? null, !pricesSaved);
  if (Object.values(finished.pages).some((page) => !validatePageData(page).ok)) {
    return { ok: false, status: 500, error: "Required content could not be built. Please try again." };
  }
  const extraPages = finished.extraPages.filter((page) => validatePageData(page.data).ok);
  const warnings = [
    ...(extraPages.length === finished.extraPages.length ? [] : ["Some optional pages were skipped because their content could not be built."]),
    ...starting.notes,
  ];
  const now = Date.now();
  const { data, error } = await db.rpc("complete_signup_build", {
    p_user: i.userId,
    p_request: requestKey,
    p_config: {
      slug: safeSlug(i.answers.businessName), template: i.templateKey, source: i.createdVia,
      tier: i.tier, interval: i.interval, status: start.trial ? "trialing" : start.comped ? "manual" : "paused",
      trialEndsAt: start.trial ? new Date(now + TRIAL_DAYS * DAY_MS).toISOString() : null,
      pausedAt: start.trial || start.comped ? null : new Date(now).toISOString(),
      flagged: flags.length ? flags.join(",") : null,
      hourlyLimit: IP_HOURLY_LIMIT,
      publish: i.publish !== false, enableShop: shopOnByDefault(i.templateKey) || starting.products.length > 0, usedAi, warnings,
    },
    p_build: { ...finished, extraPages, themeColors: finished.themeColors ? { [i.templateKey]: finished.themeColors } : undefined },
    p_signal: { email, phone: keys.phoneKey, device: keys.deviceHash, ip: keys.ipHash, business: keys.businessKey, flags },
  });
  if (error || !data) {
    if (error?.code === "SU409") return { ok: false, status: 409, error: error.message };
    if (error?.code === "SU429") return { ok: false, status: 429, error: error.message };
    console.error("[signup] atomic save failed", error?.code);
    return { ok: false, status: 500, error: "Could not save your site. Please try again." };
  }
  const completed = data as Omit<Extract<TrialSiteResult, { ok: true }>, "ok">;
  const itemsWarning = completed.reused ? null : await saveStartingItems(db, completed.siteId, starting);
  const placeWarning = completed.reused ? null : await placeNewSite(db, completed.siteId, i.userId, {
    ...i.answers, templateKey: i.templateKey, join: i.joinMarketplace === true,
  });
  if (completed.trial && !completed.reused) await sendLifecycleEmail(db, completed.siteId, "welcome");
  return { ok: true, ...completed, warnings: [...completed.warnings, ...[itemsWarning, placeWarning].filter((w) => w !== null)] };
}
