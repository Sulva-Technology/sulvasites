"use client";

import type { TemplateProps } from "@/templates/registry";
import type { GlassDesign } from "@/templates/shared/glass/design";
import GlassTemplate from "@/templates/shared/glass/GlassTemplate";
import { describe, factOf } from "@/templates/shared/glass/lib";
import Blocks from "./Blocks";
import Hero from "./Hero";
import "./template22.css";

const DESIGN: GlassDesign = {
  key: "t22",
  className: "template22",
  fonts: "https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400..800&display=swap",
  words: { cart: "cart", search: "Search the showroom", grid: "In the showroom" },
  header: "bar",
  facet: { title: "Material", labels: ["Material"] },
  line: (p) => {
    const { facts, lead } = describe(p.description);
    const width = factOf(facts, "Width", "Wide");
    const more = factOf(facts, "Material", "Finish");
    return width ? `${width} wide${more ? `, ${more.toLowerCase()}` : ""}` : lead;
  },
  Hero,
  Blocks,
};

/** "Loft": furniture and home. A room you can shop from, and sizes that answer "will it fit?". Built on the shared glass kit; this folder holds what is its own. */
export default function Template22(props: TemplateProps) {
  return <GlassTemplate {...props} design={DESIGN} />;
}
