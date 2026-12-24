"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";

import { GalleryMedia } from "@/templates/shared/gallery";
import { isVideoUrl } from "@/lib/media";
import type { PanelEntry } from "@/templates/shared/workPanel";
import { initials, pad2 } from "../edit";

/** The home page's window: a tab per service and project, each with its own picture or video. */
export default function T3WorkPanel({ entries, fallback, line, businessName }: {
  entries: PanelEntry[];
  /** Shown for a name without a picture of its own. */
  fallback: { url: string; alt: string } | undefined;
  line: string;
  businessName: string;
}) {
  const id = useId();
  const [picked, setPicked] = useState(0);
  /** A video only starts by itself once someone has asked for it. */
  const [tapped, setTapped] = useState(false);
  const tabs = useRef<HTMLDivElement>(null);
  const active = Math.min(picked, entries.length - 1);

  const panes = useRef<HTMLDivElement>(null);

  function pick(i: number) {
    if (i === active) {
      // Its video is already on show: start it, silently like the others, unless it is playing.
      const video = panes.current?.children[i]?.querySelector("video");
      if (!video?.paused) return;
      video.muted = true;
      return void video.play().catch(() => {});
    }
    setPicked(i);
    setTapped(true);
  }

  function onKeyDown(e: KeyboardEvent) {
    const to = { ArrowRight: active + 1, ArrowDown: active + 1, ArrowLeft: active - 1, ArrowUp: active - 1, Home: 0, End: entries.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = (to + entries.length) % entries.length;
    pick(next);
    (tabs.current?.children[next] as HTMLElement | undefined)?.focus();
  }

  return (
    <div className="t3-window-body">
      <div ref={tabs} className="t3-window-list" role="tablist" aria-label="Selected work" onKeyDown={onKeyDown}>
        {entries.map((entry, i) => (
          <button
            key={i}
            type="button"
            role="tab"
            id={`${id}-tab-${i}`}
            aria-controls={`${id}-pane-${i}`}
            aria-selected={i === active}
            tabIndex={i === active ? 0 : -1}
            onClick={() => pick(i)}
          >
            <span aria-hidden="true">#{pad2(i + 1)}</span>
            {entry.title}
          </button>
        ))}
      </div>
      <div ref={panes} className="t3-window-panes">
        {entries.map((entry, i) => {
          const own = entry.photoUrl ? { url: entry.photoUrl, alt: entry.title } : null;
          const media = own ?? fallback;
          const video = isVideoUrl(media?.url);
          return (
            <div
              key={i}
              className="t3-window-shot"
              role="tabpanel"
              id={`${id}-pane-${i}`}
              aria-labelledby={`${id}-tab-${i}`}
              hidden={i !== active}
              data-video={video}
              data-panel-photo={entry.title}
            >
              {/* A video that is not on show is not loaded, and stops when its tab is left. */}
              {media && (!video || i === active) ? <GalleryMedia img={media} autoPlay={tapped} /> : media ? null : <span>{initials(businessName)}</span>}
              <div className="t3-window-card">
                <b>{entry.title}</b>
                <span>{entry.desc || line}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
