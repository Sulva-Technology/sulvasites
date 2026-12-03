"use client";

import { useState } from "react";

type CheckoutDraft = {
  name: string; email: string; phone: string; address: string; notes: string;
  method: "delivery" | "pickup";
  area: string;
};
const EMPTY: CheckoutDraft = { name: "", email: "", phone: "", address: "", notes: "", method: "delivery", area: "" };
let saved: { siteId: string; draft: CheckoutDraft; expiresAt: number } | null = null;

export function useCheckoutDraft(siteId: string | undefined) {
  const [draft, setDraft] = useState(() => saved && siteId === saved.siteId && saved.expiresAt > Date.now() ? saved.draft : EMPTY);

  function update(changes: Partial<CheckoutDraft>) {
    const next = { ...draft, ...changes };
    if (siteId) saved = { siteId, draft: next, expiresAt: Date.now() + 15 * 60_000 };
    setDraft(next);
  }

  function clear() {
    if (saved?.siteId === siteId) saved = null;
  }

  return { draft, update, clear };
}
