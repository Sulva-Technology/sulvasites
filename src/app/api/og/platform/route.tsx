import { ImageResponse } from "next/og";

export const runtime = "edge";

/** The built-in OG font has no ₦ glyph, so the naira sign is drawn as a shape sized to the text. */
function Naira({ size }: { size: number }) {
  const h = size * 0.74;
  return (
    <svg width={h * 0.78} height={h} viewBox="0 0 78 100" style={{ marginRight: size * 0.04, marginBottom: size * 0.04 }}>
      <path d="M14 96V4L64 96V4" fill="none" stroke="#ffffff" strokeWidth="11" strokeLinejoin="miter" />
      <path d="M0 40H78M0 60H78" stroke="#ffffff" strokeWidth="7" />
    </svg>
  );
}

function withNaira(text: string, size: number) {
  return text.split("₦").flatMap((part, i) => (i === 0 ? [part] : [<Naira key={i} size={size} />, part]));
}

/** Branded 1200×630 link preview for Sulva Sites product pages: /api/og/platform?title=Pricing */
export function GET(req: Request) {
  const raw = new URL(req.url).searchParams.get("title") ?? "";
  const title = raw.replace(/\s+/g, " ").trim().slice(0, 90) || "Your business website, live today";
  const fontSize = title.length > 48 ? 64 : 80;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72, background: "linear-gradient(135deg, #0a0f1f 0%, #0a2a7a 60%, #0a4fe0 100%)", color: "#ffffff", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <svg width="46" height="56" viewBox="0 0 274 329"><path fill="#FFFFFF" d="M89 92.5C89 37 126 0 181.5 0S274 37 274 92.5L89 185ZM185 236.5C185 292 148 329 92.5 329S0 292 0 236.5L185 144Z" /></svg>
          <div style={{ fontSize: 40, fontWeight: 700, letterSpacing: -1 }}>Sulva Sites</div>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", columnGap: 0, fontSize, fontWeight: 700, lineHeight: 1.05, letterSpacing: -2, maxWidth: 1000 }}>
          {title.split(" ").map((word, i) => (
            <span key={i} style={{ display: "flex", alignItems: "flex-end", marginRight: fontSize * 0.25 }}>{withNaira(word, fontSize)}</span>
          ))}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 30, color: "#7fd0ff" }}>
          <div style={{ display: "flex" }}>Websites for Nigerian businesses</div>
          <div style={{ display: "flex", background: "#ff5a2c", color: "#ffffff", padding: "12px 26px", borderRadius: 999, fontWeight: 700 }}>7 days free</div>
        </div>
      </div>
    ),
    { width: 1200, height: 630, headers: { "Cache-Control": "public, max-age=86400, s-maxage=604800" } },
  );
}
