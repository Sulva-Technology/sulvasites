"use client";

import { useEffect, useState } from "react";

/** A ticket's QR code as an SVG. The generator only loads on the order page, once there is a ticket to show. */
export default function TicketQr({ value, label, className }: { value: string; label: string; className: string }) {
  const [code, setCode] = useState<{ path: string; size: number } | null>(null);
  useEffect(() => {
    let gone = false;
    void import("qrcode-generator").then(({ default: qrcode }) => {
      const qr = qrcode(0, "M");
      qr.addData(value);
      qr.make();
      const n = qr.getModuleCount();
      let path = "";
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) path += `M${x + 4} ${y + 4}h1v1h-1z`;
      // Four blank squares on every side: readers need the quiet edge.
      if (!gone) setCode({ path, size: n + 8 });
    });
    return () => { gone = true; };
  }, [value]);

  return (
    <svg className={className} viewBox={`0 0 ${code?.size ?? 1} ${code?.size ?? 1}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width="100%" height="100%" fill="#fff" />
      {code ? <path d={code.path} fill="#000" /> : null}
    </svg>
  );
}
