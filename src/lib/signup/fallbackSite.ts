// Signup wizard answers → validated input and AI brief, plus the last touches on a trial build. Pure: relative imports only.
import type { PageData } from "../pageSchema.ts";
import type { SiteProfile } from "../ai/siteBuilder.ts";
import { emptyBrief, type Brief } from "../ai/brief.ts";
import { normalizePhoneNg } from "../billing/identity.ts";
import { isInterval, isOfferedTier, type Interval, type Tier } from "../marketing/pricing.ts";
import { colorWordsToChoice, expandPalette, type ColorChoice } from "../ai/setupPalette.ts";
import { applyDetailsToBrief, applyDetailsToPages, hoursRows, parseDetails, withPriceList, type ParsedDetails } from "./ownerDetails.ts";

export type SignupAnswers = { businessName: string; whatTheyDo: string; city: string; whatsapp: string; sellOnline: boolean };
export type SignupBody = {
  answers: SignupAnswers;
  templateKey: string;
  tier: Tier;
  interval: Interval;
  /** Their answers, anything they pasted, and what they sell with its prices (all optional). */
  details: ParsedDetails;
  /** Colours pulled from the uploaded logo (or tweaked by hand); null = template default. */
  color: ColorChoice | null;
  /** The owner ticked "list my business on the marketplace". */
  joinMarketplace: boolean;
};

const HEX = /^#[0-9a-f]{6}$/i;

function parseColor(v: unknown): ColorChoice | null {
  if (!v || typeof v !== "object") return null;
  const c = v as Record<string, unknown>;
  if (typeof c.accent !== "string" || typeof c.accent2 !== "string" || !HEX.test(c.accent) || !HEX.test(c.accent2)) return null;
  return { accent: c.accent, accent2: c.accent2, source: c.source === "custom" ? "custom" : "logo" };
}

function text(v: unknown, max: number): string {
  return typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

export function parseSignupBody(body: unknown, isKey: (k: string) => boolean): { ok: true; value: SignupBody } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Invalid request." };
  const b = body as Record<string, unknown>;
  const a = (b.answers && typeof b.answers === "object" ? b.answers : {}) as Record<string, unknown>;
  const businessName = text(a.businessName, 80);
  const whatTheyDo = text(a.whatTheyDo, 160);
  const city = text(a.city, 60);
  if (businessName.length < 2) return { ok: false, error: "Enter your business name." };
  if (whatTheyDo.length < 3) return { ok: false, error: "Tell us what your business does." };
  if (city.length < 2) return { ok: false, error: "Enter your city." };
  const whatsapp = normalizePhoneNg(a.whatsapp);
  if (!whatsapp) return { ok: false, error: "Enter a Nigerian WhatsApp number, e.g. 0803 123 4567." };
  if (typeof b.templateKey !== "string" || !isKey(b.templateKey)) return { ok: false, error: "Pick a design." };
  if (!isOfferedTier(b.tier)) return { ok: false, error: "Pick a plan." };
  if (!isInterval(b.interval)) return { ok: false, error: "Pick monthly or yearly." };
  return {
    ok: true,
    value: {
      answers: { businessName, whatTheyDo, city, whatsapp, sellOnline: a.sellOnline === true },
      templateKey: b.templateKey,
      tier: b.tier,
      interval: b.interval,
      details: withPriceList(parseDetails(b.details), typeof b.priceList === "string" ? b.priceList : ""),
      color: parseColor(b.color),
      joinMarketplace: b.joinMarketplace === true,
    },
  };
}

export function briefFromAnswers(a: SignupAnswers, email: string, details: ParsedDetails = { kind: "empty" }): Brief {
  const b = emptyBrief();
  return applyDetailsToBrief({
    ...b,
    businessName: a.businessName,
    whatTheyDo: a.whatTheyDo,
    location: a.city,
    contact: { ...b.contact, whatsapp: a.whatsapp, phone: a.whatsapp, email },
    shopIntent: a.sellOnline,
  }, details);
}

export type TrialBuild = {
  templateKey: string;
  profile: SiteProfile;
  pages: { home: PageData; about: PageData; contact: PageData };
  extraPages: Array<{ key: string; label: string; data: PageData }>;
  /** theme_colors entry for the template (from the logo or the owner's colour words). */
  themeColors?: Record<string, string>;
};

/**
 * Last touches on any trial build (AI or written from the answers): the owner's real reviews, team, FAQs and partners
 * go into the pages, their tagline and contacts into the profile, and logo colours become the theme.
 */
export function finishTrialBuild(build: TrialBuild, details: ParsedDetails, color: ColorChoice | null, pricesInText = true): TrialBuild {
  let out = build;
  if (details.kind === "json") {
    const d = details.details;
    const all = applyDetailsToPages(
      { ...build.pages, ...Object.fromEntries(build.extraPages.map((e) => [e.key, e.data])) } as Record<string, PageData>,
      d,
      build.templateKey,
      pricesInText,
    );
    const p = build.profile;
    const c = d.contact;
    out = {
      ...build,
      pages: { home: all.home!, about: all.about!, contact: all.contact! },
      extraPages: build.extraPages.map((e) => ({ ...e, data: all[e.key] ?? e.data })),
      profile: {
        ...p,
        tagline: d.tagline || p.tagline,
        address: d.address || p.address,
        phone: c.phone || p.phone,
        email: c.email || p.email,
        socials: {
          instagram: c.instagram || p.socials.instagram,
          facebook: c.facebook || p.socials.facebook,
          twitter: c.x || p.socials.twitter,
          tiktok: c.tiktok || p.socials.tiktok,
          // Designs, search data and the contact blocks read opening hours from here.
          ...(d.openingHours ? { hours: hoursRows(d.openingHours) } : {}),
        },
      },
    };
  }
  const choice = color ?? (details.kind === "json" ? colorWordsToChoice(details.details.brandColors) : null);
  return choice ? { ...out, themeColors: expandPalette(build.templateKey, choice) } : out;
}
