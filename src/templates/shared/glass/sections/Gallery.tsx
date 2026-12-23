"use client";

import { useRef, useState } from "react";

import EditableText from "@/components/inline-editor/EditableText";
import { isVideoUrl } from "@/lib/media";
import type { GallerySection } from "@/lib/pageSchema";
import { useSectionEditor } from "@/templates/shared/edit";
import { GalleryLayout, GalleryMedia } from "@/templates/shared/gallery";
import { useGlass } from "../ctx";
import Lightbox from "../parts/Lightbox";

/** Photos and videos as an even wall; tapping one opens it full screen. Hidden for visitors when empty. */
export default function Gallery({ section, sectionIndex }: { section: GallerySection; sectionIndex?: number }) {
  const { design } = useGlass();
  const { enabled, set } = useSectionEditor(section, sectionIndex);
  const [box, setBox] = useState<{ at: number; root: HTMLElement } | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const real = (section.images ?? []).filter((img) => img.url);
  if (!enabled && real.length === 0) return null;

  const open = (at: number, el: HTMLElement) => {
    const root = el.closest<HTMLElement>(`.${design.className}`);
    if (!root) return;
    openerRef.current = el;
    setBox({ at, root });
  };
  const close = () => {
    setBox(null);
    // Safari does not focus a clicked button, so focus is handed back once the viewer is gone.
    requestAnimationFrame(() => openerRef.current?.focus());
  };
  const label = (i: number) => real[i]?.alt?.trim() || (isVideoUrl(real[i]?.url) ? "Video" : `Photo ${i + 1}`);

  return (
    <section className="gx-section">
      <div className="gx-container">
        <EditableText as="h2" className="gx-h2 gx-reveal" value={section.title || (enabled ? "" : "Gallery")} placeholder="Gallery" onCommit={(next) => set({ title: next })} />
        {real.length === 0 ? (
          <ul className="gx-wall">
            {[1, 2, 3].map((n) => (
              <li key={n} className="gx-wall-empty gx-glass">Photo {n}</li>
            ))}
          </ul>
        ) : (
          <GalleryLayout section={section}>
            <ul className="gx-wall">
              {real.map((img, i) => (
                <li key={i} className="gx-reveal" style={{ ["--d" as string]: i % 3 }}>
                  <button type="button" onClick={(e) => open(i, e.currentTarget)} aria-label={`Open ${label(i)}`}>
                    <GalleryMedia img={img} alt="" still />
                    {img.alt?.trim() || isVideoUrl(img.url) ? <span className="gx-wall-cap gx-glass">{isVideoUrl(img.url) ? `▶ ${label(i)}` : label(i)}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          </GalleryLayout>
        )}
      </div>
      {box ? <Lightbox images={real} startAt={box.at} portalTo={box.root} onClose={close} /> : null}
    </section>
  );
}
