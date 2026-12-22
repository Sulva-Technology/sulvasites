"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** Side panel on a computer, bottom sheet on a phone. The page stays visible so changes show as they are made. */
export default function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={title}
      tabIndex={-1}
      className="koi-app fixed inset-x-0 bottom-0 z-[1000] flex max-h-[70dvh] flex-col rounded-t-3xl bg-white font-sans text-koi-ink shadow-[0_-12px_40px_-12px_rgba(10,15,31,.35)] outline-none sm:inset-x-auto sm:bottom-auto sm:right-4 sm:top-16 sm:max-h-[calc(100dvh-5rem)] sm:w-[420px] sm:rounded-3xl sm:ring-1 sm:ring-koi-ink/10"
    >
      <div className="flex items-center justify-between gap-3 border-b border-koi-ink/10 px-4 py-3">
        <h2 className="min-w-0 truncate text-base font-semibold">{title}</h2>
        <button type="button" onClick={onClose} className="shrink-0 rounded-full bg-koi-ink px-4 py-1.5 text-sm font-medium text-white hover:bg-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-koi-orange">
          Done
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">{children}</div>
    </div>
  );
}
