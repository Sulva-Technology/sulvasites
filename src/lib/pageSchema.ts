export type PageKey = "home" | "about" | "contact";

export type SeoData = {
  title: string;
  description: string;
};

/** A picture chosen for one section. Without it, designs borrow one from the site's galleries. */
export type SectionImage = { url: string; alt: string };

/** On list sections: true keeps this page's list apart from the same list on other pages (see sharedContent.ts). */
type Shareable = { separate?: boolean };

export type HeroSection = {
  type: "hero";
  image?: SectionImage;
  headline: string;
  subtext: string;
  ctaText: string;
  ctaHref: string;
};

export type ServicesSection = Shareable & {
  type: "services";
  items: Array<{ title: string; desc: string; photoUrl?: string }>;
  /** Pictures for services kept in Business, by the item's id. */
  itemPhotos?: Record<string, { photoUrl: string }>;
};

export type RichTextSection = {
  type: "richtext";
  title: string;
  body: string;
  image?: SectionImage;
};

export type ValuesSection = Shareable & {
  type: "values";
  image?: SectionImage;
  items: Array<{ title: string; desc: string }>;
};

export type ContactCardSection = {
  type: "contact_card";
  showForm: boolean;
  mapLink: string;
};

export type BackedBySection = Shareable & {
  type: "backed_by";
  title: string;
  logos: Array<{ name: string; url: string | null }>;
};

export type UseCasesSection = Shareable & {
  type: "use_cases";
  title: string;
  description: string;
  items: Array<{
    title: string;
    description: string;
    linkText?: string;
    linkHref?: string;
    photoUrl?: string;
  }>;
};

export type GallerySection = Shareable & {
  type: "gallery";
  title: string;
  /** Photos, and videos (see lib/media.ts). */
  images: Array<{ url: string; alt: string }>;
  /** One row to swipe; absent means the design's own arrangement. */
  layout?: "carousel";
};

export type TestimonialsSection = Shareable & {
  type: "testimonials";
  title: string;
  image?: SectionImage;
  items: Array<{
    name: string;
    role: string;
    quote: string;
    company?: string;
  }>;
};

export type FAQSection = Shareable & {
  type: "faq";
  title: string;
  items: Array<{
    question: string;
    answer: string;
  }>;
};

export type TeamSection = Shareable & {
  type: "team";
  title: string;
  subtitle: string;
  members: Array<{
    name: string;
    role: string;
    bio: string;
    photoUrl?: string;
    linkedinUrl?: string;
  }>;
};

/** The next events from the Events screen. Nothing about the events themselves is kept in the page. */
export type EventsSection = {
  type: "events";
  title: string;
  text: string;
};

/** The booking form, with what the Bookings screen says people can book. */
export type BookingSection = {
  type: "booking";
  title: string;
  text: string;
};

export type Section =
  | HeroSection
  | ServicesSection
  | RichTextSection
  | ValuesSection
  | ContactCardSection
  | BackedBySection
  | UseCasesSection
  | GallerySection
  | TestimonialsSection
  | FAQSection
  | TeamSection
  | EventsSection
  | BookingSection;

export type PageData = {
  seo: SeoData;
  sections: Section[];
};

export function isPageKey(key: string): key is PageKey {
  return key === "home" || key === "about" || key === "contact";
}

export function validatePageData(value: unknown): {
  ok: boolean;
  error?: string;
} {
  if (!value || typeof value !== "object") {
    return { ok: false, error: "JSON must be an object." };
  }

  const v = value as { seo?: unknown; sections?: unknown };

  if (!v.seo || typeof v.seo !== "object") {
    return { ok: false, error: "JSON must contain { seo: object }." };
  }
  if (!Array.isArray(v.sections)) {
    return { ok: false, error: "JSON must contain { sections: array }." };
  }

  // Validate that all sections have a type property
  for (const section of v.sections) {
    if (!section || typeof section !== "object" || !("type" in section)) {
      return { ok: false, error: "All sections must have a 'type' property." };
    }
  }

  return { ok: true };
}

export function defaultSection(type: Section["type"]): Section {
  switch (type) {
    case "events":
    case "booking":
      return { type, title: "", text: "" };
    case "hero":
      return {
        type: "hero",
        headline: "",
        subtext: "",
        ctaText: "",
        ctaHref: "",
      };
    case "services":
      return {
        type: "services",
        items: [{ title: "", desc: "" }],
      };
    case "richtext":
      return {
        type: "richtext",
        title: "",
        body: "",
      };
    case "values":
      return {
        type: "values",
        items: [{ title: "", desc: "" }],
      };
    case "contact_card":
      return {
        type: "contact_card",
        showForm: true,
        mapLink: "",
      };
    case "backed_by":
      return {
        type: "backed_by",
        title: "",
        logos: [{ name: "", url: null }],
      };
    case "use_cases":
      return {
        type: "use_cases",
        title: "",
        description: "",
        items: [
          {
            title: "",
            description: "",
            linkText: "",
            linkHref: "",
          },
        ],
      };
    case "gallery":
      return {
        type: "gallery",
        title: "",
        images: [{ url: "", alt: "" }],
      };
    case "testimonials":
      return {
        type: "testimonials",
        title: "",
        items: [
          {
            name: "",
            role: "",
            quote: "",
            company: "",
          },
        ],
      };
    case "faq":
      return {
        type: "faq",
        title: "",
        items: [
          {
            question: "",
            answer: "",
          },
        ],
      };
    case "team":
      return {
        type: "team",
        title: "",
        subtitle: "",
        members: [
          {
            name: "",
            role: "",
            bio: "",
            photoUrl: "",
            linkedinUrl: "",
          },
        ],
      };
  }
}

export function defaultPageData(key: PageKey): PageData {
  const seo: SeoData = { title: "", description: "" };

  if (key === "home") {
    return {
      seo,
      sections: [
        defaultSection("hero"),
        defaultSection("services"),
        defaultSection("values"),
        defaultSection("backed_by"),
        defaultSection("use_cases"),
        defaultSection("testimonials"),
        defaultSection("gallery"),
        defaultSection("faq"),
        defaultSection("contact_card"),
      ],
    };
  }

  if (key === "about") {
    return {
      seo,
      sections: [
        defaultSection("hero"),
        defaultSection("richtext"),
        defaultSection("team"),
        defaultSection("values"),
        defaultSection("testimonials"),
        defaultSection("gallery"),
        defaultSection("faq"),
        defaultSection("contact_card"),
      ],
    };
  }

  return {
    seo,
    sections: [
      defaultSection("hero"),
      defaultSection("contact_card"),
      defaultSection("faq"),
      defaultSection("richtext"),
    ],
  };
}

