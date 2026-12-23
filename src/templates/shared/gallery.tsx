"use client";

import { useRef, useState, type ReactNode } from "react";

import { isVideoUrl, videoSrc } from "@/lib/media";
import type { GallerySection } from "@/lib/pageSchema";

import "./gallery.css";

type Item = GallerySection["images"][number];

/** One gallery entry. `still` shows a video as a silent first frame, for designs that open it on tap; `soon` loads a picture before it is in view; `autoPlay` starts a video, silently as phones require. */
export function GalleryMedia({ img, alt = img.alt || "", className, still, soon, autoPlay }: { img: Item; alt?: string; className?: string; still?: boolean; soon?: boolean; autoPlay?: boolean }) {
  if (isVideoUrl(img.url)) {
    return (
      <video
        className={className ? `ss-video ${className}` : "ss-video"}
        src={videoSrc(img.url)}
        controls={!still}
        muted={still || autoPlay}
        autoPlay={autoPlay}
        playsInline
        preload="metadata"
        aria-label={img.alt || "Video"}
      />
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img className={className} src={img.url} alt={alt} loading={soon ? "eager" : "lazy"} />;
}

/** The design's own arrangement (children), or one row to swipe when the owner chose the slideshow. */
export function GalleryLayout({ section, children }: { section: GallerySection; children: ReactNode }) {
  const row = useRef<HTMLUListElement>(null);
  /** The furthest slide reached. The two after it load early, the rest only when someone swipes that far. */
  const [reached, setReached] = useState(0);
  const images = (section.images ?? []).filter((i) => i.url?.trim());
  if (section.layout !== "carousel" || images.length === 0) return children;

  const move = (dir: 1 | -1) => {
    const el = row.current;
    if (!el) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: calm ? "auto" : "smooth" });
  };

  const onScroll = () => {
    const el = row.current;
    if (!el) return;
    const edge = el.getBoundingClientRect().right;
    const last = [...el.children].findLastIndex((c) => c.getBoundingClientRect().left < edge);
    setReached((was) => Math.max(was, last));
  };

  return (
    <div className="ss-carousel">
      <ul ref={row} onScroll={onScroll} className="ss-slides" tabIndex={0} aria-label={`${section.title || "Gallery"}, swipe sideways to see more`}>
        {images.map((img, i) => (
          <li key={i} className="ss-slide">
            <GalleryMedia img={img} alt={img.alt ? "" : `Photo ${i + 1}`} soon={i <= reached + 2} />
            {img.alt ? <p>{img.alt}</p> : null}
          </li>
        ))}
      </ul>
      {images.length > 1 ? (
        <div className="ss-slide-nav">
          <button type="button" aria-label="Previous" onClick={() => move(-1)}>←</button>
          <button type="button" aria-label="Next" onClick={() => move(1)}>→</button>
        </div>
      ) : null}
    </div>
  );
}
