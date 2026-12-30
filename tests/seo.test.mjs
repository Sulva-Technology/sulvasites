import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import {
  businessJsonLd, fallbackDescription, fallbackTitle, schemaTypeFor, siteAlternateNames,
} from "../src/lib/seo/businessSchema.ts";
import { socialProfileUrls, socialUrl, withSocialUrls } from "../src/lib/socialLinks.ts";
import { brandJsonLd, faqJsonLd, ogImageUrl, pageMetadata, platformOrigin, productJsonLd } from "../src/lib/marketing/seo.ts";
import { TEMPLATE_META } from "../src/templates/meta.ts";

const profile = {
  business_name: "Ada Cakes",
  tagline: "Custom cakes in Lekki",
  description: "Birthday and wedding cakes baked to order.",
  address: "12 Admiralty Way, Lekki, Lagos",
  phone: "+2348031112222",
  email: "hello@adacakes.ng",
  socials: { instagram: "@adacakes", facebook: "https://facebook.com/adacakes", tiktok: "https://tiktok.com", nav_labels: { home: "Home" } },
};

test("every template maps to a schema.org type", () => {
  for (const t of TEMPLATE_META) assert.ok(schemaTypeFor(t.key), t.key);
  assert.equal(schemaTypeFor("t7"), "FoodEstablishment");
  assert.equal(schemaTypeFor("t5"), "BeautySalon");
  assert.equal(schemaTypeFor("t99"), "LocalBusiness");
});

test("social profiles: handles become URLs, bare network pages and junk are dropped", () => {
  assert.deepEqual(socialProfileUrls(profile.socials), ["https://www.instagram.com/adacakes", "https://facebook.com/adacakes"]);
  assert.deepEqual(socialProfileUrls({ instagram: "not a handle!", twitter: "javascript:alert(1)" }), []);
  assert.deepEqual(socialProfileUrls(null), []);
});

test("social links: whatever the owner typed opens their page", () => {
  const cases = [
    ["instagram", "AdaCakes", "https://www.instagram.com/AdaCakes"],
    ["facebook", " @ada.cakes ", "https://www.facebook.com/ada.cakes"],
    ["tiktok", "@adacakes", "https://www.tiktok.com/@adacakes"],
    ["twitter", "ada_cakes/", "https://x.com/ada_cakes"],
    ["instagram", "instagram.com/ada", "https://instagram.com/ada"],
    ["tiktok", "www.tiktok.com/@ada?lang=en", "https://www.tiktok.com/@ada?lang=en"],
    ["facebook", "https://web.facebook.com/profile.php?id=100", "https://web.facebook.com/profile.php?id=100"],
    ["facebook", "fb.me/ada", "https://fb.me/ada"],
    ["instagram", "https://AdaCakes", "https://www.instagram.com/AdaCakes"],
    ["instagram", "instagram.com", null], ["instagram", "https://instagram.com/", null],
    ["facebook", "Ada Cakes Studio", null], ["facebook", "javascript:alert(1)", null], ["tiktok", "", null], ["tiktok", null, null],
  ];
  for (const [network, typed, url] of cases) assert.equal(socialUrl(network, typed), url, `${network}: ${typed}`);
  const kept = { hours: "9 to 5", nav_labels: { home: "Start" } };
  assert.deepEqual(withSocialUrls({ ...kept, instagram: "ada", facebook: "two words" }), { ...kept, instagram: "https://www.instagram.com/ada", facebook: null });
  assert.equal(withSocialUrls(null), null);
});

test("home page schema: the business by its real type, with only the facts the owner gave", () => {
  const ld = businessJsonLd({ templateKey: "t7", profile, url: "https://adacakes.sulvasites.com/", logoUrl: undefined, imageUrl: "https://x/og.png" });
  const [biz, site] = ld["@graph"];
  assert.equal(biz["@type"], "FoodEstablishment");
  assert.equal(biz["@id"], "https://adacakes.sulvasites.com/#business");
  assert.equal(biz.telephone, "+2348031112222");
  assert.deepEqual(biz.address, { "@type": "PostalAddress", streetAddress: "12 Admiralty Way, Lekki, Lagos", addressCountry: "NG" });
  assert.equal(biz.sameAs.length, 2);
  assert.equal(site["@type"], "WebSite");
  assert.deepEqual(site.publisher, { "@id": biz["@id"] });
  // Nothing invented: no ratings, reviews, prices or hours appear.
  for (const k of ["aggregateRating", "review", "priceRange", "openingHours"]) assert.equal(biz[k], undefined, k);

  const bare = businessJsonLd({ templateKey: "t1", profile: { ...profile, address: null, phone: null, email: null, socials: null, description: null, tagline: null }, url: undefined, logoUrl: undefined, imageUrl: undefined });
  assert.deepEqual(Object.keys(bare["@graph"][0]).sort(), ["@type", "areaServed", "name"]);
});

test("default titles and descriptions read like a business, not a placeholder", () => {
  assert.equal(fallbackTitle("Ada Cakes", "t7", "home", null), "Ada Cakes | Restaurant & Food");
  assert.equal(fallbackTitle("Ada Cakes", "t7", "home", "Custom cakes in Lekki"), "Ada Cakes | Custom cakes in Lekki");
  assert.equal(fallbackTitle("Ada Cakes", "t7", "contact", null), "Contact Ada Cakes");
  assert.match(fallbackDescription("Ada Cakes", "contact", profile), /call \+2348031112222 or visit us at 12 Admiralty Way/);
  assert.ok(fallbackDescription("Ada Cakes", "home", { ...profile, description: "x".repeat(400) }).length <= 160);
});

test("product pages get canonical URLs and a share image", () => {
  const origin = platformOrigin();
  const m = pageMetadata({ path: "/pricing", title: "Pricing | Sulva Sites", description: "d" });
  assert.equal(m.alternates.canonical, `${origin}/pricing`);
  assert.equal(m.openGraph.locale, "en_NG");
  assert.equal(m.openGraph.images[0].url, ogImageUrl("Pricing", origin));
  assert.equal(m.twitter.card, "summary_large_image");
  assert.equal(m.robots, undefined);
  assert.deepEqual(pageMetadata({ path: "/x", title: "t", description: "d", index: false }).robots, { index: false, follow: true });
});

test("product schema carries real naira prices; FAQ mirrors the visible questions", () => {
  const p = productJsonLd(true, "https://sulvasites.com");
  assert.equal(p.offers.priceCurrency, "NGN");
  assert.equal(p.offers.lowPrice, "3500");
  assert.equal(p.offers.highPrice, "12500");
  assert.equal(productJsonLd(false, "https://sulvasites.com").offers.highPrice, "18000");
  const faq = faqJsonLd([{ q: "Q?", a: "A." }]);
  assert.deepEqual(faq.mainEntity[0], { "@type": "Question", name: "Q?", acceptedAnswer: { "@type": "Answer", text: "A." } });
  assert.equal(brandJsonLd("https://sulvasites.com")["@graph"][0].logo, "https://sulvasites.com/brand/sulva-icon-512.png");
});

test("site names: Google gets other spellings to fall back on, never invented ones", () => {
  const at = (name, host = "ada.sulvasites.com") => siteAlternateNames(name, `https://${host}/`);
  assert.deepEqual(at("Ada Cakes"), ["AdaCakes", "ada.sulvasites.com"]);
  assert.deepEqual(at("Ada Cakes Nigeria Ltd."), ["Ada Cakes", "AdaCakes", "ada.sulvasites.com"]);
  assert.deepEqual(at("Zuri", "www.zuri.ng"), ["zuri.ng"]);
  assert.deepEqual(at("Bola & Sons"), ["ada.sulvasites.com"]);
  assert.deepEqual(at("The Old Lagos Book Shop"), ["ada.sulvasites.com"]);
  assert.deepEqual(at("ada.sulvasites.com"), []);

  const site = businessJsonLd({ templateKey: "t7", profile, url: "https://adacakes.sulvasites.com/", logoUrl: undefined, imageUrl: undefined })["@graph"][1];
  assert.equal(site.name, "Ada Cakes");
  assert.deepEqual(site.alternateName, ["AdaCakes", "adacakes.sulvasites.com"]);
  const brand = brandJsonLd("https://sulvasites.com")["@graph"][1];
  assert.equal(brand.name, "Sulva Sites");
  assert.deepEqual(brand.alternateName, ["SulvaSites", "Sulva Site", "sulvasites.com"]);
});

test("button text stays out of Google's description on every design", () => {
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
  const files = walk("src/templates").filter((f) => f.endsWith(".tsx") && !/[\\/]shop[\\/]/.test(f));
  for (const f of files) {
    readFileSync(f, "utf8").split("\n").forEach((line, i) => {
      if (/<EditableText as="span"/.test(line) && /ctaText/.test(line)) assert.match(line, /noSnippet/, `${f}:${i + 1}`);
      if (/className="t\d+-(?:hero-|cover-|plate-|help-)?actions[ "]/.test(line)) assert.match(line, /data-nosnippet/, `${f}:${i + 1}`);
    });
  }
});
