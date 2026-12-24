import { siteIconResponse } from "@/lib/icon/respond.server";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return siteIconResponse({ slug }, "ico");
}
