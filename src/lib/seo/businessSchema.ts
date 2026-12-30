// schema.org data and search titles for a customer's site, from its template and business profile.
// Pure: relative imports only (unit-tested). Only facts the owner gave are used: nothing is invented.
import { socialProfileUrls } from "../socialLinks.ts";

/** The schema.org type that best describes a business on each template (Google reads LocalBusiness subtypes). */
const SCHEMA_TYPE: Record<string, string> = {
  t1: "ProfessionalService",
  t2: "Organization",
  t3: "ProfessionalService",
  t4: "Organization",
  t5: "BeautySalon",
  t6: "RealEstateAgent",
  t7: "FoodEstablishment",
  t8: "MedicalBusiness",
  t9: "HealthClub",
  t10: "EducationalOrganization",
  t11: "LocalBusiness",
  t12: "HomeAndConstructionBusiness",
  t13: "ClothingStore",
  t14: "Store",
  t15: "AutoDealer",
  t16: "Organization",
  t17: "Organization",
  t18: "LodgingBusiness",
  t19: "Store",
  t20: "ElectronicsStore",
  t21: "GroceryStore",
  t22: "FurnitureStore",
  t23: "JewelryStore",
  t24: "ToyStore",
};

/** What a searcher would call the business, for default page titles ("Ada Cakes | Restaurant & Food"). */
const TITLE_NOUN: Record<string, string> = {
  t1: "Professional Services",
  t2: "Creative Studio",
  t3: "Portfolio",
  t4: "Official Site",
  t5: "Beauty & Bookings",
  t6: "Real Estate",
  t7: "Restaurant & Food",
  t8: "Clinic & Health",
  t9: "Fitness",
  t10: "School & Training",
  t11: "Events",
  t12: "Building & Home Services",
  t13: "Fashion Store",
  t14: "Online Store",
  t15: "Cars & Automotive",
  t16: "Community",
  t17: "Blog",
  t18: "Hotel & Stays",
  t19: "Perfume & Beauty Shop",
  t20: "Phones & Gadgets",
  t21: "Groceries Online",
  t22: "Furniture & Home",
  t23: "Jewellery & Accessories",
  t24: "Gifts & Toys",
};

export function schemaTypeFor(templateKey: string): string {
  return SCHEMA_TYPE[templateKey] ?? "LocalBusiness";
}

export function titleNounFor(templateKey: string): string {
  return TITLE_NOUN[templateKey] ?? "Official Site";
}

/** Types that are places a customer can visit, so an address and opening details belong on them. */
function isLocal(type: string): boolean {
  return type !== "Organization" && type !== "EducationalOrganization";
}

export type BusinessProfile = {
  business_name: string;
  tagline: string | null;
  description: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  socials: Record<string, unknown> | null;
};

/**
 * Other names for the WebSite, best first, that Google may show above a result when it does not use the
 * business name: the name without "Ltd", a short name written as one word, then the site's address.
 */
export function siteAlternateNames(name: string, url: string): string[] {
  const full = name.replace(/\s+/g, " ").trim();
  const short = full.replace(/[\s,]+(?:(?:nig(?:eria)?\.?|company|co\.?)[\s,]+)?(?:ltd|limited|plc|llc|inc)\.?$/i, "").trim();
  const words = short.split(" ");
  const joined = words.length > 1 && words.length <= 3 && /^[\p{L}\p{N} ]+$/u.test(short) ? words.join("") : "";
  const seen = new Set([full.toLowerCase()]);
  return [short, joined, new URL(url).hostname.replace(/^www\./, "")].filter((n) => {
    const key = n.toLowerCase();
    if (!n || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** schema.org data for a site's home page: the business itself, plus the WebSite it lives on. */
export function businessJsonLd(input: {
  templateKey: string;
  profile: BusinessProfile;
  url: string | undefined;
  logoUrl: string | undefined;
  imageUrl: string | undefined;
}) {
  const { profile, url, logoUrl, imageUrl } = input;
  const type = schemaTypeFor(input.templateKey);
  const sameAs = socialProfileUrls(profile.socials);
  const description = profile.description || profile.tagline || undefined;
  const id = url ? `${url.replace(/\/$/, "")}/#business` : undefined;

  const business: Record<string, unknown> = {
    "@type": type,
    ...(id && { "@id": id }),
    name: profile.business_name,
    ...(url && { url }),
    ...(logoUrl && { logo: logoUrl }),
    ...((imageUrl || logoUrl) && { image: imageUrl || logoUrl }),
    ...(description && { description }),
    ...(profile.phone && { telephone: profile.phone }),
    ...(profile.email && { email: profile.email }),
    ...(profile.address && {
      address: { "@type": "PostalAddress", streetAddress: profile.address, addressCountry: "NG" },
    }),
    ...(!profile.address && isLocal(type) && { areaServed: { "@type": "Country", name: "Nigeria" } }),
    ...(sameAs.length > 0 && { sameAs }),
    ...(profile.phone && {
      contactPoint: {
        "@type": "ContactPoint",
        telephone: profile.phone,
        contactType: "customer service",
        areaServed: "NG",
        ...(profile.email && { email: profile.email }),
      },
    }),
  };

  const website = url
    ? {
        "@type": "WebSite",
        "@id": `${url.replace(/\/$/, "")}/#website`,
        url,
        name: profile.business_name,
        alternateName: siteAlternateNames(profile.business_name, url),
        inLanguage: "en-NG",
        ...(id && { publisher: { "@id": id } }),
      }
    : null;

  return { "@context": "https://schema.org", "@graph": website ? [business, website] : [business] };
}

/** Default <title> for a core page when the owner hasn't written one. */
export function fallbackTitle(name: string, templateKey: string, pageKey: string, tagline: string | null): string {
  if (pageKey === "about") return `About ${name}`;
  if (pageKey === "contact") return `Contact ${name}`;
  const lead = tagline && tagline.length <= 60 ? tagline : titleNounFor(templateKey);
  return `${name} | ${lead}`;
}

/** Default meta description for a core page when the owner hasn't written one. */
export function fallbackDescription(
  name: string,
  pageKey: string,
  profile: Pick<BusinessProfile, "description" | "tagline" | "address" | "phone">,
): string {
  const about = clip(profile.description || profile.tagline || "", 140);
  if (pageKey === "contact") {
    const how = [profile.phone && `call ${profile.phone}`, profile.address && `visit us at ${profile.address}`].filter(Boolean).join(" or ");
    return clip(`Get in touch with ${name}${how ? `: ${how}` : ""}.`, 160);
  }
  if (pageKey === "about") return clip(about ? `About ${name}. ${about}` : `The story of ${name}, who we are and what we do.`, 160);
  return about ? clip(`${name}: ${about}`, 160) : `${name}. See what we offer and get in touch.`;
}

function clip(s: string, max: number): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}
