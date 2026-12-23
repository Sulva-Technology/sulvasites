"use client";

import EditableText from "@/components/inline-editor/EditableText";
import type { GallerySection } from "@/lib/pageSchema";
import { GalleryLayout, GalleryMedia } from "@/templates/shared/gallery";
import { useSectionEditor } from "@/templates/shared/edit";

/** Captioned plates in a three-column masonry, like a photo essay. */
export default function T17Gallery({ section, sectionIndex }: { section: GallerySection; sectionIndex?: number }) {
  const { enabled, set } = useSectionEditor(section, sectionIndex);
  const images = (section.images ?? []).filter((im) => im.url?.trim());
  if (!enabled && images.length === 0) return null;
  return (
    <section className="t17-section">
      <div className="t17-container">
        <div className="t17-rule-head t17-reveal">
          <EditableText as="h2" className="t17-kicker" value={section.title || (enabled ? "" : "In pictures")} placeholder="Gallery title" onCommit={(next) => set({ title: next })} />
        </div>
        <GalleryLayout section={section}>
          <div className="t17-plates">
            {images.map((im, i) => (
              <figure key={i} className="t17-plate t17-reveal">
                <GalleryMedia img={im} />
                {im.alt ? (
                  <figcaption>
                    <span>Fig. {i + 1}</span> {im.alt}
                  </figcaption>
                ) : null}
              </figure>
            ))}
          </div>
        </GalleryLayout>
      </div>
    </section>
  );
}
