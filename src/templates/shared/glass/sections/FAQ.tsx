"use client";

import { useState } from "react";

import EditableText from "@/components/inline-editor/EditableText";
import type { FAQSection } from "@/lib/pageSchema";
import { useSectionEditor } from "@/templates/shared/edit";
import { IconChevronDown } from "../icons";

/** Questions on one sheet of glass, opened one at a time. All answers stay open while editing. */
export default function FAQ({ section, sectionIndex }: { section: FAQSection; sectionIndex?: number }) {
  const { enabled, set, setItem } = useSectionEditor(section, sectionIndex);
  const [open, setOpen] = useState<number | null>(0);
  if (!enabled && !section.items?.some((it) => it.question?.trim())) return null;
  const items = enabled ? (section.items?.length ? section.items : [{ question: "", answer: "" }]) : section.items.filter((it) => it.question?.trim());

  return (
    <section className="gx-section">
      <div className="gx-container">
        <div className="gx-faq gx-glass gx-reveal">
          <EditableText as="h2" className="gx-h2" value={section.title || (enabled ? "" : "Before you order")} placeholder="Before you order" onCommit={(next) => set({ title: next })} />
          <div>
            {items.map((it, idx) => {
              const isOpen = enabled || open === idx;
              const id = `gx-faq-${sectionIndex ?? 0}-${idx}`;
              return (
                <div key={idx} className="gx-faq-item" data-open={isOpen}>
                  <h3>
                    <button type="button" aria-expanded={isOpen} aria-controls={id} onClick={() => !enabled && setOpen(isOpen ? null : idx)}>
                      <EditableText as="span" value={it.question ?? ""} placeholder="Question" onCommit={(next) => setItem("items", items, idx, { question: next })} />
                      <IconChevronDown size={20} />
                    </button>
                  </h3>
                  {/* Closed answers stay in the page for the height animation but leave the tab order. */}
                  <div className="gx-faq-a" id={id} inert={!isOpen}>
                    <div>
                      <EditableText as="p" value={it.answer ?? ""} placeholder="Answer" multiline onCommit={(next) => setItem("items", items, idx, { answer: next })} />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
