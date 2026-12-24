"use client";

import EditableText from "@/components/inline-editor/EditableText";
import type { GallerySection } from "@/lib/pageSchema";
import { useSectionEditor } from "@/templates/shared/edit";
import { GalleryLayout, GalleryMedia } from "@/templates/shared/gallery";
import { useFitsIndustry } from "@/templates/shared/fit";

/**
 * "Campus life": rounded photos in a bento grid whose layout is picked from the photo count
 * (1–6+), so rows never leave holes; captions sit on small pills. Hidden for visitors when empty.
 */
export default function T10Gallery({ section, sectionIndex }: { section: GallerySection; sectionIndex?: number }) {
  const fit = useFitsIndustry();
  const { enabled, set } = useSectionEditor(section, sectionIndex);
  const title = section.title || (enabled ? "" : "Life on campus");
  const real = (section.images ?? []).filter((img) => img.url);
  if (!enabled && real.length === 0) return null;
  const images = enabled
    ? section.images?.length
      ? section.images
      : Array.from({ length: 4 }, () => ({ url: "", alt: "" }))
    : real;
  const n = images.length;

  return (
    <section className="t10-section t10-gallery-section">
      <div className="t10-container">
        <header className="t10-head t10-head-split t10-reveal">
          <div>
            <span className="t10-kicker">{fit ? "Campus life" : "Gallery"}</span>
            <EditableText as="h2" className="t10-h2" value={title} placeholder="Gallery title" onCommit={(next) => set({ title: next })} />
          </div>
        </header>

        <GalleryLayout section={section}>
          <div
            className="t10-bento"
            data-count={n >= 6 ? "many" : n}
            data-rem={n >= 6 ? (n - 5) % 3 : undefined}
            data-odd={(n - 1) % 2 === 1}
          >
            {images.map((img, idx) =>
              img.url ? (
                <figure key={idx} className="t10-bento-item t10-reveal">
                  {/* The description is shown (and read) once, as the figcaption below. */}
                  <GalleryMedia img={img} alt="" />
                  {img.alt ? <figcaption>{img.alt}</figcaption> : null}
                </figure>
              ) : (
                <figure key={idx} className="t10-bento-item t10-bento-empty">
                  <span>Photo {idx + 1}</span>
                </figure>
              ),
            )}
          </div>
        </GalleryLayout>
      </div>
    </section>
  );
}
