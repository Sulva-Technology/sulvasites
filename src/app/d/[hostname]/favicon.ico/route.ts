import { normalizeHostname } from "@/lib/domains";
import { siteIconResponse } from "@/lib/icon/respond.server";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(_req: Request, { params }: { params: Promise<{ hostname: string }> }) {
  const { hostname } = await params;
  return siteIconResponse({ hostname: normalizeHostname(hostname) }, "ico");
}
