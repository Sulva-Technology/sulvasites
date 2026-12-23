"use client";

import { FacetTiles, HomeGrid, Melt } from "@/templates/shared/glass/home/home";
import { useWordProducts, WordsForm } from "@/templates/shared/glass/home/Words";

export default function Blocks() {
  const engraved = useWordProducts("engraving");
  const photo = engraved.first?.images[1] ?? engraved.first?.images[0] ?? null;
  return (
    <>
      <div className="gx-container">
        <FacetTiles title="What is the occasion?" tileClass="c23-occasion" />
        <HomeGrid max={9} />
      </div>
      {engraved.count ? (
        <section className="c23-engrave">
          <Melt photo={photo} side="left" />
          <div className="gx-container">
            <div className="gx-panel gx-glass gx-reveal">
              <h2 className="gx-h2">Add words only they will read</h2>
              <WordsForm label="engraving" title={`Engraving, up to ${engraved.max} letters`} cta="Choose a piece to engrave" max={engraved.max} />
            </div>
          </div>
        </section>
      ) : null}
    </>
  );
}
