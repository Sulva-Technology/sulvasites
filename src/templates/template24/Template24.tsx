"use client";

import type { TemplateProps } from "@/templates/registry";
import type { GlassDesign } from "@/templates/shared/glass/design";
import GlassTemplate from "@/templates/shared/glass/GlassTemplate";
import { describe, factOf } from "@/templates/shared/glass/lib";
import Blocks from "./Blocks";
import Hero from "./Hero";
import "./template24.css";

const DESIGN: GlassDesign = {
  key: "t24",
  className: "template24",
  fonts: "https://fonts.googleapis.com/css2?family=Fredoka:wght@400;500;600;700&display=swap",
  words: { cart: "bag", search: "Who is it for?", grid: "Toys and gifts" },
  header: "bar",
  facet: { title: "Age", labels: ["Age"] },
  line: (p) => factOf(describe(p.description).facts, "Age") || describe(p.description).lead,
  Hero,
  Blocks,
};

/** "Ribbon": gifts, toys and children. Round and bright, shopped by age, wrapped with a card. Built on the shared glass kit; this folder holds what is its own. */
export default function Template24(props: TemplateProps) {
  return <GlassTemplate {...props} design={DESIGN} />;
}
