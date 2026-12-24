"use client";

import EditableText from "@/components/inline-editor/EditableText";
import type { ServicesSection } from "@/lib/pageSchema";
import { useSectionEditor } from "@/templates/shared/edit";
import { itemPhoto } from "@/templates/shared/photos";
import { useGlass } from "../ctx";
import Img from "../parts/Img";

/** What the shop offers: photo tiles with the words on a strip of glass along the bottom. */
export default function Services({ section, sectionIndex, anchor }: { section: ServicesSection; sectionIndex?: number; anchor?: boolean }) {
  const { photos } = useGlass();
  const { enabled, setItem } = useSectionEditor(section, sectionIndex);
  if (!enabled && !section.items?.some((it) => it.title?.trim())) return null;
  const items = enabled ? (section.items?.length ? section.items : [{ title: "", desc: "" }]) : section.items.filter((it) => it.title?.trim());

  return (
    <section id={anchor ? "services" : undefined} className="gx-section">
      <div className="gx-container">
        <h2 className="gx-h2 gx-reveal">What we do for you</h2>
        <ul className="gx-tiles" data-count={Math.min(items.length, 4)}>
          {items.map((it, idx) => {
            const photo = itemPhoto(it, photos.length ? photos[(idx + 1) % photos.length] : null);
            return (
              <li key={idx} className="gx-tile gx-reveal" style={{ ["--d" as string]: idx % 4 }}>
                <span className="gx-tile-photo" data-item-photo={idx} aria-hidden="true">
                  {photo ? <Img src={photo.url} /> : null}
                </span>
                <div className="gx-tile-text gx-glass">
                  <EditableText as="h3" className="gx-h3" value={it.title ?? ""} placeholder="Service name" onCommit={(next) => setItem("items", items, idx, { title: next })} />
                  {it.desc || enabled ? (
                    <EditableText as="p" value={it.desc ?? ""} placeholder="What it includes and who it is for." multiline onCommit={(next) => setItem("items", items, idx, { desc: next })} />
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
