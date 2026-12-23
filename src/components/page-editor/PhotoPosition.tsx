"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import { DEFAULT_FOCUS, photoFocus, photoKey, withFocus, type Focus } from "@/lib/photoFocus";

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] };
const keep = (n: number) => Math.min(100, Math.max(0, n));

/** The whole photo, uncropped. Tapping it chooses the part that stays in view wherever the design crops it. */
export default function PhotoPosition({ value, onChange }: { value: string; onChange: (url: string) => void }) {
  const box = useRef<HTMLButtonElement>(null);
  /** Where the finger is now. Stored only when it lets go: some photos go live as soon as they are saved. */
  const [moving, setMoving] = useState<Focus | null>(null);
  const at = moving ?? photoFocus(value) ?? DEFAULT_FOCUS;

  function point(e: PointerEvent): Focus {
    const r = box.current!.getBoundingClientRect();
    return { x: keep(((e.clientX - r.left) / r.width) * 100), y: keep(((e.clientY - r.top) / r.height) * 100) };
  }
  function save(to: Focus) {
    setMoving(null);
    const next = withFocus(value, to);
    if (next !== value) onChange(next);
  }
  function onKeyDown(e: KeyboardEvent) {
    const by = ARROWS[e.key];
    if (!by) return;
    e.preventDefault();
    setMoving({ x: keep(at.x + by[0]), y: keep(at.y + by[1]) });
  }

  return (
    <div className="mt-3 rounded border border-gray-200 bg-white p-3">
      <p className="text-sm text-gray-700">Tap the part that must stay in view, such as a face.</p>
      <button
        ref={box}
        type="button"
        aria-label={`Position of the photo: ${Math.round(at.x)}% across, ${Math.round(at.y)}% down. Tap a point or use the arrow keys.`}
        className="relative mt-2 inline-block cursor-crosshair touch-none select-none overflow-hidden rounded align-top focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setMoving(point(e)); }}
        onPointerMove={(e) => { if (moving && e.buttons) setMoving(point(e)); }}
        onPointerUp={(e) => { if (moving) save(point(e)); }}
        onPointerCancel={() => setMoving(null)}
        onKeyDown={onKeyDown}
        onKeyUp={(e) => { if (ARROWS[e.key] && moving) save(moving); }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={photoKey(value)} alt="" draggable={false} className="pointer-events-none block max-h-72 w-auto max-w-full" />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute h-8 w-8 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_2px_rgba(0,0,0,.65)]"
          style={{ left: `${at.x}%`, top: `${at.y}%` }}
        />
      </button>
      {photoFocus(value) ? (
        <button type="button" className="mt-2 block text-xs text-gray-700 underline" onClick={() => onChange(photoKey(value))}>Back to automatic</button>
      ) : null}
    </div>
  );
}
