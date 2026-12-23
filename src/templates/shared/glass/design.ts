import type { ComponentType } from "react";

import type { HeroSection } from "@/lib/pageSchema";
import type { ShopProduct } from "@/lib/shop/types";

export type HeroProps = { section: HeroSection; sectionIndex?: number };

/**
 * What makes one glass shop differ from the next. The kit in this folder holds everything the designs share
 * (cart, checkout, product page, content sections, editing); each design supplies its own words, header,
 * home hero, home blocks and product line, and its own palette and look in its CSS.
 */
export type GlassDesign = {
  key: string;
  /** Root class of the design ("template19"); the live editor looks the root up by it. */
  className: string;
  /** Google Fonts stylesheet. */
  fonts: string;
  words: {
    /** What the cart is called, lowercase: "bag", "cart" or "basket". */
    cart: "bag" | "cart" | "basket";
    search: string;
    /** Heading over the product grid on the home page. */
    grid: string;
  };
  /** "bar": brand, links, actions. "search": a search field in the bar. "split": the brand in the middle. */
  header: "bar" | "search" | "split";
  /** Parts drawn on deep glass (brand colour, white text) instead of pale glass. */
  deep?: Array<"bar" | "card" | "buy">;
  /** Coloured discs drawn behind every page instead of a blurred photo. */
  orbs?: boolean;
  /** How shoppers narrow this kind of shop down, read from product details or options ("Mood", "Condition"). */
  facet: { title: string; labels: string[] } | null;
  /** The line under a product's name on its card. */
  line: (product: ShopProduct) => string;
  /** Cards carry a full-width add button that turns into a stepper. */
  cardStepper?: boolean;
  /** Shows a product's condition on its card. */
  cardChip?: string[];
  Hero: ComponentType<HeroProps>;
  /** Storefront blocks under the home hero, while the shop has products. */
  Blocks: ComponentType;
};

/** Class for a pane of glass, in the tone this design gives that part. */
export const pane = (design: GlassDesign, part: "bar" | "card" | "buy") => (design.deep?.includes(part) ? "gx-glass gx-deep" : "gx-glass");
