"use client";

import { FacetTiles, HomeGrid } from "@/templates/shared/glass/home/home";
import { useWordProducts, useWraps, WordsForm } from "@/templates/shared/glass/home/Words";

const TINTS = ["0, 92, 104", "176, 10, 112", "84, 28, 150", "128, 46, 0", "20, 84, 46", "38, 58, 150"];

export default function Blocks() {
  const card = useWordProducts("card");
  const wraps = useWraps();
  return (
    <div className="gx-container">
      <FacetTiles title="How old are they?" tone={(_, i) => TINTS[i % TINTS.length]!} tileClass="gx-deep r24-age" headClass="r24-sign gx-glass" />
      <HomeGrid headClass="r24-sign gx-glass" />
      {card.count ? (
        <div className="r24-wrap gx-glass gx-reveal">
          <div>
            <h2 className="gx-h2">Wrapped before it leaves us</h2>
            <p className="gx-lead">Write the card here{wraps.length ? " and pick the paper" : ""}, then choose what goes inside.</p>
          </div>
          <WordsForm label="card" title="Your card" cta="Choose the gift" max={card.max} wraps={wraps} />
        </div>
      ) : null}
    </div>
  );
}
