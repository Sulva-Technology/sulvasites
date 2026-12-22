"use client";

import { useSearchParams } from "next/navigation";

import RoleGate from "@/components/dashboard/RoleGate";
import { useSite } from "@/components/dashboard/SiteShell";
import LiveEditor from "@/components/live-editor/LiveEditor";

export default function DashboardPreviewPage() {
  const { siteId } = useSite();
  const startPage = useSearchParams().get("page");
  const base = `/dashboard/${siteId}`;
  return (
    <RoleGate allow={["owner", "admin"]}>
      <LiveEditor
        siteId={siteId}
        backHref={base}
        startPage={startPage}
        businessPath={`${base}/business`}
        pagePath={(p) => `${base}/content/${p.extra ? `extra-pages/${p.key}` : `pages/${p.key}`}`}
      />
    </RoleGate>
  );
}
