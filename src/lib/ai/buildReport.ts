// How complete a built site is: empty sections, sections still carrying the plain fallback copy, and
// the products or business items it came with. Used by the build measurement script and tests.
// Pure: relative imports only (Node test runner).
import type { PageData, Section } from "../pageSchema.ts";

/**
 * Phrases only the deterministic fallback writer (pageContent.ts fallbackSection) produces.
 * A section containing one is generic copy, whatever path wrote the page.
 */
export const FALLBACK_SIGNATURES = [
  "Message us to find out more.",
  "keeps this promise on every job",
  "Ask us about ",
  "Get in touch and we will tell you how we can help.",
  "Send us a message with what you need.",
  "We reply with the next steps.",
  "Who you will deal with.",
  "Oversees the work and is your main point of contact.",
  "Can I ask a question first?",
] as const;

export type SectionRef = { page: string; type: string };

export type ContentReport = {
  pages: number;
  sections: number;
  empty: SectionRef[];
  generic: SectionRef[];
  products: number;
  businessItems: number;
};

function texts(s: Section): string {
  return JSON.stringify(s);
}

function isEmpty(s: Section): boolean {
  switch (s.type) {
    case "hero":
      return !s.headline.trim();
    case "services":
    case "values":
    case "use_cases":
    case "faq":
    case "testimonials":
      return s.items.length === 0;
    case "team":
      return s.members.length === 0;
    case "gallery":
      return s.images.length === 0;
    case "backed_by":
      return s.logos.length === 0;
    case "richtext":
      return s.body.replace(/<[^>]*>/g, "").trim().length < 20;
    default:
      return false;
  }
}

export function contentReport(build: {
  pages: Record<string, PageData>;
  extraPages: Array<{ key: string; data: PageData }>;
  products?: unknown[];
  businessItems?: unknown[];
}): ContentReport {
  const all: Array<[string, PageData]> = [...Object.entries(build.pages), ...build.extraPages.map((e) => [e.key, e.data] as [string, PageData])];
  const empty: SectionRef[] = [];
  const generic: SectionRef[] = [];
  let sections = 0;
  for (const [page, data] of all) {
    for (const s of data.sections) {
      sections++;
      if (isEmpty(s)) empty.push({ page, type: s.type });
      else if (FALLBACK_SIGNATURES.some((sig) => texts(s).includes(sig))) generic.push({ page, type: s.type });
    }
  }
  return {
    pages: all.length,
    sections,
    empty,
    generic,
    products: build.products?.length ?? 0,
    businessItems: build.businessItems?.length ?? 0,
  };
}
