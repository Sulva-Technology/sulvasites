"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";

import { useInlineEditor } from "@/components/inline-editor/InlineEditorContext";
import { isVideoUrl, videoPoster, videoSrc } from "@/lib/media";
import type { GallerySection } from "@/lib/pageSchema";

import PhotoViewer from "./PhotoViewer";
import "./gallery.css";

type Item = GallerySection["images"][number];

/** `busy` while a photo is open, when nothing behind it should keep playing. */
const Opener = createContext<{ open: ((img: Item) => void) | null; busy: boolean } | null>(null);

/** Lets a tap on any picture inside open the gallery full screen. In the editor a tap changes the picture instead. */
export function GalleryViewer({ images, children }: { images: Item[] | undefined; children: ReactNode }) {
  const outer = useContext(Opener);
  const editing = !!useInlineEditor()?.enabled;
  const [at, setAt] = useState<number | null>(null);
  const list = useMemo(() => (images ?? []).filter((i) => i.url?.trim()), [images]);
  const busy = at !== null;
  const opener = useMemo(() => ({ open: editing ? null : (img: Item) => setAt(Math.max(0, list.findIndex((i) => i.url === img.url))), busy }), [editing, list, busy]);
  if (outer) return children;
  return (
    <Opener.Provider value={opener}>
      {children}
      {at !== null ? <Opener.Provider value={null}><PhotoViewer images={list} startAt={at} onClose={() => setAt(null)} /></Opener.Provider> : null}
    </Opener.Provider>
  );
}

/** What makes a picture in a gallery open full screen; nothing outside one. */
export function useOpenPhoto(img: Item) {
  const open = useContext(Opener)?.open;
  if (!open) return {};
  const show = (e: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) => {
    // Focus comes back here when the viewer closes.
    e.currentTarget.focus({ preventScroll: true });
    open(img);
  };
  return {
    role: "button",
    tabIndex: 0,
    "data-opens": true,
    "aria-label": `Open ${img.alt?.trim() || (isVideoUrl(img.url) ? "video" : "photo")}`,
    onClick: show,
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      show(e);
    },
  };
}

/** One gallery entry. `still` shows a video as a silent first frame, for designs that open it on tap; `soon` loads a picture before it is in view; `autoPlay` starts a video, silently as phones require; `loop` repeats it. */
export function GalleryMedia({ img, alt = img.alt || "", className, still, soon, autoPlay, loop }: { img: Item; alt?: string; className?: string; still?: boolean; soon?: boolean; autoPlay?: boolean; loop?: boolean }) {
  const opens = useOpenPhoto(img);
  if (isVideoUrl(img.url)) return <GalleryVideo img={img} className={className} still={still} autoPlay={autoPlay} loop={loop} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img className={className} src={img.url} alt={alt} loading={soon ? "eager" : "lazy"} {...(still ? {} : opens)} />;
}

/** Visitors who asked for less motion or less data start videos themselves. */
function startsAlone(): boolean {
  const net = (navigator as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return !net?.saveData && !/2g/.test(net?.effectiveType ?? "") && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * A video loads only once it is near the screen. In a gallery that opens full screen it plays silently, over and over,
 * while it is in view, and a tap opens it with sound. Everywhere else, and wherever that is not wanted or not allowed,
 * it has play controls.
 */
function GalleryVideo({ img, className, still, autoPlay, loop }: { img: Item; className?: string; still?: boolean; autoPlay?: boolean; loop?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const opens = useOpenPhoto(img);
  const busy = !!useContext(Opener)?.busy;
  const [near, setNear] = useState(false);
  const [alone, setAlone] = useState(false);
  const silent = alone && !still && "onClick" in opens;
  const poster = videoPoster(img.url);

  useEffect(() => {
    const io = new IntersectionObserver((seen) => {
      if (!seen.some((e) => e.isIntersecting)) return;
      setNear(true);
      setAlone(startsAlone());
      io.disconnect();
    }, { rootMargin: "400px 0px" });
    io.observe(ref.current!);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const video = ref.current;
    if (!video || !silent || busy) return;
    video.muted = true;
    const io = new IntersectionObserver((seen) => {
      if (!seen.at(-1)!.isIntersecting) return video.pause();
      // An iPhone saving power refuses; the play controls come back.
      video.play().catch((e: unknown) => { if ((e as Error)?.name === "NotAllowedError") setAlone(false); });
    }, { threshold: 0.35 });
    io.observe(video);
    return () => {
      io.disconnect();
      video.pause();
    };
  }, [silent, busy]);

  return (
    <video
      ref={ref}
      className={className ? `ss-video ${className}` : "ss-video"}
      src={videoSrc(img.url)}
      poster={poster}
      controls={!still && !silent}
      muted={still || autoPlay || silent}
      autoPlay={autoPlay}
      loop={loop || silent}
      playsInline
      // With a cover to show there is no need to fetch anything early: it would slow down the one being watched.
      preload={near && !poster ? "metadata" : "none"}
      aria-label={img.alt || "Video"}
      {...(silent ? opens : {})}
    />
  );
}

/** The design's own arrangement (children), or one row to swipe when the owner chose the slideshow. A tap opens the photo full screen. */
export function GalleryLayout({ section, children }: { section: GallerySection; children: ReactNode }) {
  return <GalleryViewer images={section.images}><Arrangement section={section}>{children}</Arrangement></GalleryViewer>;
}

function Arrangement({ section, children }: { section: GallerySection; children: ReactNode }) {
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
