"use client";

import EditableText from "@/components/inline-editor/EditableText";
import type { ValuesSection } from "@/lib/pageSchema";
import { useSectionEditor } from "@/templates/shared/edit";
import { ownImage } from "@/templates/shared/photos";
import { useGlass } from "../ctx";
import Img from "../parts/Img";

/** Why shoppers choose the shop: a full photo with one ruled list of reasons on glass. */
export default function Values({ section, sectionIndex }: { section: ValuesSection; sectionIndex?: number }) {
  const { photos } = useGlass();
  const { enabled, setItem } = useSectionEditor(section, sectionIndex);
  if (!enabled && !section.items?.some((it) => it.title?.trim())) return null;
  const items = enabled ? (section.items?.length ? section.items : [{ title: "", desc: "" }]) : section.items.filter((it) => it.title?.trim());
  const photo = ownImage(section) ?? photos[1] ?? photos[0];

  return (
    <section className="gx-photoband gx-values" data-photo={!!photo}>
      {photo ? <Img className="gx-band-img" src={photo.url} /> : null}
      <div className="gx-container">
        <div className="gx-panel gx-panel-wide gx-glass gx-reveal">
          <h2 className="gx-h2">Why people shop with us</h2>
          <ul className="gx-ruled">
            {items.map((it, idx) => (
              <li key={idx}>
                <EditableText as="h3" className="gx-h3" value={it.title ?? ""} placeholder="A reason to buy here" onCommit={(next) => setItem("items", items, idx, { title: next })} />
                {it.desc || enabled ? (
                  <EditableText as="p" value={it.desc ?? ""} placeholder="One or two short sentences." multiline onCommit={(next) => setItem("items", items, idx, { desc: next })} />
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
