"use client";

import { Fragment } from "react";

import type { PageData } from "@/lib/pageSchema";
import { mapSections } from "@/templates/shared/sectionMark";
import { useGlass } from "../ctx";
import BackedBy from "./BackedBy";
import ContactCard from "./ContactCard";
import FAQ from "./FAQ";
import Gallery from "./Gallery";
import PageHero from "./PageHero";
import RichText from "./RichText";
import Services from "./Services";
import Team from "./Team";
import Testimonials from "./Testimonials";
import UseCases from "./UseCases";
import Values from "./Values";

/**
 * Every section type, on any page, so sections added in the editor always show. Only the first services and
 * contact sections carry the `#services` and `#contact` anchors. On the home page a stocked shop adds the
 * design's own storefront blocks straight after the hero.
 */
export default function Sections({ pageData }: { pageData: PageData }) {
  const { pageKind, shop, design } = useGlass();
  const sections = (pageData.sections || []).filter((s): s is NonNullable<typeof s> => s != null && s.type != null);
  const firstServices = sections.findIndex((s) => s.type === "services");
  const firstForm = sections.findIndex((s) => s.type === "contact_card" && s.showForm);
  const firstContact = firstForm >= 0 ? firstForm : sections.findIndex((s) => s.type === "contact_card");
  const storefront = pageKind === "home" && !!shop && shop.products.length > 0;
  const heroFirst = sections[0]?.type === "hero";

  return (
    <>
      {storefront && !heroFirst ? <design.Blocks /> : null}
      {mapSections(sections, (section, i) => {
        const key = `${section.type}-${i}`;
        switch (section.type) {
          case "hero":
            return (
              <Fragment key={key}>
                {i === 0 && pageKind === "home" ? <design.Hero section={section} sectionIndex={i} /> : <PageHero section={section} sectionIndex={i} closing={i > 0} />}
                {i === 0 && storefront ? <design.Blocks /> : null}
              </Fragment>
            );
          case "services":
            return <Services key={key} section={section} sectionIndex={i} anchor={i === firstServices} />;
          case "richtext":
            return <RichText key={key} section={section} sectionIndex={i} />;
          case "values":
            return <Values key={key} section={section} sectionIndex={i} />;
          case "backed_by":
            return <BackedBy key={key} section={section} sectionIndex={i} />;
          case "use_cases":
            return <UseCases key={key} section={section} sectionIndex={i} />;
          case "testimonials":
            return <Testimonials key={key} section={section} sectionIndex={i} />;
          case "gallery":
            return <Gallery key={key} section={section} sectionIndex={i} />;
          case "team":
            return <Team key={key} section={section} sectionIndex={i} />;
          case "faq":
            return <FAQ key={key} section={section} sectionIndex={i} />;
          case "contact_card":
            return <ContactCard key={key} section={section} anchor={i === firstContact} />;
          default:
            return null;
        }
      })}
    </>
  );
}
