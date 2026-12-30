"use client";

import { useLayoutEffect, useRef, useState } from "react";
import type React from "react";
import { useInlineEditor } from "./InlineEditorContext";

type EditableTag =
  | "span"
  | "p"
  | "div"
  | "h1"
  | "h2"
  | "h3"
  | "h4"
  | "h5"
  | "h6"
  | "blockquote";

type EditableTextProps = {
  as?: EditableTag;
  value: string;
  placeholder?: string;
  sectionIndex?: number;
  field?: string;
  onCommit?: (next: string) => void;
  className?: string;
  style?: React.CSSProperties;
  multiline?: boolean;
  /** Button text: keeps it out of the description Google writes from the page. */
  noSnippet?: boolean;
};

/** The typed text. Not innerText: that returns "ABOUT US" for a heading the design shows in capitals. */
function readText(node: Node): string {
  let out = "";
  node.childNodes.forEach((n) => {
    if (n.nodeType === Node.TEXT_NODE) out += n.nodeValue ?? "";
    else if (n.nodeName === "BR") out += "\n";
    else out += (/^(DIV|P)$/.test(n.nodeName) && out && !out.endsWith("\n") ? "\n" : "") + readText(n);
  });
  return out;
}

function cleanText(input: string, multiline: boolean) {
  // contentEditable produces weird whitespace/newlines. Keep it predictable.
  let t = input.replace(/\u00A0/g, " "); // nbsp
  if (!multiline) t = t.replace(/\r?\n/g, " ");
  return t.trim();
}

export default function EditableText(props: EditableTextProps) {
  const editor = useInlineEditor();
  const Tag: EditableTag = props.as ?? "span";
  if (!editor?.enabled) return <Tag className={props.className} style={props.style} data-nosnippet={props.noSnippet || undefined}>{props.value || ""}</Tag>;
  return <Editing {...props} />;
}

/** While it has the cursor the element is left alone: re-rendering its text would move the cursor. */
function Editing({ as, value, placeholder, sectionIndex, field, onCommit, className, style, multiline = false }: EditableTextProps) {
  const editor = useInlineEditor();
  const ref = useRef<HTMLElement | null>(null);
  const [focused, setFocused] = useState(false);
  const display = value || "";
  const Tag = (as ?? "span") as "span";

  useLayoutEffect(() => {
    if (ref.current && !focused && ref.current.textContent !== display) ref.current.textContent = display;
  }, [display, focused]);

  function commit(el: HTMLElement) {
    setFocused(false);
    const next = cleanText(readText(el), multiline);
    // Back to the stored text; a saved change arrives as the new value.
    el.textContent = display;
    // Only looking must not turn the design's sample wording into the owner's content.
    if (next === cleanText(display, multiline)) return;
    if (onCommit) onCommit(next);
    else if (sectionIndex != null && field) editor?.updateSectionField(sectionIndex, field, next);
  }

  return (
    <Tag
      ref={ref}
      className={className}
      contentEditable
      suppressContentEditableWarning
      spellCheck
      data-inline-edit="true"
      onFocus={() => setFocused(true)}
      onBlur={(e) => commit(e.currentTarget)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !multiline) {
          e.preventDefault();
          e.currentTarget.blur();
        } else if (e.key === "Escape") {
          e.currentTarget.textContent = display;
          e.currentTarget.blur();
        }
      }}
      onPaste={(e) => {
        e.preventDefault();
        document.execCommand("insertText", false, cleanText(e.clipboardData.getData("text/plain"), multiline));
      }}
      onInput={(e) => {
        // An emptied element keeps a stray line break, which would hide the hint.
        if (!readText(e.currentTarget).trim()) e.currentTarget.textContent = "";
      }}
      style={{ ...(style ?? {}), cursor: "text" }}
      aria-label={placeholder ? `Edit: ${placeholder}` : "Editable text"}
      // The hint is shown via CSS (globals.css), never as text content, so it can't be saved.
      data-placeholder={placeholder || undefined}
    />
  );
}
