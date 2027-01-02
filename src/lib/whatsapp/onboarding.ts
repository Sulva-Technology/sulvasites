// Phase 3: a new business builds its website entirely in WhatsApp. The setup questions run as a
// conversation, the email is verified with a code, the site is built as a draft, and the owner taps
// Publish. "agent" at any point hands the chat to a person. Pure: all IO through `deps`.
// Relative imports only (Node test runner).
import { isDisposableEmail } from "../billing/identity.ts";
import { suggestTemplates } from "../signup/suggest.ts";
import { interviewQuestions } from "../signup/interview.ts";
import { MAX_PRICE_LIST_CHARS, displayPrice, parsePriceList } from "../signup/priceList.ts";
import { hashCode } from "./linkCodes.ts";
import type { SendResult } from "./inbound.ts";
import type { ButtonEvent, InboundEvent } from "./webhookPayload.ts";

export const EMAIL_CODE_TTL_MS = 15 * 60_000;
export const MAX_EMAIL_CODE_TRIES = 5;
export const MAX_BAD_ANSWERS = 3;

export type OnboardStep = "welcome" | "name" | "what" | "city" | "sell" | "offer" | "email" | "email_code" | "building" | "review" | "done";

export type OnboardState = {
  step: OnboardStep;
  businessName?: string;
  whatTheyDo?: string;
  city?: string;
  sellOnline?: boolean;
  /** What they sell and for how much, as typed. */
  offer?: string;
  email?: string;
  codeHash?: string;
  codeExpiresAt?: string;
  codeTries?: number;
  badAnswers?: number;
  siteId?: string;
  startedAt?: string;
};

export type BuiltSite = { siteId: string; slug: string; templateKey: string; templateName: string; siteUrl: string; designUrl: string; usedAi: boolean; /** What still needs the owner: hidden products, rooms to count. */ notes?: string[] };

export interface OnboardDeps {
  now(): number;
  origin: string;
  pepper: string;
  sendText(to: string, body: string, kind: string): Promise<SendResult>;
  sendButtons(to: string, body: string, buttons: { id: string; title: string }[], kind: string): Promise<SendResult>;
  loadState(phone: string): Promise<OnboardState | null>;
  saveState(phone: string, s: OnboardState | null): Promise<void>;
  newCode(): string;
  sendEmailCode(email: string, code: string): Promise<boolean>;
  /** Creates (or finds) the account for a verified email, links the phone, builds the draft site. */
  buildSite(i: { phone: string; email: string; businessName: string; whatTheyDo: string; city: string; sellOnline: boolean; /** What they sell, as typed; "" when skipped. */ offer: string }): Promise<{ ok: true; site: BuiltSite } | { ok: false; error: string }>;
  /** Publishes a draft site the phone's linked user owns. */
  publishSite(phone: string, siteId: string): Promise<{ ok: true; siteUrl: string } | { ok: false; error: string }>;
  handoff(phone: string, reason: "requested" | "confused" | "onboarding", note: string): Promise<void>;
  /** Tells the owner how to sign in to the dashboard (sets a password via email). */
  loginHelp(email: string): string;
}

export const ONBOARD_COPY = {
  welcome:
    "Hi 👋 This is Sulva Sites. I can build your business website right here on WhatsApp in a few minutes, free for 7 days.",
  account: (origin: string) => `To connect an existing account, sign in at ${origin}/login, open your site, then the WhatsApp tab, and tap Link WhatsApp.`,
  askName: "Great! What's your business called?",
  askWhat: "What does your business do? One line is perfect, e.g. \"Custom cakes and small chops for parties\".",
  askCity: "Which city or area are you in?",
  askSell: "Do you want to sell products or take orders online?",
  askOffer: (ask: string, example: string) => `${ask}\n\nSend each one on its own line with the price, like this:\n${example}\n\nI'll put them on your website, so you never type them twice. Send SKIP to do it later.`,
  gotOffer: (list: string) => `Here's what I have:\n${list}\n\nSend more, or tap Done.`,
  badOffer: "I couldn't read a list there. Put each thing you sell on its own line, e.g. \"Chocolate cake 15k\". Or send SKIP.",
  askEmail: "Last step: what's your email address? I'll send a code to confirm it, and it's how you'll sign in to your dashboard.",
  badName: "Please send your business name (2 to 80 characters).",
  badWhat: "Please tell me in a few words what your business does.",
  badCity: "Please send your city or area.",
  badSell: "Please tap Yes or No.",
  badEmail: "That doesn't look like an email address. Please check it and send it again.",
  disposableEmail: "Please use a permanent email address, not a temporary inbox.",
  codeSent: (email: string) => `I've sent a 6-digit code to ${email}. Send it here. (Check spam if you don't see it.) Wrong email? Send CHANGE.`,
  codeWrong: "That code doesn't match. Please check the email and try again.",
  codeExpired: "That code has expired. I've sent a new one.",
  codeLocked: "Too many wrong codes. I've asked a person from our team to help you here.",
  emailFailed: "I couldn't send the email just now. I've asked a person from our team to help you here.",
  building: "✅ Email confirmed. Building your website now. This takes about a minute…",
  built: (b: BuiltSite) =>
    `Your website is ready to preview!\n\nDesign: ${b.templateName} (see it: ${b.designUrl})\nYour address: ${b.siteUrl}\n\nTap Publish to put it live, or tell me what to change first.`,
  buildFailed: (why: string) => `I couldn't build your site: ${why}`,
  published: (url: string, login: string) =>
    `🎉 You're live: ${url}\n\nTo change anything, just message me here, e.g. "add my opening hours".\n${login}`,
  publishFailed: (why: string) => `I couldn't publish: ${why}`,
  changeFirst: "Sure. Tell me what to change, for example \"make the tagline more fun\" or \"add a menu page\".",
  handedOff: "Thanks! A person from Sulva Sites will reply here shortly. Send BOT any time to go back to me.",
  tooManyBad: "I'm having trouble understanding. I've asked a person from our team to help you here.",
  cancelled: "No problem, I've stopped. Send any message to start again.",
};

const AGENT = /^(agent|human|person|support|help me|talk to (a )?(person|human|someone))$/i;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;

function clean(s: string, max: number): string {
  return s.replace(/\s+/g, " ").trim().slice(0, max);
}

function textOf(ev: InboundEvent): string | null {
  return ev.type === "text" ? ev.text : null;
}

/** Is this button one the onboarding flow owns? (They can arrive after the phone is linked.) */
export function isOnboardButton(payload: string): boolean {
  return payload.startsWith("onb:");
}

/** The price question worded for their trade, as the website signup words it. */
function offerQuestion(s: OnboardState): string {
  const answers = { businessName: s.businessName ?? "", whatTheyDo: s.whatTheyDo ?? "", city: s.city ?? "", whatsapp: "", sellOnline: s.sellOnline === true };
  const q = interviewQuestions({ ...answers, templateKey: suggestTemplates(answers)[0] ?? "t1" })[0]!;
  return ONBOARD_COPY.askOffer(q.ask, q.example);
}

const OFFER_BUTTONS = [{ id: "onb:offer:done", title: "Done" }, { id: "onb:offer:again", title: "Start the list again" }];

/** What we understood, so a misread price is caught here and not on the live site. */
function offerList(offer: string): string {
  const { items } = parsePriceList(offer);
  const lines = items.map((i) => `• ${i.name}: ${i.price ? displayPrice(i.price) : "no price"}`);
  const shown = lines.slice(0, 15);
  return [...shown, ...(lines.length > shown.length ? [`…and ${lines.length - shown.length} more`] : [])].join("\n").slice(0, 900);
}

async function afterSell(phone: string, s: OnboardState, sellOnline: boolean, deps: OnboardDeps): Promise<void> {
  const next: OnboardState = { ...s, step: "offer", sellOnline, offer: undefined, badAnswers: 0 };
  await deps.saveState(phone, next);
  await deps.sendButtons(phone, offerQuestion(next).slice(0, 1024), [{ id: "onb:offer:skip", title: "Skip" }], "onboard");
}

async function afterOffer(phone: string, s: OnboardState, deps: OnboardDeps): Promise<void> {
  await deps.saveState(phone, { ...s, step: "email", badAnswers: 0 });
  await ask(phone, "email", deps);
}

async function ask(phone: string, step: OnboardStep, deps: OnboardDeps): Promise<void> {
  if (step === "name") await deps.sendText(phone, ONBOARD_COPY.askName, "onboard");
  else if (step === "what") await deps.sendText(phone, ONBOARD_COPY.askWhat, "onboard");
  else if (step === "city") await deps.sendText(phone, ONBOARD_COPY.askCity, "onboard");
  else if (step === "sell") await deps.sendButtons(phone, ONBOARD_COPY.askSell, [{ id: "onb:sell:yes", title: "Yes" }, { id: "onb:sell:no", title: "No" }], "onboard");
  else if (step === "email") await deps.sendText(phone, ONBOARD_COPY.askEmail, "onboard");
}

async function welcome(phone: string, deps: OnboardDeps): Promise<void> {
  await deps.saveState(phone, { step: "welcome", startedAt: new Date(deps.now()).toISOString() });
  await deps.sendButtons(
    phone,
    ONBOARD_COPY.welcome,
    [
      { id: "onb:start", title: "Build my website" },
      { id: "onb:account", title: "I have an account" },
      { id: "onb:agent", title: "Talk to a person" },
    ],
    "onboard",
  );
}

async function handOff(phone: string, s: OnboardState | null, reason: "requested" | "confused" | "onboarding", note: string, reply: string, deps: OnboardDeps) {
  await deps.handoff(phone, reason, note);
  await deps.sendText(phone, reply, "handoff");
  if (s) await deps.saveState(phone, s);
}

/** Wrong answer: re-ask, and after MAX_BAD_ANSWERS hand over to a person. */
async function bad(phone: string, s: OnboardState, message: string, deps: OnboardDeps): Promise<void> {
  const badAnswers = (s.badAnswers ?? 0) + 1;
  if (badAnswers >= MAX_BAD_ANSWERS) {
    await handOff(phone, { ...s, badAnswers: 0 }, "confused", `Stuck at onboarding step "${s.step}"`, ONBOARD_COPY.tooManyBad, deps);
    return;
  }
  await deps.saveState(phone, { ...s, badAnswers });
  await deps.sendText(phone, message, "onboard_retry");
}

async function sendCode(phone: string, s: OnboardState, email: string, deps: OnboardDeps): Promise<void> {
  const code = deps.newCode();
  const ok = await deps.sendEmailCode(email, code);
  if (!ok) {
    await handOff(phone, { ...s, email }, "onboarding", `Email code could not be sent to ${email}`, ONBOARD_COPY.emailFailed, deps);
    return;
  }
  await deps.saveState(phone, {
    ...s,
    step: "email_code",
    email,
    codeHash: hashCode(code, deps.pepper),
    codeExpiresAt: new Date(deps.now() + EMAIL_CODE_TTL_MS).toISOString(),
    codeTries: 0,
    badAnswers: 0,
  });
  await deps.sendText(phone, ONBOARD_COPY.codeSent(email), "onboard");
}

/** Any message from a number no account has linked. */
export async function handleUnknown(ev: InboundEvent, deps: OnboardDeps): Promise<boolean> {
  const phone = ev.from;
  const s = await deps.loadState(phone);
  const t = textOf(ev);
  const word = t?.trim().toUpperCase() ?? "";

  if (ev.type === "button" && isOnboardButton(ev.payload)) return handleOnboardButton(ev, deps);
  if (t && AGENT.test(t.trim())) {
    await handOff(phone, s, "requested", "Asked for a person during onboarding", ONBOARD_COPY.handedOff, deps);
    return true;
  }
  if (word === "CANCEL" || word === "RESTART" || word === "STOP") {
    await deps.saveState(phone, null);
    await deps.sendText(phone, ONBOARD_COPY.cancelled, "onboard");
    return true;
  }
  if (!s || s.step === "done") {
    await welcome(phone, deps);
    return true;
  }
  if (s.step === "welcome") {
    // They typed instead of tapping a button: treat it as "build my website".
    await deps.saveState(phone, { ...s, step: "name" });
    await ask(phone, "name", deps);
    return true;
  }
  if (s.step === "building") {
    await deps.sendText(phone, "Still building your website. I'll message you as soon as it's ready.", "onboard");
    return true;
  }
  if (!t) {
    await bad(phone, s, "Please reply with text for now.", deps);
    return true;
  }

  if (s.step === "name") {
    const v = clean(t, 80);
    if (v.length < 2) return bad(phone, s, ONBOARD_COPY.badName, deps).then(() => true);
    await deps.saveState(phone, { ...s, step: "what", businessName: v, badAnswers: 0 });
    await ask(phone, "what", deps);
    return true;
  }
  if (s.step === "what") {
    const v = clean(t, 160);
    if (v.length < 3) return bad(phone, s, ONBOARD_COPY.badWhat, deps).then(() => true);
    await deps.saveState(phone, { ...s, step: "city", whatTheyDo: v, badAnswers: 0 });
    await ask(phone, "city", deps);
    return true;
  }
  if (s.step === "city") {
    const v = clean(t, 60);
    if (v.length < 2) return bad(phone, s, ONBOARD_COPY.badCity, deps).then(() => true);
    await deps.saveState(phone, { ...s, step: "sell", city: v, badAnswers: 0 });
    await ask(phone, "sell", deps);
    return true;
  }
  if (s.step === "sell") {
    const yes = /^(y|yes|yeah|yep|sure|ok)\b/i.test(t.trim());
    const no = /^(n|no|nope|not now)\b/i.test(t.trim());
    if (!yes && !no) return bad(phone, s, ONBOARD_COPY.badSell, deps).then(() => true);
    await afterSell(phone, s, yes, deps);
    return true;
  }
  if (s.step === "offer") {
    if (word === "SKIP" || (s.offer && /^(DONE|OK|OKAY|YES|NO|THAT'?S ALL|FINISHED?)[.!]?$/.test(word))) {
      await afterOffer(phone, word === "SKIP" && !s.offer ? { ...s, offer: undefined } : s, deps);
      return true;
    }
    // Owners send a list as several messages, so each one adds to it.
    const offer = [s.offer, t.trim()].filter(Boolean).join("\n").slice(0, MAX_PRICE_LIST_CHARS);
    if (!parsePriceList(t).items.length) return bad(phone, s, ONBOARD_COPY.badOffer, deps).then(() => true);
    await deps.saveState(phone, { ...s, offer, badAnswers: 0 });
    await deps.sendButtons(phone, ONBOARD_COPY.gotOffer(offerList(offer)).slice(0, 1024), OFFER_BUTTONS, "onboard");
    return true;
  }
  if (s.step === "email") {
    const email = t.trim().toLowerCase();
    if (!EMAIL_RE.test(email) || email.length > 254) return bad(phone, s, ONBOARD_COPY.badEmail, deps).then(() => true);
    if (isDisposableEmail(email)) return bad(phone, s, ONBOARD_COPY.disposableEmail, deps).then(() => true);
    await sendCode(phone, s, email, deps);
    return true;
  }
  if (s.step === "email_code") {
    if (word === "CHANGE") {
      await deps.saveState(phone, { ...s, step: "email", codeHash: undefined, codeExpiresAt: undefined });
      await ask(phone, "email", deps);
      return true;
    }
    const code = t.replace(/\s+/g, "");
    if (!s.codeExpiresAt || Date.parse(s.codeExpiresAt) <= deps.now()) {
      await deps.sendText(phone, ONBOARD_COPY.codeExpired, "onboard");
      await sendCode(phone, s, s.email!, deps);
      return true;
    }
    if (!/^[0-9]{6}$/.test(code) || hashCode(code, deps.pepper) !== s.codeHash) {
      const tries = (s.codeTries ?? 0) + 1;
      if (tries >= MAX_EMAIL_CODE_TRIES) {
        await handOff(phone, { ...s, step: "email", codeHash: undefined, codeTries: 0 }, "onboarding", `Too many wrong email codes for ${s.email}`, ONBOARD_COPY.codeLocked, deps);
        return true;
      }
      await deps.saveState(phone, { ...s, codeTries: tries });
      await deps.sendText(phone, ONBOARD_COPY.codeWrong, "onboard_retry");
      return true;
    }
    return build(phone, s, deps);
  }
  // "review": the phone is linked once the site is built, so later messages reach the edit chat.
  await welcome(phone, deps);
  return true;
}

async function build(phone: string, s: OnboardState, deps: OnboardDeps): Promise<boolean> {
  await deps.saveState(phone, { ...s, step: "building", codeHash: undefined });
  await deps.sendText(phone, ONBOARD_COPY.building, "onboard");
  const res = await deps.buildSite({
    phone,
    email: s.email!,
    businessName: s.businessName!,
    whatTheyDo: s.whatTheyDo!,
    city: s.city!,
    sellOnline: s.sellOnline === true,
    offer: s.offer ?? "",
  });
  if (!res.ok) {
    await deps.saveState(phone, { ...s, step: "email", codeHash: undefined });
    await handOff(phone, null, "onboarding", `Build failed for ${s.email}: ${res.error}`, `${ONBOARD_COPY.buildFailed(res.error)}\n${ONBOARD_COPY.handedOff}`, deps);
    return true;
  }
  await deps.saveState(phone, { ...s, step: "review", siteId: res.site.siteId, codeHash: undefined });
  await deps.sendButtons(
    phone,
    ONBOARD_COPY.built(res.site).slice(0, 1024),
    [
      { id: `onb:publish:${res.site.siteId}`, title: "Publish" },
      { id: "onb:change", title: "Change something" },
    ],
    "onboard_review",
  );
  const notes = res.site.notes ?? [];
  if (notes.length) await deps.sendText(phone, `A few things to finish from your dashboard:\n${notes.map((n) => `• ${n}`).join("\n")}`.slice(0, 2000), "onboard");
  return true;
}

/** Onboarding buttons; these can arrive from linked numbers too (Publish after the build). */
export async function handleOnboardButton(ev: ButtonEvent, deps: OnboardDeps): Promise<boolean> {
  const phone = ev.from;
  const s = await deps.loadState(phone);
  const p = ev.payload;
  if (p === "onb:start") {
    await deps.saveState(phone, { ...(s ?? {}), step: "name", startedAt: s?.startedAt ?? new Date(deps.now()).toISOString(), badAnswers: 0 });
    await ask(phone, "name", deps);
    return true;
  }
  if (p === "onb:account") {
    await deps.saveState(phone, null);
    await deps.sendText(phone, ONBOARD_COPY.account(deps.origin), "onboard");
    return true;
  }
  if (p === "onb:agent") {
    await handOff(phone, s, "requested", "Tapped Talk to a person", ONBOARD_COPY.handedOff, deps);
    return true;
  }
  if (p === "onb:sell:yes" || p === "onb:sell:no") {
    if (!s || s.step !== "sell") return true;
    await afterSell(phone, s, p.endsWith(":yes"), deps);
    return true;
  }
  if (p.startsWith("onb:offer:")) {
    if (!s || s.step !== "offer") return true;
    if (p === "onb:offer:again") await afterSell(phone, s, s.sellOnline === true, deps);
    else await afterOffer(phone, s, deps);
    return true;
  }
  if (p === "onb:change") {
    await deps.sendText(phone, ONBOARD_COPY.changeFirst, "onboard");
    return true;
  }
  if (p.startsWith("onb:publish:")) {
    const siteId = p.slice("onb:publish:".length);
    const res = await deps.publishSite(phone, siteId);
    if (!res.ok) {
      await deps.sendText(phone, ONBOARD_COPY.publishFailed(res.error), "onboard");
      return true;
    }
    await deps.saveState(phone, s ? { ...s, step: "done" } : null);
    await deps.sendText(phone, ONBOARD_COPY.published(res.siteUrl, s?.email ? deps.loginHelp(s.email) : ""), "onboard_published");
    return true;
  }
  return false;
}
