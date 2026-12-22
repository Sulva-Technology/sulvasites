import type { ReactNode } from "react";

import type { Section } from "@/lib/pageSchema";
import SectionMark from "./SectionMarkBox";

/** Renders a page's sections; in the live editor each one is marked so a tap can be traced to its section. */
export function mapSections(sections: Section[], render: (section: Section, index: number) => ReactNode): ReactNode[] {
  return sections.map((section, i) => (
    <SectionMark key={`${section.type}-${i}`} index={i}>{render(section, i)}</SectionMark>
  ));
}
