"use client";

import { useState } from "react";

import EditableText from "@/components/inline-editor/EditableText";
import type { GallerySection } from "@/lib/pageSchema";
import { useSectionEditor } from "@/templates/shared/edit";
import { isVideoUrl } from "@/lib/media";
import { GalleryLayout, GalleryMedia } from "@/templates/shared/gallery";
import PhotoViewer from "@/templates/shared/PhotoViewer";

/**
 * "Gallery" as a journal: one big photo on the left, the next four as a list on the right and any
 * further photos in a strip below. Photos open in a lightbox. Hidden for visitors when empty.
 */
export default function T14Gallery({ section, sectionIndex }: { section: GallerySection; sectionIndex?: number }) {
  const { enabled, set } = useSectionEditor(section, sectionIndex);
  const [box, setBox] = useState<number | null>(null);
  const title = section.title || (enabled ? "" : "Gallery");
  const real = (section.images ?? []).filter((img) => img.url);
  if (!enabled && real.length === 0) return null;

  const open = (i: number, el: HTMLElement) => {
    // Safari does not focus a tapped button; the viewer hands focus back to it.
    el.focus({ preventScroll: true });
    setBox(i);
  };
  const label = (i: number) =>
    isVideoUrl(real[i]?.url) ? `▶ ${real[i].alt?.trim() || "Video"}` : real[i]?.alt?.trim() || `Photo ${i + 1}`;
  const chipTitle = section.title?.trim() || "Gallery";

  return (
    <section className="t14-section t14-jr">
      <div className="t14-container">
        <header className="t14-jr-head t14-reveal">
          <EditableText as="h2" className="t14-h2" value={title} placeholder="Gallery" onCommit={(next) => set({ title: next })} />
          {real.length > 0 ? (
            <button type="button" className="t14-pill t14-pill-soft" onClick={(e) => open(0, e.currentTarget)}>
              View all
            </button>
          ) : null}
        </header>

        {real.length === 0 ? (
          <ul className="t14-jr-empty">
            {[1, 2, 3].map((n) => (
              <li key={n}>Photo {n}</li>
            ))}
          </ul>
        ) : (
          <GalleryLayout section={section}>
            <div className="t14-jr-grid" data-solo={real.length === 1}>
              <button
                type="button"
                className="t14-jr-big t14-reveal"
                onClick={(e) => open(0, e.currentTarget)}
                aria-label={`Open photo 1: ${label(0)}`}
              >
                <GalleryMedia img={real[0]} alt="" still />
                <span className="t14-chip t14-jr-cap">{label(0)}</span>
                <span className="t14-chip t14-jr-count">{real.length} photos</span>
              </button>

              {real.length > 1 ? (
                <ul className="t14-jr-list t14-reveal">
                  {real.slice(1, 5).map((img, k) => {
                    const i = k + 1;
                    return (
                      <li key={i}>
                        <button type="button" className="t14-jr-row" onClick={(e) => open(i, e.currentTarget)}>
                          <GalleryMedia img={img} alt="" still />
                          <span className="t14-jr-meta">
                            <span className="t14-chip t14-jr-tag">{chipTitle}</span>
                            <span className="t14-jr-alt">{label(i)}</span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </div>

            {real.length > 5 ? (
              <ul className="t14-jr-strip t14-reveal">
                {real.slice(5).map((img, k) => (
                  <li key={k}>
                    <button type="button" onClick={(e) => open(k + 5, e.currentTarget)} aria-label={`Open photo ${k + 6}: ${label(k + 5)}`}>
                      <GalleryMedia img={img} alt="" still />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </GalleryLayout>
        )}
      </div>
      {box !== null ? <PhotoViewer images={real} startAt={box} onClose={() => setBox(null)} /> : null}
    </section>
  );
}
