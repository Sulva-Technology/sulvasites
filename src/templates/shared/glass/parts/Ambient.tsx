"use client";

import { useGlass } from "../ctx";
import { smallPhoto } from "../lib";
import Img from "./Img";

/**
 * What the glass is laid over: one blurred photo that stays put behind the whole page, or coloured discs.
 * Because it is already blurred, panels on it need no blur of their own, which keeps long product lists
 * smooth on phones. The veil on top keeps headings readable whatever the photo is.
 */
export default function Ambient({ photo }: { photo: string | null }) {
  const { design } = useGlass();
  return (
    <div className="gx-ambient" aria-hidden="true">
      {design.orbs ? (
        <>
          <i /><i /><i /><i /><i />
        </>
      ) : photo ? (
        <Img src={smallPhoto(photo)} eager />
      ) : null}
      <span className="gx-veil" />
    </div>
  );
}
