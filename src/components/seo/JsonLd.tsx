import { serializeJsonLd } from "@/lib/jsonLd";

/**
 * schema.org data as a real <script type="application/ld+json"> in the server HTML. Not next/script:
 * that moves inline scripts into the client bundle, where Bing, WhatsApp and Google's first pass never see them.
 */
export default function JsonLd({ data }: { data: unknown }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }} />;
}
