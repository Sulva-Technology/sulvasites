import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { legacyPlatformHost, parseLegacyDomains, rewritePathForHost } from "./src/lib/hostRouting";

export function middleware(req: NextRequest) {
  const platform = process.env.NEXT_PUBLIC_PLATFORM_DOMAIN || "soothecontrols.site";
  const host = req.headers.get("host") || "";

  // Old platform domain: permanent redirect to the same page on the new one (links and rankings carry over).
  const moved = legacyPlatformHost(host, req.nextUrl.pathname, platform, parseLegacyDomains(process.env.LEGACY_PLATFORM_DOMAINS));
  if (moved) {
    const url = req.nextUrl.clone();
    url.protocol = "https:";
    url.host = moved;
    url.port = "";
    return NextResponse.redirect(url, 308);
  }

  const target = rewritePathForHost(host, req.nextUrl.pathname, platform);
  if (!target) return NextResponse.next();

  const url = req.nextUrl.clone();
  url.pathname = target;
  return NextResponse.rewrite(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
