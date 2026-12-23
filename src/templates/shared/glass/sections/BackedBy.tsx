"use client";

import EditableText from "@/components/inline-editor/EditableText";
import type { BackedBySection } from "@/lib/pageSchema";
import { useSectionEditor } from "@/templates/shared/edit";
import Img from "../parts/Img";

function isImageUrl(url: string | null | undefined): url is string {
  return !!url && /\.(png|jpe?g|webp|gif|svg|avif)(\?.*)?(#.*)?$/i.test(url);
}

/** Brands stocked, press or partners: a single strip of glass. */
export default function BackedBy({ section, sectionIndex }: { section: BackedBySection; sectionIndex?: number }) {
  const { enabled, set, setItem } = useSectionEditor(section, sectionIndex);
  const real = (section.logos ?? []).filter((l) => l.name?.trim() || isImageUrl(l.url));
  if (!enabled && real.length === 0) return null;
  const logos = enabled ? (section.logos?.length ? section.logos : [{ name: "", url: null }]) : real;

  return (
    <section className="gx-section gx-section-tight">
      <div className="gx-container">
        <div className="gx-names gx-glass gx-reveal">
          <EditableText as="h2" value={section.title || (enabled ? "" : "You may know us from")} placeholder="You may know us from" onCommit={(next) => set({ title: next })} />
          <ul>
            {logos.map((l, idx) => (
              <li key={idx}>
                {isImageUrl(l.url) ? (
                  <Img src={l.url} alt={l.name || "Logo"} />
                ) : (
                  <EditableText as="span" value={l.name ?? ""} placeholder="Name" onCommit={(next) => setItem("logos", logos, idx, { name: next })} />
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
