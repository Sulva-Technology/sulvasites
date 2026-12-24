"use client";

import type { TemplateProps } from "@/templates/registry";
import type { GlassDesign } from "@/templates/shared/glass/design";
import GlassTemplate from "@/templates/shared/glass/GlassTemplate";
import { describe, factOf } from "@/templates/shared/glass/lib";
import Blocks from "./Blocks";
import Hero from "./Hero";
import "./template21.css";

const DESIGN: GlassDesign = {
  key: "t21",
  className: "template21",
  fonts: "https://fonts.googleapis.com/css2?family=Gabarito:wght@400..900&display=swap",
  words: { cart: "basket", search: "What are you cooking today?", grid: "From the market" },
  header: "search",
  facet: null,
  line: (p) => factOf(describe(p.description).facts, "Sold by", "Unit", "Pack") || describe(p.description).lead,
  cardStepper: true,
  Hero,
  Blocks,
};

/** "Basket": groceries and foodstuff. Market colours, a search bar up front, steppers on every card. Built on the shared glass kit; this folder holds what is its own. */
export default function Template21(props: TemplateProps) {
  return <GlassTemplate {...props} design={DESIGN} />;
}
