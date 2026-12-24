"use client";

import { useEffect, useRef, useState } from "react";
import { useInlineEditor } from "./InlineEditorContext";

type EditableHtmlProps = {
  html: string;
  sectionIndex?: number;
  field?: string; // typically "body"
  onCommit?: (nextHtml: string) => void;
  className?: string;
};

export default function EditableHtml({
  html,
  sectionIndex,
  field,
  onCommit,
  className,
}: EditableHtmlProps) {
  const editor = useInlineEditor();
  const enabled = !!editor?.enabled;
  const ref = useRef<HTMLDivElement | null>(null);
  const [isFocused, setIsFocused] = useState(false);
  const atFocus = useRef("");

  // Keep DOM in sync when not focused.
  useEffect(() => {
    if (!ref.current) return;
    if (isFocused) return;
    if (ref.current.innerHTML !== (html || "")) {
      ref.current.innerHTML = html || "";
    }
  }, [html, isFocused]);

  if (!enabled) {
    return (
      <div
        className={className}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }

  return (
    <div
      ref={ref}
      className={className}
      contentEditable
      suppressContentEditableWarning
      spellCheck
      data-inline-edit="true"
      onFocus={(e) => {
        atFocus.current = e.currentTarget.innerHTML;
        setIsFocused(true);
      }}
      onBlur={(e) => {
        setIsFocused(false);
        const next = e.currentTarget.innerHTML;
        if (next === atFocus.current) return;
        if (onCommit) {
          onCommit(next);
          return;
        }
        if (sectionIndex == null || !field) return;
        editor?.updateSectionField(sectionIndex, field, next);
      }}
      style={{ cursor: "text" }}
      aria-label="Editable rich text"
    />
  );
}

