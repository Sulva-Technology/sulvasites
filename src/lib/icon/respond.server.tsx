import { after } from "next/server";
import { ImageResponse } from "next/og";

import { shopRateLimit } from "@/lib/shop/rateLimit";

import { ICON_SIZE, iconIco, iconPng } from "./render";
import { cutIcon, loadSiteIcon } from "./siteIcon.server";

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "S";
  const last = parts.length > 1 ? parts[parts.length - 1]?.[0] : "";
  return `${first}${last}`.toUpperCase();
}

function gradient(templateKey: string) {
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
      return "linear-gradient(135deg, #8a5a22, #13291f)";
    case "t17":
      return "linear-gradient(135deg, #c8462b, #1c1a16)";
    case "t16":
      return "linear-gradient(135deg, #166d9c, #0a2a3d)";
    case "t15":
      return "linear-gradient(135deg, #c8102e, #050505)";
    case "t14":
      return "linear-gradient(135deg, #1f6feb, #0e1726)";
    case "t13":
      return "linear-gradient(135deg, #b4532a, #121212)";
    case "t12":
      return "linear-gradient(135deg, #f26b1d, #1d2124)";
    case "t11":
      return "linear-gradient(135deg, #7b2ff7, #ff9a76)";
    case "t10":
      return "linear-gradient(135deg, #2747d6, #121a3a)";
    case "t9":
      return "linear-gradient(135deg, #e5322d, #ff6a3d)";
    case "t8":
      return "linear-gradient(135deg, #0f8a7e, #4fd1b5)";
    case "t7":
      return "linear-gradient(135deg, #b5452b, #e0784f)";
    case "t6":
      return "linear-gradient(135deg, #22c55e, #60a5fa)";
    case "t5":
      return "linear-gradient(135deg, #2563eb, #db2777)";
    case "t4":
      return "linear-gradient(135deg, #7c3aed, #06b6d4)";
    case "t3":
      return "linear-gradient(135deg, #0f766e, #b45309)";
    default:
      return "linear-gradient(135deg, #6366F1, #8B5CF6)";
  }
}

/** Sites without a logo: their initials on the template's colours, edge to edge. */
async function initialsPng(name: string, templateKey: string): Promise<Buffer> {
  const image = new ImageResponse(
    (
      <div
        style={{
          width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center",
          background: gradient(templateKey), color: "#fff", fontSize: ICON_SIZE * 0.5, fontWeight: 900, letterSpacing: "-0.04em",
        }}
      >
        {initials(name)}
      </div>
    ),
    { width: ICON_SIZE, height: ICON_SIZE },
  );
  return Buffer.from(await image.arrayBuffer());
}

/** ico: favicon.ico with several sizes. png: 192px. apple: 180px with no see-through parts. */
export type IconFormat = "ico" | "png" | "apple";

export async function siteIconResponse(ref: { slug: string } | { hostname: string } | null, format: IconFormat): Promise<Response> {
  const found = ref ? await loadSiteIcon(ref) : null;
  const icon = found?.png ?? (await initialsPng(found?.name || "Site", found?.templateKey ?? "t1"));

  const todo = found?.todo;
  if (todo) {
    // Answer now with the whole logo; cut the proper icon for the next visitor. A few tries a day at most.
    after(async () => {
      if (!(await shopRateLimit(`icon:${todo.id}`, 4, 24 * 60 * 60 * 1000))) await cutIcon(todo);
    });
  }

  const body = format === "ico" ? await iconIco(icon) : await iconPng(icon, format === "apple" ? 180 : 192, { solid: format === "apple" });
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": format === "ico" ? "image/x-icon" : "image/png",
      "Cache-Control": found && !todo
        ? "public, max-age=3600, s-maxage=3600, stale-while-revalidate=604800"
        : "public, max-age=0, s-maxage=60",
    },
  });
}
