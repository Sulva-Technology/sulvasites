// Marks a visit that came from the marketplace, so its orders can be counted. Pure: no imports.
// Marketplace links carry ?via=marketplace. The visitor's tab remembers it for that site only and
// forgets it when the tab closes. It says nothing about who the visitor is.

export const VIA = "marketplace";
type Store = Pick<Storage, "getItem" | "setItem">;

const key = (siteId: string) => `sulva-via-${siteId}`;

function tabStorage(): Store | null {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null; // blocked by the browser
  }
}

export function withVia(url: string): string {
  const u = new URL(url);
  u.searchParams.set("via", VIA);
  return u.toString();
}

/** True when this page was opened from a marketplace link; the tab then remembers it. */
export function noteVia(siteId: string, search: string, store: Store | null = tabStorage()): boolean {
  if (new URLSearchParams(search).get("via") !== VIA) return false;
  try {
    store?.setItem(key(siteId), VIA);
  } catch {
    // Full or blocked storage: the visit still counts, its order does not.
  }
  return true;
}

/** Adds `via` to an order request when the visitor came from the marketplace. */
export function viaField(siteId: string, store: Store | null = tabStorage()): { via?: typeof VIA } {
  try {
    return store?.getItem(key(siteId)) === VIA ? { via: VIA } : {};
  } catch {
    return {};
  }
}
