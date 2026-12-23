"use client";

import EditableText from "@/components/inline-editor/EditableText";
import type { UseCasesSection } from "@/lib/pageSchema";
import { useSectionEditor } from "@/templates/shared/edit";
import { itemPhoto } from "@/templates/shared/photos";
import { shopHref, useGlass } from "../ctx";
import { IconArrow } from "../icons";
import Img from "../parts/Img";

/** Collections, occasions or ways to shop: wide glass rows, the photo changing sides as you go down. */
export default function UseCases({ section, sectionIndex }: { section: UseCasesSection; sectionIndex?: number }) {
  const { photos, shop, baseUrl } = useGlass();
  const { enabled, set, setItem } = useSectionEditor(section, sectionIndex);
  if (!enabled && !section.items?.some((it) => it.title?.trim())) return null;
  const items = enabled ? (section.items?.length ? section.items : [{ title: "", description: "" }]) : section.items.filter((it) => it.title?.trim());

  return (
    <section className="gx-section">
      <div className="gx-container">
        <header className="gx-head gx-reveal">
          <EditableText as="h2" className="gx-h2" value={section.title || (enabled ? "" : "Ways to shop")} placeholder="Ways to shop" onCommit={(next) => set({ title: next })} />
          {section.description || enabled ? (
            <EditableText as="p" className="gx-note" value={section.description || ""} placeholder="Short intro (optional)" multiline onCommit={(next) => set({ description: next })} />
          ) : null}
        </header>
        <ul className="gx-rows">
          {items.map((it, idx) => {
            const cover = itemPhoto(it, photos.length ? photos[(idx + 2) % photos.length] : null);
            const href = it.linkHref || (shop ? shopHref(baseUrl) : "");
            const text = it.linkText || (enabled ? "" : shop ? "Shop now" : "");
            return (
              <li key={idx} className="gx-row gx-glass gx-reveal">
                <span className="gx-row-photo" data-item-photo={idx} aria-hidden="true">
                  {cover ? <Img src={cover.url} /> : null}
                </span>
                <div className="gx-row-text">
                  <EditableText as="h3" className="gx-h3" value={it.title ?? ""} placeholder="Name" onCommit={(next) => setItem("items", items, idx, { title: next })} />
                  {it.description || enabled ? (
                    <EditableText as="p" value={it.description ?? ""} placeholder="What is in it, and who it is for" multiline onCommit={(next) => setItem("items", items, idx, { description: next })} />
                  ) : null}
                  {href && (text || enabled) ? (
                    <a className="gx-link" href={href}>
                      <EditableText as="span" value={text} placeholder="Shop now" onCommit={(next) => setItem("items", items, idx, { linkText: next })} />
                      <IconArrow size={16} />
                    </a>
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
