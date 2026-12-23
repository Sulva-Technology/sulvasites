"use client";

import { useCallback } from "react";

import type { ShopProduct, ShopVariant } from "@/lib/shop/types";
import { useGlass } from "../ctx";
import { factOf, letterLimit, orderNotes, PERSONAL_MAX, PERSONAL_TOTAL, personalLine, type Fact } from "../lib";
import { useBag } from "./useBag";

export type WordField = { label: "engraving" | "card"; max: number };

const offered = (v: string) => !!v && !/^(no|none)\b/i.test(v);

/** What the shopper may write on a product: only what its description offers ("Engraving: up to 12 letters"). */
export function wordFields(facts: Fact[]): WordField[] {
  const engraving = factOf(facts, "Engraving");
  const card = factOf(facts, "Card message", "Gift card");
  return [
    ...(offered(engraving) ? [{ label: "engraving" as const, max: letterLimit(engraving, 20, 40) }] : []),
    ...(offered(card) ? [{ label: "card" as const, max: letterLimit(card, 120, PERSONAL_MAX) }] : []),
  ];
}

/** Words typed on the home page, waiting for the product page to open. */
const waiting: Partial<Record<WordField["label"], string>> = {};
export const keepWords = (label: WordField["label"], text: string) => void (waiting[label] = text);
export const keptWords = (label: WordField["label"], max: number) => (waiting[label] ?? "").slice(0, max);

let wrap = "";
/** The wrapping paper picked on the home page. */
export const keepWrap = (value: string) => void (wrap = value);
export const keptWrap = () => wrap;

/** Adds a product with the shopper's words. Returns what stopped it, or null once it is in the cart. */
export function useAddToCart() {
  const { cart, personal, announce, design } = useGlass();
  const { words: saved } = useBag();
  return useCallback(
    (product: ShopProduct, variant: ShopVariant | null, quantity: number, words: Partial<Record<WordField["label"], string>>): string | null => {
      const variantId = variant?.id ?? null;
      const inCart = cart.lines.filter((l) => l.productId === product.id && l.variantId === variantId).reduce((n, l) => n + l.quantity, 0);
      const left = variant && variant.stock !== null ? variant.stock - inCart : 99;
      if (left < 1) return `All the stock we have is already in your ${design.words.cart}.`;
      const list = Object.entries(words) as Array<[WordField["label"], string]>;
      const lines = list.filter(([, t]) => t.trim()).map(([label, text]) => personalLine(product.name, { label, text }));
      if (lines.length && orderNotes([...saved, ...lines], "").length > PERSONAL_TOTAL) {
        return "This order already carries as many words as we can take. Shorten one, or order this item separately.";
      }
      cart.add({ productId: product.id, variantId, quantity: Math.min(quantity, left) });
      for (const label of ["engraving", "card"] as const) personal.set({ productId: product.id, variantId, label, text: words[label] ?? "" });
      announce(`${product.name} added to your ${design.words.cart}`);
      return null;
    },
    [cart, personal, announce, design, saved],
  );
}
