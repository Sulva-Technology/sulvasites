"use client";

import type { TemplateProps } from "@/templates/registry";
import type { GlassDesign } from "@/templates/shared/glass/design";
import GlassTemplate from "@/templates/shared/glass/GlassTemplate";
import { describe, factOf } from "@/templates/shared/glass/lib";
import Blocks from "./Blocks";
import Hero from "./Hero";
import "./template23.css";

const DESIGN: GlassDesign = {
  key: "t23",
  className: "template23",
  fonts: "https://fonts.googleapis.com/css2?family=Figtree:wght@400;500;600;700&family=Tenor+Sans&display=swap",
  words: { cart: "bag", search: "Search the cabinet", grid: "The front cabinet" },
  header: "split",
  deep: ["bar", "card", "buy"],
  facet: { title: "Occasion", labels: ["Occasion"] },
  line: (p) => factOf(describe(p.description).facts, "Metal", "Material") || describe(p.description).lead,
  Hero,
  Blocks,
};

/** "Carat": jewellery, watches and bags. Deep green, square edges, shopped by occasion, engraved to order. Built on the shared glass kit; this folder holds what is its own. */
export default function Template23(props: TemplateProps) {
  return <GlassTemplate {...props} design={DESIGN} />;
}
