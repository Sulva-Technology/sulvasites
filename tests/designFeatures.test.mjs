import assert from "node:assert/strict";
import { test } from "node:test";

import { bookingWhatsAppLink } from "../src/lib/booking/core.ts";
import { bookingHref, isBookingLabel, withBookingLinks } from "../src/lib/booking/links.ts";
import { isVideoUrl, photosOnly, videoPoster } from "../src/lib/media.ts";
import { render } from "./fixtures/renderDesigns.mjs";

const seo = { title: "", description: "" };
const profile = { business_name: "Demo", tagline: "", description: "", address: "1 Demo Road, Lagos", phone: "08031112222", email: "a@b.example", whatsapp: "", socials: null, logo_asset_id: null, logo_path: null };
const designs = Array.from({ length: 24 }, (_, i) => `t${i + 1}`);
const kinds = ["home", "about", "contact", "extra"];
const draw = (key, page, data, navPages = []) => render(key, {
  site: { id: "s", slug: "s", template_key: key }, profile, baseUrl: "/demo", navPages, pages: { home: data, about: data, contact: data },
  currentPage: page === "extra" ? null : page, ...(page === "extra" ? { pageOverride: data, currentExtraKey: "work" } : {}),
});

test("videos are told apart from pictures by their address", () => {
  for (const u of ["https://x/a.mp4", "https://x/a.MOV", "https://x/a.webm?v=1", " https://x/a.mp4#t=1 "]) assert.ok(isVideoUrl(u), u);
  for (const u of ["https://x/a.jpg", "https://x/mp4", "", null, undefined]) assert.ok(!isVideoUrl(u), String(u));
  assert.deepEqual(photosOnly([{ url: "a.mp4" }, { url: "b.jpg" }]), [{ url: "b.jpg" }]);
  assert.deepEqual(photosOnly(undefined), []);
});

test("a video's cover is found from its name", () => {
  assert.equal(videoPoster("https://x/s1/videos/1-film.poster.mp4#t=0.001"), "https://x/s1/videos/1-film.poster.jpg");
  assert.equal(videoPoster("https://x/1-film.poster.webm"), "https://x/1-film.poster.jpg");
  for (const u of ["https://x/film.mp4", "https://x/poster.mp4", "https://x/film.poster.jpg", ""]) assert.equal(videoPoster(u), undefined, u);
});

test("booking buttons are recognised by what they say", () => {
  for (const t of ["Book your session", "Book a shoot", "BOOK NOW", "Book", "Reserve a table", "Make an appointment", "Schedule a call", "Request a booking"]) assert.ok(isBookingLabel(t), t);
  for (const t of ["Facebook", "View lookbook", "Book club", "Our books", "Let's talk", "Opening schedule", "Schedule", "", null]) assert.ok(!isBookingLabel(t), String(t));
});

test("the owner's booking buttons lead to the Book page, unless they send people elsewhere", () => {
  const item = (linkText, linkHref) => ({ title: "", description: "", linkText, linkHref });
  const page = { seo, sections: [
    { type: "hero", headline: "", subtext: "", ctaText: "Book your session", ctaHref: "#contact" },
    { type: "use_cases", title: "", description: "", items: [item("Book a shoot", "/contact"), item("Book now", "https://calendly.com/x"), item("See more", "/p/work"), item("Book it", "")] },
  ] };
  const out = withBookingLinks(page, "/demo/book");
  assert.equal(out.sections[0].ctaHref, "/demo/book");
  assert.deepEqual(out.sections[1].items.map((i) => i.linkHref), ["/demo/book", "https://calendly.com/x", "/p/work", "/demo/book"]);
  assert.equal(page.sections[0].ctaHref, "#contact");
  assert.equal(withBookingLinks(page, null), page);
  assert.equal(bookingHref("", [{ key: "book" }]), null);
});

test("the WhatsApp message says where the booking stands", () => {
  const b = { name: "Ada", phone: "0803 111 2222", resource_name: "Photo session", kind: "service", starts_at: "2026-12-26T12:00:00Z", ends_at: "2026-12-26T13:00:00Z", status: "confirmed", reference: "BK-1" };
  const link = new URL(bookingWhatsAppLink(b, "Demo Studio"));
  assert.equal(link.pathname, "/2348031112222");
  assert.match(link.searchParams.get("text"), /^Hello Ada, your booking with Demo Studio is confirmed\.\nPhoto session, .*2026/);
  assert.match(link.searchParams.get("text"), /BK-1$/);
  assert.equal(bookingWhatsAppLink({ ...b, phone: "none" }, "x"), null);
  assert.equal(bookingWhatsAppLink({ ...b, status: "held" }, "x"), null);
});

const links = (html) => [...html.matchAll(/<a\b([^>]*)>(.*?)<\/a>/gs)].map(([, attrs, inner]) => ({
  href: /href="([^"]*)"/.exec(attrs)?.[1] ?? "", text: inner.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
}));

for (const key of designs) {
  test(`${key}: every booking button opens the Book page once booking is on`, () => {
    const booking = [{ key: "booking", label: "Book", href: "/book" }];
    for (const page of kinds) {
      for (const cta of [{ ctaText: "Book your session", ctaHref: "#contact" }, { ctaText: "", ctaHref: "" }]) {
        const data = { seo, sections: [
          { type: "hero", headline: "H", subtext: "s", ...cta },
          { type: "services", items: ["a", "b"].map((t) => ({ title: t, desc: t })) },
          { type: "use_cases", title: "t", description: "", items: ["a", "b"].map((t) => ({ title: t, description: t, linkText: "Book a shoot", linkHref: "/contact" })) },
          { type: "faq", title: "t", items: [{ question: "q", answer: "a" }] },
          { type: "contact_card", mapLink: "", showForm: true },
        ] };
        const found = links(draw(key, page, withBookingLinks(data, bookingHref("/demo", booking)), booking)).filter((l) => isBookingLabel(l.text) && !/^(tel|mailto):/.test(l.href));
        assert.ok(found.length > 0, page);
        assert.deepEqual(found.filter((l) => l.href !== "/demo/book"), [], page);
      }
    }
  });

  test(`${key}: a gallery takes videos and can be a row to swipe`, () => {
    const images = [{ url: "https://p.example/clip.mp4", alt: "Clip" }, ...[1, 2, 3, 4, 5, 6].map((n) => ({ url: `https://p.example/${n}.jpg`, alt: `Photo ${n}` }))];
    for (const layout of [undefined, "carousel"]) {
      const data = { seo, sections: [{ type: "hero", headline: "H", subtext: "s", ctaText: "c", ctaHref: "/contact" }, { type: "gallery", title: "g", images, layout }] };
      for (const page of kinds) {
        const html = draw(key, page, data);
        assert.match(html, /<video[^>]*clip\.mp4/, page);
        assert.doesNotMatch(html, /<img[^>]*clip\.mp4/, `${page}: a video in a picture's place`);
        for (const n of [1, 6]) assert.ok(html.includes(`/${n}.jpg`), `${page}: photo ${n}`);
        // Clarity (t4) and Soirée (t11) always show a row to swipe of their own.
        assert.equal(html.includes("ss-carousel"), layout === "carousel" && !["t4", "t11"].includes(key), page);
      }
    }
  });
}

test("Atelier's home panel has a tab for each service and project, with its own picture or video", () => {
  const home = { seo, sections: [
    { type: "hero", headline: "H", subtext: "s", ctaText: "c", ctaHref: "/contact" },
    { type: "services", items: [{ title: "Photography", desc: "Shoots", photoUrl: "https://p.example/shoot.jpg" }, { title: "Videography", desc: "Films" }] },
    { type: "use_cases", title: "Works", description: "", items: [{ title: "Videography", description: "", photoUrl: "https://p.example/film.mp4" }, { title: "Weddings", description: "" }] },
    { type: "gallery", title: "g", images: [{ url: "https://p.example/gallery.jpg", alt: "" }] },
  ] };
  const html = draw("t3", "home", home);
  const panes = html.split('role="tabpanel"').slice(1).map((p) => p.split("t3-window-card")[0]);
  assert.deepEqual([...html.matchAll(/role="tab"[^>]*>.*?<\/span>([^<]*)</g)].map((m) => m[1]), ["Photography", "Videography", "Weddings"]);
  assert.match(panes[0], /shoot\.jpg/);
  assert.doesNotMatch(html.split("t3-section")[0], /film\.mp4/, "a video waits until its tab is opened");
  assert.match(panes[2], /gallery\.jpg/, "a name without a picture shows the gallery photo");
  assert.match(html.split('id="work"')[1], /<video[^>]*film\.mp4/, "the project's card plays it too");
});

for (const key of designs.filter((k) => k !== "t3")) {
  test(`${key}: a project's video, which only Atelier plays, never sits where a picture goes`, () => {
    for (const page of kinds) {
      const html = draw(key, page, { seo, sections: [{ type: "use_cases", title: "t", description: "", items: [{ title: "a", description: "a", photoUrl: "https://p.example/film.mp4" }] }, { type: "services", items: [{ title: "a", desc: "a", photoUrl: "https://p.example/film.mp4" }] }] });
      assert.doesNotMatch(html, /film\.mp4/, page);
    }
  });
}
