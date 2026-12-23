"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { shopHref, useGlass } from "../ctx";
import { describe, swatchOf } from "../lib";
import { optionGroups } from "../shop/helpers";
import { keepWords, keepWrap, wordFields, type WordField } from "../shop/useAddToCart";
import { useHomeShop } from "./home";

/** The products that take an engraving or a card message, and how long the words may be. */
export function useWordProducts(label: WordField["label"]) {
  const { products } = useHomeShop();
  return useMemo(() => {
    const hits = products.flatMap((p) => {
      const field = wordFields(describe(p.description).facts).find((f) => f.label === label);
      return field ? [{ product: p, max: field.max }] : [];
    });
    return { count: hits.length, max: hits.length ? Math.min(...hits.map((h) => h.max)) : 0, first: hits[0]?.product ?? null };
  }, [products, label]);
}

/** Write it here first: the words wait on the product page for whichever piece the shopper picks. */
export function WordsForm({ label, title, cta, max, wraps = [] }: { label: WordField["label"]; title: string; cta: string; max: number; wraps?: string[] }) {
  const { baseUrl } = useGlass();
  const router = useRouter();
  const id = "gx-words"; // shown once a page
  const [text, setText] = useState("");
  const [wrap, setWrap] = useState("");
  return (
    <form
      className="gx-words"
      onSubmit={(e) => {
        e.preventDefault();
        keepWords(label, text);
        keepWrap(wrap);
        router.push(`${shopHref(baseUrl)}?words=1`);
      }}
    >
      {wraps.length ? (
        <div className="gx-swatches" role="radiogroup" aria-label="Wrapping paper">
          {wraps.map((w) => (
            <button key={w} type="button" aria-checked={wrap === w} role="radio" onClick={() => setWrap(w)}>
              <i style={{ background: swatchOf(w) ?? "#ddd" }} aria-hidden="true" />
              {w}
            </button>
          ))}
        </div>
      ) : null}
      <div className="gx-field">
        <label htmlFor={id}>{title}</label>
        {label === "engraving" ? (
          <input id={id} className="gx-input gx-input-words" maxLength={max} value={text} onChange={(e) => setText(e.target.value)} />
        ) : (
          <textarea id={id} className="gx-input" rows={4} maxLength={max} value={text} onChange={(e) => setText(e.target.value)} />
        )}
      </div>
      <button type="submit" className="gx-btn gx-btn-lg">
        {cta}
      </button>
    </form>
  );
}

/** Every wrapping paper the shop's products offer, for the swatches on the home page. */
export function useWraps(): string[] {
  const { products } = useHomeShop();
  return useMemo(() => {
    const out: string[] = [];
    for (const p of products) for (const g of optionGroups(p)) if (/wrap/i.test(g.name)) for (const v of g.values) if (swatchOf(v) && !out.includes(v)) out.push(v);
    return out.slice(0, 6);
  }, [products]);
}
