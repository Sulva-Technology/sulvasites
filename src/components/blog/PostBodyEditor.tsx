"use client";

import { useEffect, useRef, useState } from "react";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";

import { SITE_IMAGE_TYPES, uploadSiteImage } from "@/lib/assets";
import { bodyEditorExtensions, plainTextBlocks, postImage } from "@/lib/blog/bodyEditor";
import { safeUrl, sanitizePostHtml } from "@/lib/blog/sanitize";

/**
 * A small word-processor for post bodies: headings, bold/italic, lists, quotes, links and images.
 * Emits HTML; the public site sanitises it again before showing it.
 */

type Cmd = { label: string; title: string; run: () => void; active?: boolean };

const EDITOR_ATTRIBUTES = {
  class: "post-body-editor min-h-[320px] px-5 py-4 text-[15px] leading-7 text-koi-ink outline-none",
  role: "textbox",
  "aria-multiline": "true",
  "aria-label": "Post text",
  spellcheck: "true",
};

export default function PostBodyEditor({
  siteId,
  value,
  onChange,
}: {
  siteId: string;
  value: string;
  onChange: (html: string) => void;
}) {
  const [initialContent] = useState(() => sanitizePostHtml(value));
  const editor = useEditor({
    extensions: bodyEditorExtensions,
    immediatelyRender: false,
    content: initialContent,
    onUpdate: ({ editor }) => onChange(editor.isEmpty ? "" : editor.getHTML()),
    editorProps: {
      attributes: EDITOR_ATTRIBUTES,
      handlePaste: (_view, event) => {
        // Insert text nodes only, including when the clipboard also offers formatted HTML.
        const blocks = plainTextBlocks(event.clipboardData?.getData("text/plain") ?? "");
        if (blocks.length) editor?.commands.insertContent(blocks, { applyInputRules: false, applyPasteRules: false });
        return true;
      },
    },
  });
  const active = useEditorState({
    editor,
    selector: ({ editor: body }) => body && ({
      heading: body.getAttributes("heading").level,
      bold: body.isActive("bold"),
      italic: body.isActive("italic"),
      bulletList: body.isActive("bulletList"),
      orderedList: body.isActive("orderedList"),
      blockquote: body.isActive("blockquote"),
    }),
  });
  const fileRef = useRef<HTMLInputElement>(null);
  const altRef = useRef<HTMLInputElement>(null);
  const linkInput = useRef<HTMLInputElement>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);
  const [image, setImage] = useState<{ file: File; alt: string; decorative: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (image?.file) altRef.current?.focus();
  }, [image?.file]);

  useEffect(() => {
    if (linkOpen) linkInput.current?.focus();
  }, [linkOpen]);

  function startLink() {
    setLinkUrl(editor?.getAttributes("link").href ?? "");
    setLinkError(null);
    setLinkOpen(true);
  }

  function insertLink() {
    const url = safeUrl(linkUrl.trim(), "href");
    if (!url) return setLinkError("Enter a valid link, such as https://example.com or /contact.");
    if (!editor) return;
    const command = editor.chain().focus();
    const updating = editor.isActive("link");
    if (editor.state.selection.empty && !updating) {
      command.insertContent({ type: "text", text: url, marks: [{ type: "link", attrs: { href: url } }] }).run();
    } else {
      if (updating && editor.state.selection.empty) command.extendMarkRange("link");
      command.setLink({ href: url }).run();
    }
    setLinkOpen(false);
  }

  const cmds: Cmd[] = [
    { label: "H2", title: "Heading", run: () => editor?.chain().focus().toggleHeading({ level: 2 }).run(), active: active?.heading === 2 },
    { label: "H3", title: "Subheading", run: () => editor?.chain().focus().toggleHeading({ level: 3 }).run(), active: active?.heading === 3 },
    { label: "B", title: "Bold", run: () => editor?.chain().focus().toggleBold().run(), active: active?.bold },
    { label: "I", title: "Italic", run: () => editor?.chain().focus().toggleItalic().run(), active: active?.italic },
    { label: "• List", title: "Bulleted list", run: () => editor?.chain().focus().toggleBulletList().run(), active: active?.bulletList },
    { label: "1. List", title: "Numbered list", run: () => editor?.chain().focus().toggleOrderedList().run(), active: active?.orderedList },
    { label: "“ Quote", title: "Quote", run: () => editor?.chain().focus().toggleBlockquote().run(), active: active?.blockquote },
    {
      label: "Link",
      title: "Add a link to the selected text",
      run: startLink,
    },
    { label: "Unlink", title: "Remove link", run: () => editor?.chain().focus().extendMarkRange("link").unsetLink().run() },
    { label: "— Line", title: "Divider", run: () => editor?.chain().focus().setHorizontalRule().run() },
    { label: "Clear", title: "Clear formatting", run: () => editor?.chain().focus().unsetAllMarks().clearNodes().run() },
  ];

  async function insertImage() {
    if (!editor || !image || (!image.decorative && !image.alt.trim())) return;
    const position = editor.state.selection.to;
    setBusy(true);
    setError(null);
    editor.setEditable(false, false);
    try {
      const url = await uploadSiteImage(siteId, image.file);
      if (editor.isDestroyed) return;
      editor.setEditable(true, false);
      const alt = image.decorative ? "" : image.alt.trim();
      editor.chain().focus().insertContentAt(Math.min(position, editor.state.doc.content.size), [postImage(url, alt), { type: "paragraph" }]).run();
      setImage(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      if (!editor.isDestroyed && !editor.isEditable) editor.setEditable(true, false);
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  const btn = "rounded-lg px-2.5 py-1.5 text-xs font-semibold text-koi-ink/75 hover:bg-koi-ink/5 aria-pressed:bg-koi-ink aria-pressed:text-white";

  return (
    <div className="overflow-hidden rounded-2xl border border-koi-ink/10 bg-white focus-within:border-koi-sea focus-within:ring-4 focus-within:ring-koi-sea/15">
      <div role="toolbar" aria-label="Formatting" className="sticky top-0 z-10 flex flex-wrap gap-1 border-b border-koi-ink/10 bg-koi-paper/80 p-1.5 backdrop-blur">
        {cmds.map((c) => (
          <button
            key={c.label}
            type="button"
            title={c.title}
            aria-label={c.title}
            aria-pressed={c.active}
            disabled={!editor || busy}
            className={btn}
            onMouseDown={(e) => e.preventDefault()}
            onClick={c.run}
          >
            {c.label}
          </button>
        ))}
        <button type="button" className={btn} title="Insert a photo" disabled={!editor || busy} onMouseDown={(e) => e.preventDefault()} onClick={() => fileRef.current?.click()}>
          {busy ? "Uploading…" : "Photo"}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept={SITE_IMAGE_TYPES.join(",")}
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) setImage({ file, alt: "", decorative: false });
            e.target.value = "";
          }}
        />
      </div>
      {linkOpen ? (
        <fieldset className="space-y-2 border-b border-koi-ink/10 p-3 text-sm">
          <legend className="sr-only">Insert link</legend>
          <label className="block">Link address
            <input ref={linkInput} value={linkUrl} onChange={(event) => setLinkUrl(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); insertLink(); } }}
              className="mt-1 block w-full rounded-md border border-koi-ink/20 px-2 py-1" />
          </label>
          {linkError ? <p role="alert" className="text-red-700">{linkError}</p> : null}
          <div className="flex gap-2">
            <button type="button" className={btn} onClick={insertLink}>Insert link</button>
            <button type="button" className={btn} onClick={() => { setLinkOpen(false); editor?.commands.focus(); }}>Cancel</button>
          </div>
        </fieldset>
      ) : null}
      {image ? (
        <fieldset className="space-y-2 border-b border-koi-ink/10 p-3 text-sm" disabled={busy}>
          <legend className="sr-only">Insert photo</legend>
          <label className="block">Describe the photo for someone who can’t see it.
            <input ref={altRef} value={image.alt} maxLength={240} disabled={image.decorative}
              onChange={(event) => setImage({ ...image, alt: event.target.value })}
              className="mt-1 block w-full rounded-md border border-koi-ink/20 px-2 py-1" />
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={image.decorative} onChange={(event) => setImage({ ...image, decorative: event.target.checked })} />
            This photo is decorative.
          </label>
          <div className="flex gap-2">
            <button type="button" className={btn} onClick={() => void insertImage()} disabled={!image.decorative && !image.alt.trim()}>Insert photo</button>
            <button type="button" className={btn} onClick={() => { setImage(null); editor?.commands.focus(); }}>Cancel</button>
          </div>
        </fieldset>
      ) : null}
      <EditorContent editor={editor} className="min-h-[320px]" />
      {error ? <p className="border-t border-red-100 bg-red-50 px-4 py-2 text-xs text-red-700">{error}</p> : null}
    </div>
  );
}
