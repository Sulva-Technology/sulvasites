import type { Metadata } from "next";
import { notFound } from "next/navigation";

import PublicEventsPage from "@/components/site/PublicEventsPage";
import { buildEventsMetadata, loadEventsPage } from "@/lib/events/page.server";

type Params = Promise<{ slug: string; path?: string[] }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug, path } = await params;
  const r = await loadEventsPage("slug", slug, path);
  return r ? buildEventsMetadata(r) : { title: "Page Not Found" };
}

export default async function SlugEventsPage({ params }: { params: Params }) {
  const { slug, path } = await params;
  const r = await loadEventsPage("slug", slug, path);
  if (!r) notFound();
  return <PublicEventsPage {...r} />;
}
