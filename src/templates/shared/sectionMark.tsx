import type { ReactNode } from "react";

import type { Section } from "@/lib/pageSchema";
import SiteBlock from "./blocks/SiteBlock";
import SectionMark from "./SectionMarkBox";

/** Renders a page's sections. Events and booking look after themselves, in every design; in the live editor each one is marked so a tap can be traced to its section. */
export function mapSections(sections: Section[], render: (section: Section, index: number) => ReactNode): ReactNode[] {
  return sections.map((section, i) => (
    <SectionMark key={`${section.type}-${i}`} index={i}>{section.type === "events" || section.type === "booking" ? <SiteBlock section={section} sectionIndex={i} /> : render(section, i)}</SectionMark>
  ));
}
