"use client";

import { useMemo } from "react";

// Display-only cart maths shared with Tavola's ordering (pure functions, no template context).
import { cartSubtotal, resolveCart, type ResolvedLine } from "@/templates/template7/shop/helpers";
import { useT11 } from "../ctx";

/** The ticket bag priced against the loaded events (display only; the server re-prices at checkout). */
export function useBag() {
  const { cart, shop } = useT11();
  const rows: ResolvedLine[] = useMemo(() => (shop ? resolveCart(cart.lines, shop) : []), [cart.lines, shop]);
  const subtotal = useMemo(() => cartSubtotal(rows), [rows]);
  const blocked = rows.some((r) => r.problem !== null);
  return { cart, shop, rows, subtotal, blocked, ready: cart.ready, count: cart.count };
}
