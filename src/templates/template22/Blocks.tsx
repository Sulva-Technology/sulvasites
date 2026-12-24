"use client";

import Link from "next/link";
import { useState } from "react";

import { countOf, Band, HomeGrid, useHomeShop } from "@/templates/shared/glass/home/home";
import { widthCm } from "@/templates/shared/glass/lib";
import Img from "@/templates/shared/glass/parts/Img";
import FitCheck from "@/templates/shared/glass/shop/FitCheck";
import { productHref } from "@/templates/shared/glass/shop/helpers";

/** The shop's categories as rooms, each with a photo of something in it. */
function Rooms() {
  const { shop, products, baseUrl } = useHomeShop();
  const rooms = [...(shop?.categories ?? [])]
    .sort((a, b) => a.position - b.position)
    .map((c) => {
      const inside = products.filter((p) => p.categoryId === c.id);
      return { ...c, count: inside.length, photo: inside.find((p) => p.images[0])?.images[0] };
    })
    .filter((c) => c.count > 0);
  if (rooms.length < 2) return null;
  return (
    <div className="gx-block">
      <h2 className="gx-h2 gx-reveal">Start with a room</h2>
      <ul className="l22-rooms">
        {rooms.slice(0, 6).map((r) => (
          <li key={r.id} className="gx-reveal">
            <Link href={`${baseUrl}/shop/c/${r.slug}`}>
              {r.photo ? <Img src={r.photo.url} /> : null}
              <span className="gx-glass">
                <b>{r.name}</b>
                {countOf(r.count)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Measure your wall against the widest pieces in the shop. */
function WillItFit() {
  const { products, baseUrl } = useHomeShop();
  const sized = products
    .flatMap((p) => {
      const width = widthCm(p);
      return width ? [{ p, width }] : [];
    })
    .sort((a, b) => b.width - a.width);
  const [id, setId] = useState<string | null>(null);
  const cur = sized.find((s) => s.p.id === id) ?? sized[0];
  if (!cur) return null;
  return (
    <Band photo={cur.p.images[0]} className="l22-fit">
      <div className="gx-pad gx-glass gx-reveal">
        <FitCheck name={cur.p.name} width={cur.width}>
          <h2 className="gx-h2">Will it fit?</h2>
          <div className="gx-field">
            <label htmlFor="l22-piece">The piece</label>
            <select id="l22-piece" className="gx-input" value={cur.p.id} onChange={(e) => setId(e.target.value)}>
              {sized.map((s) => (
                <option key={s.p.id} value={s.p.id}>
                  {s.p.name}
                </option>
              ))}
            </select>
          </div>
        </FitCheck>
        <Link className="gx-link" href={productHref(baseUrl, cur.p)}>
          See {cur.p.name}
        </Link>
      </div>
    </Band>
  );
}

export default function Blocks() {
  return (
    <>
      <div className="gx-container">
        <Rooms />
        <HomeGrid />
      </div>
      <WillItFit />
    </>
  );
}
