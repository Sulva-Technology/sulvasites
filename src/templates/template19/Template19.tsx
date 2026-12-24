"use client";

import type { TemplateProps } from "@/templates/registry";
import type { GlassDesign } from "@/templates/shared/glass/design";
import GlassTemplate from "@/templates/shared/glass/GlassTemplate";
import { describe, factOf } from "@/templates/shared/glass/lib";
import Blocks from "./Blocks";
import Hero from "./Hero";
import "./template19.css";

const DESIGN: GlassDesign = {
  key: "t19",
  className: "template19",
  fonts: "https://fonts.googleapis.com/css2?family=Bodoni+Moda:ital,opsz,wght@0,6..96,400..600;1,6..96,400..600&family=Jost:wght@400;500;600&display=swap",
  words: { cart: "bag", search: "Search the shop", grid: "On the dressing table" },
  header: "bar",
  deep: ["bar"],
  facet: { title: "Mood", labels: ["Mood"] },
  line: (p) => factOf(describe(p.description).facts, "Type", "Kind") || describe(p.description).lead,
  Hero,
  Blocks,
};

/** "Sillage": perfume, skincare and make-up. Wine-dark, blush type, shopped by mood. Built on the shared glass kit; this folder holds what is its own. */
export default function Template19(props: TemplateProps) {
  return <GlassTemplate {...props} design={DESIGN} />;
}
