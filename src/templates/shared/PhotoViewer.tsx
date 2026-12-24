"use client";

import { useEffect, useRef, useState } from "react";

import { photoKey } from "@/lib/photoFocus";
import type { GallerySection } from "@/lib/pageSchema";
import { GalleryMedia } from "./gallery";

/**
 * A gallery full screen: one photo or video at a time, whole, with the next a swipe away. Mount it only while open.
 * The browser's own dialog keeps focus inside, closes on Escape or Android's Back and returns focus afterwards.
 */
export default function PhotoViewer({ images, startAt, onClose }: { images: GallerySection["images"]; startAt: number; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const row = useRef<HTMLUListElement>(null);
  const [at, setAt] = useState(startAt);
  const n = images.length;

  useEffect(() => {
    const el = dialog.current;
    const slides = row.current;
    if (!el || !slides) return;
    if (!el.open) el.showModal();
    slides.scrollLeft = startAt * slides.clientWidth;
  }, [startAt]);

  // The video on show plays, with sound: someone tapped to see it. One left behind stops talking.
  useEffect(() => {
    row.current?.querySelectorAll("li").forEach((li, i) => {
      const video = li.querySelector("video");
      if (i !== at) video?.pause();
      // Where the browser wants another tap first, the controls are there for it.
      else video?.play().catch(() => {});
    });
  }, [at]);

  // The browser reports the close a moment later; waiting for it would shut a photo opened in between.
  const close = () => {
    dialog.current?.close();
    onClose();
  };
  const go = (i: number) => {
    const slides = row.current;
    if (!slides || i < 0 || i >= n) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    slides.scrollTo({ left: i * slides.clientWidth, behavior: calm ? "auto" : "smooth" });
  };
  const onScroll = () => {
    const slides = row.current;
    if (slides?.clientWidth) setAt(Math.min(n - 1, Math.max(0, Math.round(slides.scrollLeft / slides.clientWidth))));
  };
  // On the document: a button that has just been disabled, or tapped in Safari, no longer holds focus.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      if (e.target instanceof Element && e.target.closest("video")) return;
      e.preventDefault();
      go(at + (e.key === "ArrowRight" ? 1 : -1));
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  });

  return (
    <dialog ref={dialog} className="ss-viewer" aria-label="Photo viewer" onCancel={(e) => { e.preventDefault(); close(); }} onClose={() => { if (!dialog.current?.open) onClose(); }}>
      <button type="button" className="ss-viewer-btn ss-viewer-close" aria-label="Close" onClick={close}>✕</button>
      <ul ref={row} className="ss-viewer-row" tabIndex={-1} onScroll={onScroll}>
        {images.map((img, i) => (
          // A tap beside the photo closes the viewer; the ✕ does the same for keyboards.
          <li key={i} inert={i !== at} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
            <GalleryMedia img={{ ...img, url: photoKey(img.url) }} alt={img.alt || `Photo ${i + 1}`} soon={Math.abs(i - at) <= 1} loop />
          </li>
        ))}
      </ul>
      <div className="ss-viewer-bar">
        {n > 1 ? <button type="button" className="ss-viewer-btn" aria-label="Previous" disabled={at === 0} onClick={() => go(at - 1)}>←</button> : null}
        <p aria-live="polite">
          {images[at]?.alt ? <span>{images[at].alt}</span> : null}
          {n > 1 ? <small>{at + 1} of {n}</small> : null}
        </p>
        {n > 1 ? <button type="button" className="ss-viewer-btn" aria-label="Next" disabled={at === n - 1} onClick={() => go(at + 1)}>→</button> : null}
      </div>
    </dialog>
  );
}
