// Design guidance injected into page-writing prompts so AI copy fits the visual design
// instead of fighting it. Pure; relative imports only.

export type DesignIntent = {
  /** One-line visual character of the template. */
  voice: string;
  /** Accent hex used for buttons / links / CTAs; copy must not invent another colour. */
  accent: string;
  /** Dark band / footer colour. */
  accent2: string;
  /** Whether the template opens dark by default. */
  darkFirst: boolean;
  /** Composition note per section type, e.g. hero = wide shot. */
  sectionRoles: Partial<Record<string, string>>;
  /** Max headline words for this template's hero. */
  heroMaxWords: number;
  /** Photo style the template's gallery should carry. */
  photoStyle: string;
};

/** Per-template design intents. Colours match templateTheme.ts defaults. */
export const DESIGN_INTENTS: Record<string, DesignIntent> = {
  t1: {
    voice: "Crisp, confident, corporate. One accent against near-black and white.",
    accent: "#0ea58c",
    accent2: "#0b1220",
    darkFirst: false,
    heroMaxWords: 7,
    sectionRoles: {
      hero: "Wide establishing shot of the workspace or team at work.",
      services: "Detail close-ups — tools, documents, product surfaces.",
      values: "Quiet, spacious; single object per card.",
      gallery: "Client work and process photos, consistent framing.",
    },
    photoStyle: "Clean daylight, shallow depth, neutral interiors.",
  },
  t2: {
    voice: "Glossy editorial. Magazine layout, serif headlines, bold single accent.",
    accent: "#9e1b3c",
    accent2: "#141212",
    darkFirst: false,
    heroMaxWords: 6,
    sectionRoles: {
      hero: "Full-bleed creative work shot, moody lighting.",
      use_cases: "Project spreads, full-bleed or wide crop.",
      gallery: "Curated series, consistent colour treatment.",
    },
    photoStyle: "Editorial, high contrast, intentional colour grading.",
  },
  t3: {
    voice: "Light glass, personal brand. Soft accent, lots of air.",
    accent: "#3d6bff",
    accent2: "#14151a",
    darkFirst: false,
    heroMaxWords: 6,
    sectionRoles: {
      hero: "Portrait or detail of the person behind the work.",
      gallery: "Portfolio pieces, even grid, natural light.",
    },
    photoStyle: "Soft daylight, personal, unposed.",
  },
  t4: {
    voice: "Tech product. Light + dark modes, violet accent, clean geometry.",
    accent: "#6c5cff",
    accent2: "#0c0e1a",
    darkFirst: false,
    heroMaxWords: 6,
    sectionRoles: {
      hero: "Product screenshot or abstract tech detail, wide.",
      services: "Feature close-ups, isometric or flat.",
    },
    photoStyle: "Clean product photography, studio light, cool tones.",
  },
  t5: {
    voice: "Beauty & booking. Glow, rose accent, dark bands.",
    accent: "#d0567b",
    accent2: "#221a1f",
    darkFirst: false,
    heroMaxWords: 6,
    sectionRoles: {
      hero: "Treatment close-up or texture detail, soft light.",
      gallery: "Before/after-adjacent results, consistent framing.",
    },
    photoStyle: "Warm soft light, skin tones, detail-focused.",
  },
  t6: {
    voice: "Real estate. Catalogue style, forest green, light/dark.",
    accent: "#3e6b48",
    accent2: "#161615",
    darkFirst: false,
    heroMaxWords: 6,
    sectionRoles: {
      hero: "Exterior or interior hero of a property, wide.",
      gallery: "Property shots, consistent angle, bright daylight.",
    },
    photoStyle: "Architectural, bright, vertical lines straight.",
  },
  t7: {
    voice: "Restaurant. Glass look, floating navbar, burnt-orange accent, dark + light.",
    accent: "#c2512e",
    accent2: "#16110e",
    darkFirst: false,
    heroMaxWords: 6,
    sectionRoles: {
      hero: "Signature dish or dining room, moody warm light.",
      gallery: "Plated food, close-up, appetising.",
    },
    photoStyle: "Warm food photography, shallow depth, natural light.",
  },
  t8: {
    voice: "Clinic & health. Mint accent, clean, reassuring.",
    accent: "#0f8a7e",
    accent2: "#0d2b33",
    darkFirst: false,
    heroMaxWords: 7,
    sectionRoles: {
      hero: "Calm clinic interior or care detail, bright.",
      team: "Staff portraits, neutral background, even light.",
    },
    photoStyle: "Clean, bright, clinical but warm.",
  },
  t9: {
    voice: "Fitness. Red accent, high energy, black bands.",
    accent: "#e5322d",
    accent2: "#0b0b0c",
    darkFirst: false,
    heroMaxWords: 6,
    sectionRoles: {
      hero: "Action shot, gym or studio, motion.",
      gallery: "Classes, equipment, energetic.",
    },
    photoStyle: "High energy, saturated colour, motion.",
  },
  t10: {
    voice: "Education. Royal blue, paper-warm background, trusted.",
    accent: "#2747d6",
    accent2: "#121a3a",
    darkFirst: false,
    heroMaxWords: 7,
    sectionRoles: {
      hero: "Classroom or campus detail, bright and welcoming.",
      gallery: "Students, facilities, events, natural light.",
    },
    photoStyle: "Bright, inclusive, documentary.",
  },
  t11: {
    voice: "Events. Violet accent, deep plum bands, celebration feel.",
    accent: "#7b2ff7",
    accent2: "#1b0f2e",
    darkFirst: false,
    heroMaxWords: 6,
    sectionRoles: {
      hero: "Event space dressed for a celebration, wide.",
      gallery: "Past events, guests, decor, candid moments.",
    },
    photoStyle: "Event photography, warm artificial light, candid.",
  },
  t12: {
    voice: "Trades & construction. Safety orange, steel, solid.",
    accent: "#f26b1d",
    accent2: "#1d2124",
    darkFirst: false,
    heroMaxWords: 7,
    sectionRoles: {
      hero: "Site or tool detail, natural light, honest.",
      gallery: "Finished projects, before-adjacent, consistent framing.",
    },
    photoStyle: "Documentary, natural light, no stock gloss.",
  },
  t13: {
    voice: "Fashion shop. Cinematic dark storefront, violet accent, serif headlines.",
    accent: "#6d5efc",
    accent2: "#0a0a0b",
    darkFirst: false,
    heroMaxWords: 6,
    sectionRoles: {
      hero: "Model or product hero, cinematic lighting, wide.",
      gallery: "Lookbook shots, consistent styling.",
    },
    photoStyle: "Fashion editorial, dramatic light, styled.",
  },
  t14: {
    voice: "General store. Quiet product-first, blue accent, rounded cards.",
    accent: "#2563eb",
    accent2: "#0a0a0a",
    darkFirst: false,
    heroMaxWords: 6,
    sectionRoles: {
      hero: "Product group shot, clean background.",
      gallery: "Product grid, consistent lighting.",
    },
    photoStyle: "Product photography, clean, even light.",
  },
  t15: {
    voice: "Automotive. Obsidian glass, racing-red accent, cinematic hero.",
    accent: "#c8102e",
    accent2: "#050505",
    darkFirst: false,
    heroMaxWords: 6,
    sectionRoles: {
      hero: "Car hero, cinematic lighting, low angle, wide.",
      gallery: "Inventory, showroom, detail shots.",
    },
    photoStyle: "Automotive, dramatic, low angle, reflective surfaces.",
  },
  t16: {
    voice: "Community. Off-white, deep-blue bands, airy, serif headlines.",
    accent: "#166d9c",
    accent2: "#0f5c85",
    darkFirst: false,
    heroMaxWords: 7,
    sectionRoles: {
      hero: "Gathering or meeting space, wide, natural light.",
      gallery: "Events, services, community moments, candid.",
    },
    photoStyle: "Community documentary, warm, inclusive.",
  },
  t17: {
    voice: "Blog & publication. Warm paper or ink-dark, serif headlines, rust accent.",
    accent: "#c8462b",
    accent2: "#1c1a16",
    darkFirst: false,
    heroMaxWords: 7,
    sectionRoles: {
      hero: "Writer's desk or place, intimate, natural light.",
      gallery: "Places, events, personal artifacts.",
    },
    photoStyle: "Personal, intimate, documentary.",
  },
  t18: {
    voice: "Hotel & stays. Calm, welcoming, serif headlines, brass on deep green.",
    accent: "#8a5a22",
    accent2: "#13291f",
    darkFirst: false,
    heroMaxWords: 7,
    sectionRoles: {
      hero: "The property or its best room, wide, warm light.",
      gallery: "Rooms, bathrooms, common spaces and surroundings.",
    },
    photoStyle: "Interior and architecture, warm, natural light.",
  },
  t19: {
    voice: "Perfume and beauty shop. Wine-dark glass, blush type, Bodoni headlines.",
    accent: "#6d1730",
    accent2: "#2b0811",
    darkFirst: false,
    heroMaxWords: 6,
    sectionRoles: {
      hero: "Bottle or face close up, dark backdrop, one light source.",
      gallery: "Bottles, textures and faces, dark and warm.",
    },
    photoStyle: "Beauty still life, low light, deep reds and ambers.",
  },
  t20: {
    voice: "Phones and gadgets. Loud yellow, black extra-wide type, plain talk.",
    accent: "#ffc800",
    accent2: "#111111",
    darkFirst: false,
    heroMaxWords: 6,
    sectionRoles: {
      hero: "One device on a flat colour, hard light.",
      gallery: "Devices on plain colour, sharp and even.",
    },
    photoStyle: "Product on flat colour, crisp shadows.",
  },
  t21: {
    voice: "Groceries. Market greens and tomato red, rounded friendly type.",
    accent: "#c9300f",
    accent2: "#0b3f27",
    darkFirst: false,
    heroMaxWords: 6,
    sectionRoles: {
      hero: "Full market stall or heaped produce, bright daylight.",
      gallery: "Produce heaped close up, true colours.",
    },
    photoStyle: "Fresh food close up, bright daylight.",
  },
  t22: {
    voice: "Furniture and home. Deep teal and mustard over a real room.",
    accent: "#f2b705",
    accent2: "#14302f",
    darkFirst: false,
    heroMaxWords: 6,
    sectionRoles: {
      hero: "A whole room, straight on, daylight, pieces easy to pick out.",
      gallery: "Rooms and single pieces, daylight.",
    },
    photoStyle: "Interiors, daylight, straight lines.",
  },
  t23: {
    voice: "Jewellery and accessories. Emerald glass, fine capitals, still and sure.",
    accent: "#0b5c3c",
    accent2: "#06281a",
    darkFirst: false,
    heroMaxWords: 6,
    sectionRoles: {
      hero: "One piece close up on a natural texture.",
      gallery: "Pieces worn or on plain texture, close up.",
    },
    photoStyle: "Macro jewellery, soft light, dark greens.",
  },
  t24: {
    voice: "Gifts and toys. Magenta and grape, round type, warm and playful.",
    accent: "#b80676",
    accent2: "#3a0a52",
    darkFirst: false,
    heroMaxWords: 6,
    sectionRoles: {
      hero: "A wrapped gift or toy on a flat bright colour.",
      gallery: "Toys, gifts and parties, bright and close.",
    },
    photoStyle: "Bright still life, soft shadows.",
  },
};

export function getDesignIntent(templateKey: string): DesignIntent {
  return DESIGN_INTENTS[templateKey] ?? DESIGN_INTENTS.t1;
}

/** Render the DESIGN block appended to a page prompt's user section. */
export function renderDesignBlock(templateKey: string, sectionTypes: string[]): string {
  const d = getDesignIntent(templateKey);
  const roles = sectionTypes
    .map((t) => {
      const r = d.sectionRoles[t];
      if (!r) return "";
      return `- ${t}: ${r}`;
    })
    .filter(Boolean)
    .join("\n");

  return [
    "DESIGN (copy must fit this visual design; do not describe colours or layout in the copy itself)",
    `- Voice: ${d.voice}`,
    `- Accent: ${d.accent} (buttons, links, CTAs). Dark bands / footer: ${d.accent2}.`,
    `- Photo style: ${d.photoStyle}.`,
    roles ? `\nImage placement by section:\n${roles}` : "",
    `- Hero headline: at most ${d.heroMaxWords} words, names the offer or benefit.`,
    `- One accent only across the page; never invent a second brand colour or a different accent per section.`,
  ]
    .filter(Boolean)
    .join("\n");
}
