import type { Metadata } from "next";
import { notFound } from "next/navigation";

import DemoBar from "@/components/marketing/DemoBar";
import JsonLd from "@/components/seo/JsonLd";
import { breadcrumbJsonLd, pageMetadata } from "@/lib/marketing/seo";
import { TEMPLATE_META } from "@/templates/meta";
import { renderSampleTemplate } from "@/templates/samplePreview";

type Params = Promise<{ key: string; page?: string[] }>;

export async function generateMetadata({ params, searchParams }: { params: Params; searchParams: Promise<{ thumb?: string }> }): Promise<Metadata> {
  const { key, page } = await params;
  const { thumb } = await searchParams;
  const meta = TEMPLATE_META.find((t) => t.key === key);
  if (!meta) return {};
  // One indexable page per template: inner sample pages and gallery thumbnails point at it and stay out of the index.
  return pageMetadata({
    path: `/templates/${key}`,
    title: `${meta.category} Website Template: ${meta.name} | Sulva Sites`,
    shareTitle: `${meta.name}: a ${meta.category.toLowerCase()} website`,
    description: meta.description,
    index: !thumb && !(page && page.length > 0),
  });
}

/** Public demo of a template with sample content. `?thumb=1` (gallery thumbnails) hides the demo bar. */
export default async function TemplateDemoPage({ params, searchParams }: { params: Params; searchParams: Promise<{ thumb?: string }> }) {
  const { key, page } = await params;
  const { thumb } = await searchParams;
  const meta = TEMPLATE_META.find((t) => t.key === key);
  if (!meta) notFound();
  const view = renderSampleTemplate(key, page, `/templates/${key}`);
  if (!view) notFound();
  return (
    <>
      {thumb ? null : (
        <JsonLd data={breadcrumbJsonLd([{ name: "Home", path: "/" }, { name: "Templates", path: "/templates" }, { name: meta.name, path: `/templates/${key}` }])} />
      )}
      {view}
      {thumb ? null : <DemoBar templateKey={key} name={meta.name} />}
    </>
  );
}
