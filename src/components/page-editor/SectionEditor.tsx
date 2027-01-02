"use client";

import type { ReactNode } from "react";

import type { Section, SectionImage } from "@/lib/pageSchema";
import { isSharedType } from "@/lib/sharedContent";
import { borrowsPicture, hasSectionPicture, type SectionPlace } from "@/templates/shared/photos";
import BackedByEditor from "./BackedByEditor";
import BlockEditor from "./BlockEditor";
import ContactCardEditor from "./ContactCardEditor";
import FAQEditor from "./FAQEditor";
import GalleryEditor from "./GalleryEditor";
import HeroEditor from "./HeroEditor";
import ImageField, { useSiteTemplateKey } from "./ImageField";
import RichTextEditor from "./RichTextEditor";
import ServicesEditor from "./ServicesEditor";
import TeamEditor from "./TeamEditor";
import TestimonialsEditor from "./TestimonialsEditor";
import UseCasesEditor from "./UseCasesEditor";
import ValuesEditor from "./ValuesEditor";

/** The form for any section: its fields, its picture when the design shows one, and how its list is shared. */
export default function SectionEditor({ section, place, onChange }: { section: Section; place: SectionPlace; onChange: (next: Section) => void }) {
  const templateKey = useSiteTemplateKey();
  const image = (section as { image?: SectionImage }).image;
  const setImage = (next: SectionImage | undefined) => {
    const copy = { ...section } as Section & { image?: SectionImage };
    if (next?.url) copy.image = next;
    else delete copy.image;
    onChange(copy);
  };

  return (
    <div className="space-y-4">
      {fieldsFor(section, onChange)}
      {hasSectionPicture(templateKey, section.type, place) ? (
        <div>
          <ImageField
            label={section.type === "hero" ? "Main picture" : "Picture"}
            value={image?.url ?? ""}
            onChange={(url) => setImage({ url, alt: image?.alt ?? "" })}
            onPick={(url, alt) => setImage({ url, alt })}
          />
          {image?.url ? null : <p className="mt-1 text-xs text-gray-500">{borrowsPicture(templateKey, section.type) ? "None chosen, so a photo from your gallery is shown here." : "None chosen, so this section shows its text only."}</p>}
        </div>
      ) : null}
      {isSharedType(section.type) ? (
        <label className="flex items-start gap-2 rounded border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-700">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={!(section as { separate?: boolean }).separate}
            onChange={(e) => {
              const copy = { ...section } as Section & { separate?: boolean };
              if (e.target.checked) delete copy.separate;
              else copy.separate = true;
              onChange(copy);
            }}
          />
          <span>
            <b className="font-medium">Same on every page.</b> Changes here also show on other pages with these items. Untick to keep this page&apos;s list separate.
          </span>
        </label>
      ) : null}
    </div>
  );
}

function fieldsFor(section: Section, onChange: (next: Section) => void): ReactNode {
  switch (section.type) {
    case "hero": return <HeroEditor value={section} onChange={onChange} />;
    case "services": return <ServicesEditor value={section} onChange={onChange} />;
    case "richtext": return <RichTextEditor value={section} onChange={onChange} />;
    case "values": return <ValuesEditor value={section} onChange={onChange} />;
    case "contact_card": return <ContactCardEditor value={section} onChange={onChange} />;
    case "backed_by": return <BackedByEditor value={section} onChange={onChange} />;
    case "use_cases": return <UseCasesEditor value={section} onChange={onChange} />;
    case "gallery": return <GalleryEditor value={section} onChange={onChange} />;
    case "testimonials": return <TestimonialsEditor value={section} onChange={onChange} />;
    case "faq": return <FAQEditor value={section} onChange={onChange} />;
    case "team": return <TeamEditor value={section} onChange={onChange} />;
    case "events":
    case "booking": return <BlockEditor value={section} onChange={onChange} />;
    default: return null;
  }
}
