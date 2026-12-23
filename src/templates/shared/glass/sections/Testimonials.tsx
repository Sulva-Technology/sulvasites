"use client";

import EditableText from "@/components/inline-editor/EditableText";
import type { TestimonialsSection } from "@/lib/pageSchema";
import { useSectionEditor } from "@/templates/shared/edit";
import { ownImage } from "@/templates/shared/photos";
import { useGlass } from "../ctx";
import Img from "../parts/Img";

/** What customers said, on glass over a photo. No stars: these sections carry no ratings. */
export default function Testimonials({ section, sectionIndex }: { section: TestimonialsSection; sectionIndex?: number }) {
  const { photos } = useGlass();
  const { enabled, set, setItem } = useSectionEditor(section, sectionIndex);
  if (!enabled && !section.items?.some((t) => t.quote?.trim())) return null;
  const items = enabled ? (section.items?.length ? section.items : [{ name: "", role: "", quote: "" }]) : section.items.filter((t) => t.quote?.trim());
  const photo = ownImage(section) ?? photos[2] ?? photos[0];

  return (
    <section className="gx-photoband gx-said" data-photo={!!photo}>
      {photo ? <Img className="gx-band-img" src={photo.url} /> : null}
      <div className="gx-container">
        <EditableText as="h2" className="gx-h2 gx-reveal" value={section.title || (enabled ? "" : "What customers say")} placeholder="What customers say" onCommit={(next) => set({ title: next })} />
        <ul className="gx-quotes" data-count={Math.min(items.length, 3)}>
          {items.map((t, idx) => (
            <li key={idx} className="gx-reveal" style={{ ["--d" as string]: idx % 3 }}>
              <figure className="gx-quote gx-glass">
                <EditableText as="blockquote" value={t.quote ?? ""} placeholder="What a customer said about their order." multiline onCommit={(next) => setItem("items", items, idx, { quote: next })} />
                <figcaption>
                  {t.name || enabled ? <EditableText as="p" className="gx-quote-name" value={t.name ?? ""} placeholder="Name" onCommit={(next) => setItem("items", items, idx, { name: next })} /> : null}
                  {t.role || enabled ? <EditableText as="span" value={t.role ?? ""} placeholder="City" onCommit={(next) => setItem("items", items, idx, { role: next })} /> : null}
                  {t.company ? <span>{t.company}</span> : null}
                </figcaption>
              </figure>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
