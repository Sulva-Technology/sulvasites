"use client";

import { useMemo } from "react";

import { useGlass } from "../ctx";
import { personalLine, type Personal } from "../lib";
import { cartSubtotal, resolveCart, type ResolvedLine } from "./helpers";

/** The words saved for one cart line. */
export function wordsFor(list: Personal[], line: { productId: string; variantId: string | null }): Personal[] {
  return list.filter((n) => n.productId === line.productId && n.variantId === line.variantId);
}

/** The cart priced against the loaded catalogue (display only; the server re-prices at checkout). */
export function useBag() {
  const { cart, shop, personal } = useGlass();
  const rows: ResolvedLine[] = useMemo(() => (shop ? resolveCart(cart.lines, shop) : []), [cart.lines, shop]);
  const subtotal = useMemo(() => cartSubtotal(rows), [rows]);
  const blocked = rows.some((r) => r.problem !== null);
  /** One line per engraving or gift card, for items still in the cart. */
  const words = useMemo(
    () => rows.flatMap((r) => (r.product && !r.problem ? wordsFor(personal.list, r.line).map((n) => personalLine(r.product!.name, n)) : [])),
    [rows, personal.list],
  );
  return { cart, shop, rows, subtotal, blocked, words, ready: cart.ready, count: cart.count };
}
