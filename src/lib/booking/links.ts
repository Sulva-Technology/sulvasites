// Where booking buttons lead once a site takes bookings online. Pure; relative imports only (Node test runner).
import type { PageData } from "../pageSchema.ts";

/** The Book page's address, or null while the site takes no online bookings. */
export function bookingHref(baseUrl: string, navPages: ReadonlyArray<{ key: string }>): string | null {
  return navPages.some((p) => p.key === "booking") ? `${baseUrl}/book` : null;
}

const VERB = /^\W*(book(?!\s+(club|shop|store)\b)|reserve|schedule\s+(an?|your|my))\b/i;
const NOUN = /\b(book (now|online|an?|your|my|this|me|us|with)|bookings?|appointments?|reservations?)\b/i;

/** "Book your session", "Reserve a table", "Make an appointment": a button that promises a booking. */
export function isBookingLabel(text: string | null | undefined): boolean {
  return !!text && (VERB.test(text.trim()) || NOUN.test(text));
}

/** A link the owner sent somewhere else on purpose, such as Calendly or WhatsApp. */
const leavesSite = (href: string | undefined) => /^\s*([a-z][a-z0-9+.-]*:|\/\/)/i.test(href ?? "");

/** Points the owner's own booking buttons at the Book page. */
export function withBookingLinks(page: PageData, book: string | null): PageData {
  if (!book) return page;
  const goes = (text: string | undefined, href: string | undefined) => isBookingLabel(text) && !leavesSite(href);
  return {
    ...page,
    sections: page.sections.map((s) => {
      if (s?.type === "hero") return goes(s.ctaText, s.ctaHref) ? { ...s, ctaHref: book } : s;
      if (s?.type === "use_cases") {
        return { ...s, items: (s.items ?? []).map((i) => (goes(i.linkText, i.linkHref) ? { ...i, linkHref: book } : i)) };
      }
      return s;
    }),
  };
}
