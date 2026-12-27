// Multi-stage site builder: PLAN -> PROFILE -> WRITE (page by page, with repair) -> FINISH
// (images + quality gate). Every stage is its own function so the API can run them in
// separate requests (Vercel timeouts) or all at once. Relative imports only.
import type { PageData } from "../pageSchema.ts";
import { fillSiteImages, hintWords, normalizeCategory, stripAiImageUrls, type PhotoCategory } from "../stockPhotos.ts";
import { slugify } from "../slugify.ts";
import { TEMPLATE_META } from "../../templates/meta.ts";
import { runAssistantTurn, type ChatFn } from "./assistant.ts";
import {
  hasEnoughToBuild,
  mergeBrief,
  normalizeBrief,
  normalizeMessages,
  type Brief,
  type ChatMessage,
} from "./brief.ts";
import type { BuildTrace } from "./buildTrace.ts";
import { GroqError, extractJson, type GroqChatOptions } from "./groq.server.ts";
import { aiChat, aiChatWithInfo, type AiChatResult } from "./llm.server.ts";
import { completeDraft, fallbackSeo, parsePageOutput } from "./pageContent.ts";
import { getPageJobs, type PageJob } from "./pagePlans.ts";
import {
  buildPagePrompt,
  buildPlanPrompt,
  buildProfilePrompt,
  buildRepairPrompt,
  type Prompt,
} from "./prompts/builders.ts";
import { getIndustry } from "./prompts/industries.ts";
import { BUDGETS as B, SAMPLING } from "./prompts/rules.ts";
import { applyQualityGate, cleanPromises, fitSentence, lintPage } from "./quality.ts";
import {
  MAX_SETUP_UPLOADS,
  MAX_STOCK_PICKS,
  UPLOAD_TOKEN,
  isAllowedStockUrl,
  placeOwnerImages,
  type ImageRef,
} from "./setupPhotos.ts";
import { industryFor, isTemplateKey, resolveTemplateChoice, type TemplateChoice } from "./templateChoice.ts";

export const MAX_REPAIR_ROUNDS = 2;

export type { ChatFn };
export type BuilderDeps = {
  chat?: ChatFn;
  onProgress?: (stage: string) => void;
  /** Epoch ms. AI calls still running then are abandoned and the pages left are written from the brief. */
  deadline?: number;
  /** Records timings, providers and fallbacks for this build (buildSite only). */
  trace?: BuildTrace;
};

export type SitePlan = {
  brief: Brief;
  templateKey: string;
  reason: string;
  alternatives: TemplateChoice["alternatives"];
  photoCategory: PhotoCategory;
  source: TemplateChoice["source"];
  /** Page keys the pipeline will write, in order. */
  pages: Array<{ key: string; label: string; kind: "core" | "extra" }>;
};

export type SiteProfile = {
  business_name: string;
  tagline: string | null;
  description: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  whatsapp: string | null;
  socials: { instagram: string | null; facebook: string | null; twitter: string | null; tiktok: string | null; hours?: string | null };
};

export type PageResult = {
  key: string;
  data: PageData;
  repairRounds: number;
  fallbackTypes: string[];
  /** True when the model never produced usable output for this page. */
  aiFailed: boolean;
};

export type BuildResult = {
  templateKey: string;
  templateName: string;
  reason: string;
  alternatives: TemplateChoice["alternatives"];
  photoCategory: PhotoCategory;
  slugSuggestion: string;
  profile: SiteProfile;
  pages: { home: PageData; about: PageData; contact: PageData };
  extraPages: Array<{ key: string; label: string; data: PageData }>;
  notes: string[];
  /** What the quality gate changed: fixes of any kind, and sentences it removed. */
  quality?: { fixes: number; removedSentences: number };
};

// Errors the pipeline must surface instead of papering over with fallback copy.
// rate_limited is retried by the caller (the browser for staged builds, patientChat for buildSite).
const HARD_ERRORS: GroqError["code"][] = ["not_configured", "bad_key", "rate_limited"];

function isHardError(e: unknown): e is GroqError {
  return e instanceof GroqError && HARD_ERRORS.includes(e.code);
}

// ---------- stage 1: plan ----------

export async function planSite(
  input: { messages?: unknown; state?: unknown; templateOverride?: string | null },
  deps: BuilderDeps = {},
): Promise<SitePlan> {
  const chat = deps.chat ?? aiChat;
  const messages: ChatMessage[] = normalizeMessages(input.messages);
  let brief = normalizeBrief(input.state);

  // A raw paragraph (or any transcript) with no usable state: extract the brief first.
  if (messages.length > 0 && !hasEnoughToBuild(brief)) {
    const turn = await runAssistantTurn({ messages, state: brief }, { chat });
    brief = mergeBrief(brief, turn.state);
  }
  if (!brief.businessName && !brief.whatTheyDo) {
    throw new Error(
      "Not enough information to build a site. Start your brief with the business (or person's) name on the first line and what they do on the second.",
    );
  }
  if (!brief.businessName) brief.businessName = "My Business";

  // Even with an override the model is asked once, because it also picks the photo category.
  let raw: unknown = null;
  {
    try {
      const { system, user } = buildPlanPrompt(brief);
      raw = extractJson(await chat({ system, user, json: true, task: "site", ...SAMPLING.plan }));
    } catch (e) {
      if (isHardError(e)) throw e;
      raw = null; // invalid JSON or transient upstream trouble: deterministic fallback below
    }
  }
  const choice = resolveTemplateChoice(raw, brief, input.templateOverride);
  return {
    brief,
    templateKey: choice.templateKey,
    reason: choice.reason,
    alternatives: choice.alternatives,
    photoCategory: choice.photoCategory,
    source: choice.source,
    pages: getPageJobs(choice.templateKey, brief).map((j) => ({ key: j.key, label: j.label, kind: j.kind })),
  };
}

/** Rebuilds a trusted plan from client-supplied JSON (the server never trusts page lists or keys). */
export function rehydratePlan(raw: unknown): SitePlan {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const templateKey = isTemplateKey(r.templateKey) ? r.templateKey : "t1";
  const brief = normalizeBrief(r.brief);
  if (!brief.businessName) brief.businessName = "My Business";
  const category = normalizeCategory(r.photoCategory);
  return {
    brief,
    templateKey,
    reason: typeof r.reason === "string" ? r.reason.slice(0, 200) : "",
    alternatives: [],
    photoCategory: category === "general" && r.photoCategory !== "general" ? industryFor(brief, templateKey).photoCategory : category,
    source: "user",
    pages: getPageJobs(templateKey, brief).map((j) => ({ key: j.key, label: j.label, kind: j.kind })),
  };
}

// ---------- stage 2: profile ----------

export function profileFromBrief(brief: Brief, tagline: string, description: string): SiteProfile {
  const c = brief.contact;
  const n = (v: string) => v.trim() || null;
  return {
    business_name: brief.businessName,
    tagline: n(fitSentence(tagline, B.tagline)),
    description: n(fitSentence(description, B.profileDescription)),
    address: n(c.address),
    phone: n(c.phone),
    email: n(c.email),
    whatsapp: n(c.whatsapp),
    socials: { instagram: n(c.instagram), facebook: n(c.facebook), twitter: n(c.twitter), tiktok: n(c.tiktok) },
  };
}

export async function writeProfile(plan: SitePlan, deps: BuilderDeps = {}): Promise<SiteProfile> {
  const chat = deps.chat ?? aiChat;
  const { brief } = plan;
  let tagline = "";
  let description = "";
  try {
    const { system, user } = buildProfilePrompt(brief, plan.templateKey);
    const parsed = extractJson(await chat({ system, user, json: true, task: "site", ...SAMPLING.profile })) as Record<string, unknown>;
    tagline = typeof parsed.tagline === "string" ? parsed.tagline.replace(/\.+$/, "") : "";
    description = typeof parsed.description === "string" ? parsed.description : "";
  } catch (e) {
    if (isHardError(e)) throw e;
  }
  if (!tagline) tagline = brief.whatTheyDo;
  if (!description) description = brief.whatTheyDo ? `${brief.businessName}: ${brief.whatTheyDo}${brief.location ? ` in ${brief.location}` : ""}.` : "";
  return profileFromBrief(brief, tagline, description);
}

// ---------- stage 3: write one page, with validate + repair ----------

export async function writePage(plan: SitePlan, key: string, deps: BuilderDeps = {}, avoid: string[] = []): Promise<PageResult> {
  const chat = deps.chat ?? aiChat;
  const job = getPageJobs(plan.templateKey, plan.brief).find((j) => j.key === key);
  if (!job) throw new Error(`Unknown page '${key}' for this template.`);
  return generatePage(job, plan, chat, avoid);
}

async function generatePage(job: PageJob, plan: SitePlan, chat: ChatFn, avoid: string[]): Promise<PageResult> {
  const { brief, templateKey } = plan;
  const base: Prompt = buildPagePrompt({ brief, templateKey, job, avoid });
  const defaults = { ctaText: fitSentence(industryFor(brief, templateKey).ctas[0] ?? "Get in touch", B.heroCta) };

  let prompt = base;
  let best: { draft: ReturnType<typeof parsePageOutput>; score: number } | null = null;
  let repairRounds = 0;
  let aiFailed = true;

  for (let round = 0; round <= MAX_REPAIR_ROUNDS; round++) {
    let text: string;
    try {
      text = await chat({ ...prompt, json: true, task: "site", ...(round === 0 ? SAMPLING.write : SAMPLING.repair) });
    } catch (e) {
      if (isHardError(e)) throw e;
      break; // upstream trouble after the core's own retries: use what we have, then fallback
    }

    let errors: string[] = [];
    let draft: ReturnType<typeof parsePageOutput> | null = null;
    try {
      draft = parsePageOutput(job, extractJson(text), defaults);
      errors = [...draft.errors];
      const partial: PageData = { seo: draft.seo, sections: draft.slots.filter((s): s is NonNullable<typeof s> => !!s) };
      errors.push(...lintPage(partial, brief).map((i) => i.message));
    } catch {
      errors = ["Your answer was not valid JSON. Return ONE JSON object only, with no text around it."];
    }

    if (draft) {
      aiFailed = false;
      const score = errors.length + draft.slots.filter((s) => !s).length * 3;
      if (!best || score < best.score) best = { draft, score };
    }
    if (errors.length === 0) break;
    if (round < MAX_REPAIR_ROUNDS) {
      repairRounds++;
      prompt = buildRepairPrompt(base, text, errors);
    }
  }

  const draft = best?.draft ?? {
    seo: fallbackSeo(job, brief),
    slots: job.sections.map(() => null),
    errors: [],
  };
  const { data, fallbackTypes } = completeDraft(job, draft, brief, templateKey);
  return { key: job.key, data, repairRounds, fallbackTypes, aiFailed };
}

// ---------- stage 4: finish (images, quality gate, notes) ----------

export type FinishOptions = {
  /** Stock photos the owner picked; only isAllowedStockUrl() urls are used. */
  preferred?: ImageRef[];
  /** Number of owner uploads; each becomes an "upload:N" gallery placeholder. */
  uploadSlots?: number;
};

export function finishSite(plan: SitePlan, profile: SiteProfile, results: PageResult[], opts: FinishOptions = {}): BuildResult {
  const jobs = getPageJobs(plan.templateKey, plan.brief);
  const labels = Object.fromEntries(jobs.map((j) => [j.key, j.label]));
  const extraKeys = jobs.filter((j) => j.kind === "extra").map((j) => j.key);
  const byKey: Record<string, PageData> = {};
  for (const j of jobs) {
    const r = results.find((x) => x.key === j.key);
    byKey[j.key] = r ? r.data : completeDraft(j, { seo: fallbackSeo(j, plan.brief), slots: j.sections.map(() => null), errors: [] }, plan.brief, plan.templateKey).data;
  }

  const gated = applyQualityGate(stripAiImageUrls(byKey), { brief: plan.brief, templateKey: plan.templateKey, extraKeys, labels });
  const hints = hintWords(plan.brief.whatTheyDo, plan.brief.services.join(" "));
  const slots = Math.max(0, Math.min(MAX_SETUP_UPLOADS, Math.floor(Number(opts.uploadSlots) || 0)));
  const owner: ImageRef[] = [...Array(slots).keys()]
    .map((i) => ({ url: `${UPLOAD_TOKEN}${i}`, alt: `${plan.brief.businessName} photo ${i + 1}` }))
    .concat((opts.preferred ?? []).filter((p) => isAllowedStockUrl(p?.url)).slice(0, MAX_STOCK_PICKS).map((p) => ({ url: p.url, alt: p.alt || plan.brief.businessName })));
  const withImages = fillSiteImages(placeOwnerImages(gated.pages, owner), plan.photoCategory, plan.brief.businessName, hints);

  const notes: string[] = [];
  const meta = TEMPLATE_META.find((t) => t.key === plan.templateKey);
  const industry = getIndustry(plan.templateKey);
  if (industry.shop) {
    notes.push("This is an online shop template. No products or prices were invented: add your real products in the Shop tab.");
  }
  if (!plan.brief.contact.phone && !plan.brief.contact.whatsapp && !plan.brief.contact.email) {
    notes.push("No phone, WhatsApp or email was given, so none is shown. Add them in the site's business profile.");
  }
  if (jobs.some((j) => j.sections.includes("team"))) {
    notes.push("Team entries use job titles instead of names. Replace them with your real team and photos.");
  }
  notes.push("Testimonials and partner logos were not generated, so nothing is made up. Add real ones later.");
  notes.push(
    owner.length
      ? "Your photos and picks are used first; remaining slots use matching stock photos."
      : "Photos are stock images matched to your business. Swap in your own when you have them.",
  );
  const failed = results.filter((r) => r.aiFailed).map((r) => labels[r.key] ?? r.key);
  if (failed.length) notes.push(`The AI was unavailable for: ${failed.join(", ")}. Those pages use simple placeholder copy; run "AI content" on the site to improve them.`);
  const fb = results.filter((r) => !r.aiFailed && r.fallbackTypes.length);
  if (fb.length) notes.push(`Some sections (${[...new Set(fb.flatMap((r) => r.fallbackTypes))].join(", ")}) could not be validated and use simple generic copy.`);

  const core = (k: "home" | "about" | "contact") => withImages[k]!;
  return {
    templateKey: plan.templateKey,
    templateName: meta ? `${meta.name} — ${meta.category}` : plan.templateKey,
    reason: plan.reason,
    alternatives: plan.alternatives,
    photoCategory: plan.photoCategory,
    slugSuggestion: slugify(plan.brief.businessName) || "my-site",
    profile: {
      ...profile,
      tagline: profile.tagline && cleanPromises(profile.tagline, plan.brief),
      description: (profile.description && cleanPromises(profile.description, plan.brief)) || plan.brief.whatTheyDo,
    },
    pages: { home: core("home"), about: core("about"), contact: core("contact") },
    extraPages: jobs.filter((j) => j.kind === "extra").map((j) => ({ key: j.key, label: j.label, data: withImages[j.key]! })),
    notes,
    quality: { fixes: gated.fixes, removedSentences: gated.removedSentences },
  };
}

// ---------- all stages ----------

function waitFromError(e: GroqError): number {
  const secs = Number(e.detail?.match(/try again in ([\d.]+)s/i)?.[1]);
  return Math.min(Number.isFinite(secs) && secs > 0 ? Math.ceil(secs * 1000) + 500 : 15000, 40000);
}

/** For one-shot builds: wait out token-per-minute limits instead of failing. */
export function patientChat(chat: ChatFn, sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)), tries = 4): ChatFn {
  return async (opts) => {
    for (let i = 1; ; i++) {
      try {
        return await chat(opts);
      } catch (e) {
        if (!(e instanceof GroqError) || e.code !== "rate_limited" || i >= tries) throw e;
        await sleep(waitFromError(e));
      }
    }
  };
}

const OUT_OF_TIME = "AI time budget used up";

/**
 * Stops waiting on the AI at the deadline. The pipeline treats that like any upstream failure, so
 * pages already written keep the AI copy and the rest get plain copy from the owner's own brief.
 */
export function withDeadline(chat: ChatFn, deadline: number, onTimeout: () => void = () => {}): ChatFn {
  return (opts) => {
    const left = deadline - Date.now();
    if (left <= 0) {
      onTimeout();
      return Promise.reject(new Error(OUT_OF_TIME));
    }
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => {
        onTimeout();
        reject(new Error(OUT_OF_TIME));
      }, left);
      chat(opts).then(
        (v) => { clearTimeout(t); resolve(v); },
        (e) => { clearTimeout(t); reject(e); },
      );
    });
  };
}

type ChatInfoFn = (opts: GroqChatOptions) => Promise<AiChatResult | { text: string; provider: string; model: string; attempts?: AiChatResult["attempts"]; upstream?: string }>;

/** Times each call and records which provider answered (labels are stage names, never owner text). */
function tracedChat(base: ChatInfoFn, label: string, trace: BuildTrace): ChatFn {
  return async (opts) => {
    const t0 = Date.now();
    try {
      const r = await base(opts);
      trace.call({ label, provider: r.provider, model: r.model, ms: Date.now() - t0, ok: true, attempts: r.attempts, ...(r.upstream ? { upstream: r.upstream } : {}) });
      return r.text;
    } catch (e) {
      const attempts = (e as { attempts?: AiChatResult["attempts"] } | null)?.attempts;
      const last = attempts?.at(-1);
      trace.call({
        label,
        provider: last?.provider ?? "none",
        model: last?.model ?? "none",
        ms: Date.now() - t0,
        ok: false,
        error: e instanceof GroqError ? e.code : "error",
        attempts,
      });
      throw e;
    }
  };
}

export async function buildSite(
  input: { messages?: unknown; state?: unknown; templateOverride?: string | null },
  deps: BuilderDeps = {},
): Promise<BuildResult> {
  const progress = deps.onProgress ?? (() => {});
  const trace = deps.trace;
  const custom = deps.chat;
  const base: ChatInfoFn = custom ? async (o) => ({ text: await custom(o), provider: "custom", model: "custom" }) : aiChatWithInfo;
  const deadline = deps.deadline;
  // One chat per stage, so the trace knows which page each call (and each deadline hit) belongs to.
  const chatFor = (label: string): ChatFn => {
    const inner: ChatFn = trace ? tracedChat(base, label, trace) : custom ?? aiChat;
    const patient = patientChat(inner);
    return deadline ? withDeadline(patient, deadline, () => trace?.deadline(label)) : patient;
  };
  const stage = async <T>(name: string, run: () => Promise<T>): Promise<T> => {
    trace?.begin(name);
    try {
      return await run();
    } finally {
      trace?.end(name);
    }
  };
  progress("plan");
  const plan = await stage("plan", () => planSite(input, { ...deps, chat: chatFor("plan") }));
  progress("profile");
  const profile = await stage("profile", () => writeProfile(plan, { ...deps, chat: chatFor("profile") }));
  const timedPage = async (key: string, avoid: string[]) => {
    const t0 = Date.now();
    const r = await writePage(plan, key, { ...deps, chat: chatFor(`page:${key}`) }, avoid);
    trace?.page({ key, ms: Date.now() - t0, repairRounds: r.repairRounds, aiFailed: r.aiFailed, fallbackSections: r.fallbackTypes });
    return r;
  };

  const results: PageResult[] = [];
  const avoid: string[] = [];
  const track = (page: PageData) => {
    for (const s of page.sections) {
      if (s.type === "hero") avoid.push(s.headline);
      if (s.type === "use_cases") avoid.push(s.title);
      if (s.type === "richtext") avoid.push(s.title);
    }
  };
  await stage("core", async () => {
    for (const p of plan.pages.filter((x) => x.kind === "core")) {
      progress(`page:${p.key}`);
      const r = await timedPage(p.key, avoid);
      results.push(r);
      track(r.data);
    }
  });
  const extras = plan.pages.filter((x) => x.kind === "extra");
  await stage("extras", async () => {
    for (let i = 0; i < extras.length; i += 3) {
      const batch = extras.slice(i, i + 3);
      batch.forEach((p) => progress(`page:${p.key}`));
      const written = await Promise.all(batch.map((p) => timedPage(p.key, avoid)));
      results.push(...written);
      for (const r of written) track(r.data);
    }
  });
  progress("finish");
  trace?.begin("finish");
  const result = finishSite(plan, profile, results);
  trace?.end("finish");
  if (trace && result.quality) trace.gate = { ...result.quality };
  return result;
}

/**
 * The whole site written from the owner's own words with no AI call, for when the AI is down.
 * Never another business's sample content: every page names this business and what it does.
 */
export function buildSiteOffline(input: { state?: unknown; templateOverride?: string | null }): Promise<BuildResult> {
  return buildSite(input, {
    chat: async () => {
      throw new Error("AI unavailable");
    },
  });
}
