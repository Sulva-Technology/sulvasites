"use client";

import type { TemplateProps } from "@/templates/registry";
import type { GlassDesign } from "@/templates/shared/glass/design";
import GlassTemplate from "@/templates/shared/glass/GlassTemplate";
import { describe } from "@/templates/shared/glass/lib";
import Blocks from "./Blocks";
import Hero from "./Hero";
import "./template20.css";

const DESIGN: GlassDesign = {
  key: "t20",
  className: "template20",
  fonts: "https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@75..125,400..900&display=swap",
  words: { cart: "cart", search: "Search phones, laptops, chargers", grid: "On the shelf now" },
  header: "bar",
  orbs: true,
  facet: { title: "Condition", labels: ["Condition"] },
  line: (p) => describe(p.description).lead,
  cardChip: ["Condition"],
  Hero,
  Blocks,
};

/** "Volt": phones, laptops and gadgets. Loud yellow, wide type, everything built to be compared. Built on the shared glass kit; this folder holds what is its own. */
export default function Template20(props: TemplateProps) {
  return <GlassTemplate {...props} design={DESIGN} />;
}
