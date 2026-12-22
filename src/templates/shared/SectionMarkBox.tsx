"use client";

import type { ReactNode } from "react";

import { useInlineEditor } from "@/components/inline-editor/InlineEditorContext";

/** No box of its own (display: contents), so the design's layout is the same as on the live site. */
export default function SectionMark({ index, children }: { index: number; children: ReactNode }) {
  const editor = useInlineEditor();
  if (!editor?.enabled) return children;
  return (
    <div data-section-index={index} data-selected={editor.selected === index || undefined} style={{ display: "contents" }}>
      {children}
    </div>
  );
}
