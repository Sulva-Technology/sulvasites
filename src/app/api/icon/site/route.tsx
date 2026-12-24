import type { NextRequest } from "next/server";

import { normalizeHostname } from "@/lib/domains";
import { siteIconResponse } from "@/lib/icon/respond.server";

export const runtime = "nodejs";
export const maxDuration = 60;

/** A site's icon as PNG: ?slug= or ?hostname=, and &for=apple for the iPhone home screen. */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const slug = (searchParams.get("slug") || "").trim();
  const hostname = normalizeHostname(searchParams.get("hostname") || "");
  const format = searchParams.get("for") === "apple" ? "apple" : "png";
  return siteIconResponse(slug ? { slug } : hostname ? { hostname } : null, format);
}
