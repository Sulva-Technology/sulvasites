"use client";

import Link from "next/link";
import { useState } from "react";

import { formatNaira } from "@/lib/shop/money";
import type { ShopProduct } from "@/lib/shop/types";
import { HomeGrid, useHomeShop } from "@/templates/shared/glass/home/home";
import { compareRows, describe, detailFacts } from "@/templates/shared/glass/lib";
import Img from "@/templates/shared/glass/parts/Img";
import { priceRange, productHref } from "@/templates/shared/glass/shop/helpers";

function Pick({ label, products, value, onChange }: { label: string; products: ShopProduct[]; value: ShopProduct; onChange: (id: string) => void }) {
  const { baseUrl } = useHomeShop();
  return (
    <th scope="col">
      <Link href={productHref(baseUrl, value)} className="gx-thumb" aria-label={`See ${value.name}`}>
        {value.images[0] ? <Img src={value.images[0].url} /> : null}
      </Link>
      <select className="gx-input" aria-label={label} value={value.id} onChange={(e) => onChange(e.target.value)}>
        {products.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </th>
  );
}

/** Opens on two of the same kind when there are some. */
function openingPair(list: ShopProduct[]): string[] {
  for (const a of list) {
    const b = list.find((x) => x.id !== a.id && x.categoryId && x.categoryId === a.categoryId);
    if (b) return [a.id, b.id];
  }
  return list.slice(0, 2).map((p) => p.id);
}

/** Any two products beside each other, on the details their descriptions list. */
function Compare() {
  const { products } = useHomeShop();
  const detailed = products.filter((p) => detailFacts(describe(p.description).facts).length > 0);
  const [ids, setIds] = useState(() => openingPair(detailed));
  const a = detailed.find((p) => p.id === ids[0]) ?? detailed[0];
  const b = detailed.find((p) => p.id === ids[1]) ?? detailed[1];
  if (!a || !b) return null;
  const price = (p: ShopProduct) => {
    const { min, max } = priceRange(p);
    return `${min !== max ? "From " : ""}${formatNaira(min)}`;
  };
  return (
    <div className="v20-compare gx-glass gx-reveal">
      <div>
        <h2 className="gx-h2">Put them side by side</h2>
        <p>Pick any two and see what the extra money buys.</p>
      </div>
      <div className="v20-table">
        <table>
          <thead>
            <tr>
              <td />
              <Pick label="First product" products={detailed} value={a} onChange={(id) => setIds([id, b.id])} />
              <Pick label="Second product" products={detailed} value={b} onChange={(id) => setIds([a.id, id])} />
            </tr>
          </thead>
          <tbody>
            {[{ label: "Price", a: price(a), b: price(b) }, ...compareRows(a, b)].map((r) => (
              <tr key={r.label}>
                <th scope="row">{r.label}</th>
                <td>{r.a || "Not listed"}</td>
                <td>{r.b || "Not listed"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function Blocks() {
  return (
    <div className="gx-container">
      <HomeGrid max={7} filter wideFirst />
      <Compare />
    </div>
  );
}
