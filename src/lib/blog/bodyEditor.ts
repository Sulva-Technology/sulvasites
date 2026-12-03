import { Node, type JSONContent } from "@tiptap/core";
import Image from "@tiptap/extension-image";
import StarterKit from "@tiptap/starter-kit";
import { safeUrl } from "./sanitize.ts";

const Figure = Node.create({
  name: "figure",
  group: "block",
  content: "image figureCaption?",
  defining: true,
  parseHTML: () => [{ tag: "figure" }],
  renderHTML: () => ["figure", 0],
});

const Caption = Node.create({
  name: "figureCaption",
  content: "inline*",
  parseHTML: () => [{ tag: "figcaption" }],
  renderHTML: () => ["figcaption", 0],
});

export const bodyEditorExtensions = [
  StarterKit.configure({
    heading: { levels: [2, 3, 4] },
    link: {
      openOnClick: false,
      autolink: false,
      linkOnPaste: false,
      isAllowedUri: (url) => safeUrl(url, "href") !== null,
    },
  }),
  Image,
  Figure,
  Caption,
];

/** Keep paragraphs and manual line breaks when pasting from office apps or a browser. */
export function plainTextBlocks(text: string): JSONContent[] {
  return text.replace(/\r\n?/g, "\n").split(/\n{2,}/).map((part) => part.trim()).filter(Boolean).map((part) => {
    const content: JSONContent[] = [];
    for (const [index, line] of part.split("\n").entries()) {
      if (index > 0) content.push({ type: "hardBreak" });
      if (line) content.push({ type: "text", text: line });
    }
    return { type: "paragraph", content };
  });
}

export function postImage(src: string, alt: string): JSONContent {
  return { type: "figure", content: [{ type: "image", attrs: { src, alt } }] };
}
