"use client";

import { useState } from "react";

import { fitCheck } from "../lib";

/** Type the width of your wall, see whether the piece fits and what is left over. */
export default function FitCheck({ name, width, children }: { name: string; width: number; children?: React.ReactNode }) {
  const id = "gx-fit-wall"; // shown once a page
  const [raw, setRaw] = useState("");
  const wall = Number(raw.replace(/[^\d.]/g, ""));
  const fit = wall > 0 ? fitCheck(wall, width) : null;
  return (
    <div className="gx-fit">
      {children}
      <div className="gx-field">
        <label htmlFor={id}>Your wall, in cm</label>
        <input id={id} className="gx-input" inputMode="decimal" value={raw} maxLength={6} onChange={(e) => setRaw(e.target.value)} />
      </div>
      <p role="status" data-fit={fit ? fit.fits : undefined}>
        {fit ? (
          <strong>{fit.fits ? (fit.spare > 0 ? `Yes, with ${fit.spare}cm to spare.` : "Yes, exactly.") : `No, it is ${fit.spare}cm too wide.`} </strong>
        ) : null}
        {name} is {width}cm wide.
      </p>
    </div>
  );
}
