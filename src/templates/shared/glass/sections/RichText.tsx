"use client";

import EditableHtml from "@/components/inline-editor/EditableHtml";
import EditableText from "@/components/inline-editor/EditableText";
import type { RichTextSection } from "@/lib/pageSchema";
import { useSectionEditor } from "@/templates/shared/edit";

/** Long reading: the title beside the text on one sheet of glass. */
export default function RichText({ section, sectionIndex }: { section: RichTextSection; sectionIndex?: number }) {
  const { enabled, set } = useSectionEditor(section, sectionIndex);
  const title = section.title || "";
  const body = section.body || "";
  if (!enabled && !title.trim() && !body.replace(/<[^>]+>/g, "").trim()) return null;

  return (
    <section className="gx-section">
      <div className="gx-container">
        <article className="gx-prose gx-glass gx-reveal" data-titled={!!title || enabled}>
          {title || enabled ? <EditableText as="h2" className="gx-h2" value={title} placeholder="Section title" onCommit={(next) => set({ title: next })} /> : null}
          {/* The empty-body hint is CSS only (data-hint), so it is never saved as content. */}
          <div className="gx-prose-body" data-hint={enabled ? "Share your story, delivery details or returns information." : undefined}>
            <EditableHtml html={body} onCommit={(nextHtml) => set({ body: nextHtml })} />
          </div>
        </article>
      </div>
    </section>
  );
}
