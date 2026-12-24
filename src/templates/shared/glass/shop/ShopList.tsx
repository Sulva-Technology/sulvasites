"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { formatNaira } from "@/lib/shop/money";
import { shopHref, useGlass } from "../ctx";
import { IconClose, IconFilter, IconSearch } from "../icons";
import { describe, groupValues, hasValue } from "../lib";
import { filterProducts, SORTS, sortProducts, type SortId } from "./helpers";
import { ProductGrid } from "./ProductCard";
import { wordFields } from "./useAddToCart";

const toKobo = (raw: string): number | null => {
  const n = Number(raw.replace(/[^\d.]/g, ""));
  return raw.trim() && Number.isFinite(n) ? Math.round(n * 100) : null;
};

const EMPTY = { cat: null as string | null, facet: null as string | null, min: "", max: "", inStock: false, sale: false, words: false };

/** Everything for sale, or one category: search, category links, the design's own way of narrowing down, price and sort. */
export default function ShopList({ categorySlug }: { categorySlug?: string }) {
  const { shop, baseUrl, query, setQuery, design } = useGlass();
  const [sort, setSort] = useState<SortId>("featured");
  const [f, setF] = useState(EMPTY);
  const [open, setOpen] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);

  // Links such as /shop?q=rice, /shop?is=Floral, /shop?words=1 and /shop?sale=1 arrive with a filter set.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const q = params.get("q");
    const patch = { facet: params.get("is"), sale: params.get("sale") === "1", words: params.get("words") === "1" };
    // Applied after the first paint, which has to match the server's.
    queueMicrotask(() => {
      if (q) setQuery(q);
      if (patch.facet || patch.sale || patch.words) setF((cur) => ({ ...cur, ...patch }));
    });
  }, [setQuery]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      btnRef.current?.focus();
    };
    const onDown = (e: PointerEvent) => {
      if (!barRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  const category = shop?.categories.find((c) => c.slug === categorySlug) ?? null;
  const inCategory = useMemo(() => (shop ? shop.products.filter((p) => !category || p.categoryId === category.id) : []), [shop, category]);
  const facet = design.facet;
  const values = useMemo(() => (facet ? groupValues(inCategory, facet.labels) : []), [facet, inCategory]);
  const products = useMemo(() => {
    if (!shop) return [];
    const list = filterProducts(shop, inCategory, {
      query, categoryId: category ? null : f.cat, minKobo: toKobo(f.min), maxKobo: toKobo(f.max), inStockOnly: f.inStock, onSaleOnly: f.sale,
    })
      .filter((p) => !f.facet || !facet || hasValue(p, facet.labels, f.facet))
      .filter((p) => !f.words || wordFields(describe(p.description).facts).length > 0);
    return sortProducts(list, sort);
  }, [shop, inCategory, category, query, f, facet, sort]);

  if (!shop) return null;
  const cats = [...shop.categories].sort((a, b) => a.position - b.position).filter((c) => shop.products.some((p) => p.categoryId === c.id));
  const set = (patch: Partial<typeof EMPTY>) => setF((cur) => ({ ...cur, ...patch }));
  const priced = !!f.min.trim() || !!f.max.trim();
  const popCount = Number(priced) + Number(f.inStock) + Number(f.sale) + Number(f.words);
  const active = !!query.trim() || !!f.cat || !!f.facet || popCount > 0;
  const clear = () => {
    setQuery("");
    setF(EMPTY);
  };
  const { deliveryFeeKobo: fee, deliveryZones } = shop.settings;
  const delivery = deliveryZones?.length ? "Delivery is priced by area" : fee > 0 ? `Delivery is ${formatNaira(fee)}` : "Delivery is free";
  const count = `${products.length} ${products.length === 1 ? "item" : "items"}`;
  const drop = (label: string, patch: Partial<typeof EMPTY>) => (
    <li key={label}>
      <button type="button" className="gx-pillbtn" onClick={() => set(patch)}>
        {label} <IconClose size={13} />
        <span className="gx-sr"> (remove filter)</span>
      </button>
    </li>
  );

  return (
    <section className="gx-shop">
      <div className="gx-container">
        <header className="gx-shophead gx-glass" ref={barRef}>
          <div className="gx-shophead-row">
            <h1 className="gx-h1">{category ? category.name : "Shop"}</h1>
            <p role="status" aria-live="polite">
              {count}
              {query.trim() ? <> for “{query.trim()}”</> : null}. {delivery}.
            </p>
          </div>
          {cats.length > 0 ? (
            <nav className="gx-pills" aria-label="Categories">
              <Link className="gx-pillbtn" href={shopHref(baseUrl)} aria-current={!category ? "page" : undefined}>
                Everything
              </Link>
              {cats.map((c) => (
                <Link key={c.id} className="gx-pillbtn" href={`${baseUrl}/shop/c/${c.slug}`} aria-current={category?.id === c.id ? "page" : undefined}>
                  {c.name}
                </Link>
              ))}
            </nav>
          ) : null}
          <div className="gx-tools">
            <label className="gx-search">
              <span className="gx-sr">{design.words.search}</span>
              <IconSearch size={18} />
              <input type="search" value={query} placeholder={design.words.search} autoComplete="off" onChange={(e) => setQuery(e.target.value)} />
            </label>
            {facet && values.length > 6 ? (
              <label className="gx-sort">
                <span className="gx-sr">{facet.title}</span>
                <select className="gx-input" value={values.find((v) => v.value.toLowerCase() === f.facet?.toLowerCase())?.value ?? ""} onChange={(e) => set({ facet: e.target.value || null })}>
                  <option value="">Any {facet.title.toLowerCase()}</option>
                  {values.map((v) => (
                    <option key={v.value} value={v.value}>
                      {v.value}
                    </option>
                  ))}
                </select>
              </label>
            ) : facet && values.length > 1 ? (
              <div className="gx-seg" role="group" aria-label={facet.title}>
                <button type="button" aria-pressed={!f.facet} onClick={() => set({ facet: null })}>
                  All
                </button>
                {values.map((v) => (
                  <button key={v.value} type="button" aria-pressed={f.facet?.toLowerCase() === v.value.toLowerCase()} onClick={() => set({ facet: v.value })}>
                    {v.value}
                  </button>
                ))}
              </div>
            ) : null}
            <button ref={btnRef} type="button" className="gx-btn gx-btn-line" aria-expanded={open} aria-controls="gx-filters" onClick={() => setOpen((o) => !o)}>
              <IconFilter size={16} /> Filters{popCount ? ` (${popCount})` : ""}
            </button>
            <label className="gx-sort">
              <span className="gx-sr">Sort by</span>
              <select className="gx-input" value={sort} onChange={(e) => setSort(e.target.value as SortId)}>
                {SORTS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {open ? (
            <div id="gx-filters" className="gx-filters" role="group" aria-label="Filters">
              <label className="gx-field">
                <span>From (₦)</span>
                <input className="gx-input" inputMode="numeric" value={f.min} onChange={(e) => set({ min: e.target.value })} />
              </label>
              <label className="gx-field">
                <span>To (₦)</span>
                <input className="gx-input" inputMode="numeric" value={f.max} onChange={(e) => set({ max: e.target.value })} />
              </label>
              <label className="gx-check">
                <input type="checkbox" checked={f.inStock} onChange={(e) => set({ inStock: e.target.checked })} /> In stock only
              </label>
              <label className="gx-check">
                <input type="checkbox" checked={f.sale} onChange={(e) => set({ sale: e.target.checked })} /> On sale
              </label>
              <button type="button" className="gx-btn" onClick={() => setOpen(false)}>
                Show {count}
              </button>
            </div>
          ) : null}
          {active ? (
            <ul className="gx-pills" aria-label="Active filters">
              {query.trim() ? (
                <li>
                  <button type="button" className="gx-pillbtn" onClick={() => setQuery("")}>
                    “{query.trim()}” <IconClose size={13} />
                    <span className="gx-sr"> (remove search)</span>
                  </button>
                </li>
              ) : null}
              {f.facet ? drop(f.facet, { facet: null }) : null}
              {priced ? drop([f.min.trim() && `from ₦${f.min.trim()}`, f.max.trim() && `to ₦${f.max.trim()}`].filter(Boolean).join(" "), { min: "", max: "" }) : null}
              {f.inStock ? drop("In stock", { inStock: false }) : null}
              {f.sale ? drop("On sale", { sale: false }) : null}
              {f.words ? drop("Can carry your words", { words: false }) : null}
              <li>
                <button type="button" className="gx-textbtn" onClick={clear}>
                  Clear all
                </button>
              </li>
            </ul>
          ) : null}
        </header>
        {products.length > 0 ? (
          <ProductGrid products={products} eager={4} />
        ) : (
          <div className="gx-empty gx-glass">
            <p className="gx-h3">{active ? "Nothing matches that" : category ? "Nothing in this category yet" : "The shelves are being filled"}</p>
            <p>{active ? "Try another word, or clear the filters." : category ? "Have a look at everything else." : "Check back soon."}</p>
            {active ? (
              <button type="button" className="gx-btn" onClick={clear}>
                Clear filters
              </button>
            ) : category ? (
              <Link className="gx-btn" href={shopHref(baseUrl)}>
                See everything
              </Link>
            ) : null}
          </div>
        )}
      </div>
    </section>
  );
}
