// Creates a signed-up owner's first site end to end: trial checks, site + membership + subscription,
// abuse signals, the AI build and the pages. Shared by the web signup and WhatsApp onboarding. Server only.
import type { SupabaseClient } from "@supabase/supabase-js";

import type { ColorChoice } from "@/lib/ai/setupPalette";
import { buildSite, buildSiteOffline, type BuildResult } from "@/lib/ai/siteBuilder";
import { sendLifecycleEmail } from "@/lib/billing/email.server";
import { businessKey, isDisposableEmail, normalizeEmail } from "@/lib/billing/identity";
import { canStartSite, evaluateTrialSignup } from "@/lib/billing/signupGuard";
import { collectPriorSignals, recordSignupSignal } from "@/lib/billing/signupSignals.server";
import { DAY_MS } from "@/lib/billing/subscriptionState";
import { listOwnedSites } from "@/lib/billing/subscriptions.server";
import { TRIAL_DAYS, type Interval, type Tier } from "@/lib/marketing/pricing";
import { briefFromAnswers, finishTrialBuild, type SignupAnswers } from "@/lib/signup/fallbackSite";
import type { ParsedDetails } from "@/lib/signup/ownerDetails";
import { insertTrialSite, persistTrialSite } from "@/lib/signup/persistTrialSite.server";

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

export async function createTrialSite(db: SupabaseClient, i: TrialSiteInput): Promise<TrialSiteResult> {
  let owned;
  try {
    owned = await listOwnedSites(db, i.userId);
  } catch {
    return { ok: false, status: 500, error: "Could not check your account. Please try again." };
  }
  // A retry after a dropped connection returns the site that was just created.
  const recent = owned.find((o) => Date.now() - Date.parse(o.createdAt) < 10 * 60_000 && (o.status === "trialing" || o.status === "paused"));
  if (recent) return { ok: true, siteId: recent.siteId, slug: recent.slug, usedAi: false, warnings: [], trial: recent.status === "trialing", reused: true };

  const start = canStartSite(owned);
  if (!start.ok) return { ok: false, status: 409, error: start.error };

  const email = normalizeEmail(i.email);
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
    if (!verdict.allow) return { ok: false, status: verdict.status, error: verdict.error };
    flags = verdict.flags;
  }

  const created = await insertTrialSite(db, i.answers.businessName, i.templateKey);
  if (!created) return { ok: false, status: 500, error: "Could not create your site. Please try again." };
  const { siteId, slug } = created;
  const rollback = async () => {
    const { error } = await db.from("sites").delete().eq("id", siteId);
    if (error) console.error("[signup] rollback failed", siteId, error.message);
  };

  const { error: memberErr } = await db.from("site_members").insert({ site_id: siteId, user_id: i.userId, role: "owner" });
  if (memberErr) {
    await rollback();
    return { ok: false, status: 500, error: "Could not create your site. Please try again." };
  }

  const now = Date.now();
  const { error: subErr } = await db.from("site_subscriptions").insert({
    site_id: siteId,
    owner_id: i.userId,
    tier: i.tier,
    interval: i.interval,
    status: start.trial ? "trialing" : "paused",
    trial_ends_at: start.trial ? new Date(now + TRIAL_DAYS * DAY_MS).toISOString() : null,
    paused_at: start.trial ? null : new Date(now).toISOString(),
    flagged: flags.length ? flags.join(",") : null,
  });
  if (subErr) {
    await rollback();
    return subErr.code === "23505"
      ? { ok: false, status: 409, error: "You already have a site on a free trial." }
      : { ok: false, status: 500, error: "Could not create your site. Please try again." };
  }

  // Recorded before the slow AI build so parallel signups with the same email see it and a lost row can't allow a second trial.
  if (start.trial && !(await recordSignupSignal(db, { ...keys, userId: i.userId, siteId, flags }))) {
    await rollback();
    return { ok: false, status: 503, error: "Signup is not available right now." };
  }

  if (i.createdVia) {
    // Migration 022 column; best effort so signup never fails on it.
    const { error } = await db.from("sites").update({ created_via: i.createdVia }).eq("id", siteId);
    if (error && error.code !== "42703" && error.code !== "PGRST204") console.error("[signup] created_via not recorded", error.message);
  }

  // Pages the AI finishes inside the budget keep its copy; the rest are written from the owner's answers.
  // Never the template's sample business: that published car dealers' stock under a tech firm's name.
  const details = i.details ?? { kind: "empty" as const };
  const input = { state: briefFromAnswers(i.answers, i.email, details), templateOverride: i.templateKey };
  let result: BuildResult;
  let usedAi = true;
  try {
    result = await withTimeout(buildSite(input, { deadline: Date.now() + i.aiBudgetMs }), i.aiBudgetMs + 5_000);
  } catch (err) {
    usedAi = false;
    console.warn("[signup] AI build failed, writing the site from the owner's answers", err instanceof Error ? err.message : "error");
    result = await buildSiteOffline(input);
  }
  const build = { templateKey: i.templateKey, profile: result.profile, pages: result.pages, extraPages: result.extraPages };
  const warnings = await persistTrialSite(db, siteId, finishTrialBuild(build, details, i.color ?? null), { publish: i.publish !== false });

  if (start.trial) await sendLifecycleEmail(db, siteId, "welcome");
  return { ok: true, siteId, slug, usedAi, warnings, trial: start.trial, reused: false };
}
