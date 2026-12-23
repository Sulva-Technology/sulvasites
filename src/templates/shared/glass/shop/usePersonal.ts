"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";

import { parsePersonal, type Personal } from "../lib";

const EVENT = "sulva-personal-change";
const keyOf = (siteId: string) => `sulva-personal-${siteId}`;
// Private windows may refuse storage; the words then last for this page view.
const memory = new Map<string, string | null>();

function read(key: string): string | null {
  if (memory.has(key)) return memory.get(key) ?? null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
    memory.delete(key);
  } catch {
    memory.set(key, value);
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener(EVENT, notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener(EVENT, notify);
  };
}

const sameItem = (a: Personal, b: Personal) => a.productId === b.productId && a.variantId === b.variantId && a.label === b.label;

/**
 * Engravings and gift card messages, kept beside the cart on this device. They reach the shop in the
 * order's notes, so nothing about the cart or the database changes.
 */
export function usePersonal(siteId: string) {
  const key = keyOf(siteId);
  const raw = useSyncExternalStore(subscribe, () => read(key), () => null);
  const list = useMemo(() => parsePersonal(raw), [raw]);
  /** Saves the words for an item; empty text takes them off. */
  const set = useCallback(
    (note: Personal) => {
      const next = parsePersonal(read(key)).filter((n) => !sameItem(n, note));
      if (note.text.trim()) next.push({ ...note, text: note.text.trim() });
      write(key, next.length ? JSON.stringify(next) : null);
    },
    [key],
  );
  const clear = useCallback(() => write(key, null), [key]);
  return useMemo(() => ({ list, set, clear }), [list, set, clear]);
}
