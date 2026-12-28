import { ImageResponse } from "next/og";
import type { NextRequest } from "next/server";
import sharp from "sharp";

import { shareLogo } from "@/lib/icon/siteIcon.server";
import { resolveSiteByHostname, resolveSiteBySlug } from "@/lib/siteResolver.server";
import { isPageKey, type PageKey } from "@/lib/pageSchema";

// Node, not edge: loading a site can send an error alert, which needs Node.
export const runtime = "nodejs";

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "S";
  const last = parts.length > 1 ? parts[parts.length - 1]?.[0] : "";
  return `${first}${last}`.toUpperCase();
}

function clip(text: string, max: number) {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}

function templateGradient(templateKey: string) {
  switch (templateKey) {
    case "t24":
      return "linear-gradient(135deg, #b80676, #3a0a52)";
    case "t23":
      return "linear-gradient(135deg, #0b5c3c, #06281a)";
    case "t22":
      return "linear-gradient(135deg, #1f4a48, #b98a00)";
    case "t21":
      return "linear-gradient(135deg, #0b3f27, #c9300f)";
    case "t20":
      return "linear-gradient(135deg, #ffc800, #8a6400)";
    case "t19":
      return "linear-gradient(135deg, #6d1730, #2b0811)";
    case "t18":
      return "linear-gradient(135deg, rgba(138,90,34,0.30), rgba(19,41,31,0.30))";
    case "t17":
      return "linear-gradient(135deg, rgba(200,70,43,0.30), rgba(28,26,22,0.30))";
    case "t16":
      return "linear-gradient(135deg, rgba(22,109,156,0.30), rgba(10,42,61,0.30))";
    case "t15":
      return "linear-gradient(135deg, rgba(200,16,46,0.30), rgba(5,5,5,0.32))";
    case "t14":
      return "linear-gradient(135deg, rgba(31,111,235,0.30), rgba(14,23,38,0.30))";
    case "t13":
      return "linear-gradient(135deg, rgba(180,83,42,0.30), rgba(18,18,18,0.30))";
    case "t12":
      return "linear-gradient(135deg, rgba(242,107,29,0.32), rgba(29,33,36,0.30))";
    case "t11":
      return "linear-gradient(135deg, rgba(123,47,247,0.32), rgba(255,179,138,0.28))";
    case "t10":
      return "linear-gradient(135deg, rgba(39,71,214,0.30), rgba(255,200,58,0.24))";
    case "t9":
      return "linear-gradient(135deg, rgba(229,50,45,0.32), rgba(11,11,12,0.30))";
    case "t8":
      return "linear-gradient(135deg, rgba(15,138,126,0.30), rgba(79,209,181,0.20))";
    case "t7":
      return "linear-gradient(135deg, rgba(181,69,43,0.30), rgba(224,120,79,0.20))";
    case "t6":
      return "linear-gradient(135deg, rgba(34,197,94,0.28), rgba(96,165,250,0.22))";
    case "t5":
      return "linear-gradient(135deg, rgba(37,99,235,0.22), rgba(219,39,119,0.18))";
    case "t4":
      return "linear-gradient(135deg, rgba(124,58,237,0.22), rgba(6,182,212,0.18))";
    case "t3":
      return "linear-gradient(135deg, rgba(15,118,110,0.22), rgba(180,83,9,0.18))";
    default:
      return "linear-gradient(135deg, rgba(99,102,241,0.22), rgba(139,92,246,0.18))";
  }
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const slug = (searchParams.get("slug") || "").trim();
  const hostname = (searchParams.get("hostname") || "").trim();
  const rawPage = (searchParams.get("page") || "home").trim();
  const pageKey: PageKey = isPageKey(rawPage) ? (rawPage as PageKey) : "home";

  const siteData = slug
    ? await resolveSiteBySlug(slug)
    : hostname
      ? await resolveSiteByHostname(hostname)
      : null;

  if (!siteData) {
    return new ImageResponse(
      (
        <div
          style={{
            width: "100%",
            height: "100%",
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            padding: 80,
            background: "linear-gradient(135deg, #0b1020, #111827)",
            color: "white",
          }}
        >
          <div style={{ fontSize: 54, fontWeight: 900 }}>Site not found</div>
          <div style={{ marginTop: 16, fontSize: 28, opacity: 0.8 }}>
            Publish the site to enable previews.
          </div>
        </div>
      ),
      {
        width: 1200,
        height: 630,
      },
    );
  }

  const { profile, pages, site } = siteData;
  const businessName = profile.business_name || "Business";
  const line = clip(profile.tagline || pages[pageKey]?.seo?.description || profile.description || "Visit the site to learn more.", 120);
  const logo = profile.logo_path ? await shareLogo(profile.logo_path, 760, 300) : null;

  // Everything stands in the middle: chat apps often cut the picture down to its centre square.
  const image = new ImageResponse(
    (
      <div
        style={{
          width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
          position: "relative", padding: 48, background: "#070a12", color: "#ffffff", textAlign: "center",
        }}
      >
        <div style={{ position: "absolute", top: 0, left: 0, width: 1200, height: 630, backgroundImage: templateGradient(site.template_key), opacity: 0.9 }} />
        {/* Keeps white words readable on the brightest designs. */}
        <div style={{ position: "absolute", top: 0, left: 0, width: 1200, height: 630, background: "rgba(7,10,18,0.42)" }} />
        {logo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`data:image/png;base64,${logo.png.toString("base64")}`} width={logo.width} height={logo.height} style={{ borderRadius: 32 }} alt="" />
        ) : (
          <div
            style={{
              width: 220, height: 220, borderRadius: 48, display: "flex", alignItems: "center", justifyContent: "center",
              background: "rgba(255,255,255,0.16)", fontSize: 96, fontWeight: 900, letterSpacing: "-0.02em",
            }}
          >
            {initials(businessName)}
          </div>
        )}
        <div style={{ position: "relative", marginTop: 34, fontSize: businessName.length > 26 ? 50 : 66, fontWeight: 900, letterSpacing: "-0.03em", lineHeight: 1.08, maxWidth: 1040 }}>
          {clip(businessName, 60)}
        </div>
        <div style={{ position: "relative", marginTop: 14, fontSize: 30, lineHeight: 1.35, maxWidth: 900 }}>{line}</div>
      </div>
    ),
    { width: 1200, height: 630 },
  );
  // JPEG, because WhatsApp drops a preview picture that is too heavy.
  const jpeg = await sharp(Buffer.from(await image.arrayBuffer())).jpeg({ quality: 86 }).toBuffer();
  return new Response(new Uint8Array(jpeg), {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800",
    },
  });
}
