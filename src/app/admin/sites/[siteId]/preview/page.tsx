"use client";

import { useParams, useSearchParams } from "next/navigation";
import { Suspense } from "react";

import PreviewColorTools from "@/components/admin/PreviewColorTools";
import LiveEditor from "@/components/live-editor/LiveEditor";
import { TEMPLATE_KEYS } from "@/templates/registry";

function Preview() {
  const siteId = String(useParams()?.siteId ?? "");
  // ?template=tX shows the site in another design. Nothing can be edited or saved while trying one on.
  const wanted = useSearchParams().get("template");
  const base = `/admin/sites/${siteId}`;
  return (
    <LiveEditor
      siteId={siteId}
      backHref={base}
      businessPath={`${base}/business`}
      pagePath={(p) => (p.extra ? `${base}/extra-pages/${p.key}` : `${base}/pages/${p.key}`)}
      tryTemplate={wanted && TEMPLATE_KEYS.includes(wanted) ? wanted : null}
      Tools={PreviewColorTools}
    />
  );
}

export default function SitePreviewPage() {
  return (
    <Suspense>
      <Preview />
    </Suspense>
  );
}
