"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { BILLING_CHANGED_EVENT } from "@/components/dashboard/BillingPanel";
import { apiFetch } from "@/components/shop-admin/common";
import { upgradeNudge, type NudgeReason } from "@/lib/billing/upgradeNudge";

type Mini = { subscription: { status: string; tier: string } | null };

/** A one-line upgrade hint when the site's plan doesn't include `reason`. Owners and admins only (the API 403s for staff). */
export default function UpgradeNudge({ siteId, reason }: { siteId: string; reason: NudgeReason }) {
  const [sub, setSub] = useState<Mini["subscription"] | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      void apiFetch<Mini>(`/api/billing/${siteId}`).then((r) => {
        if (!cancelled) setSub(r.ok ? r.data.subscription : null);
      });
    };
    refresh();
    window.addEventListener(BILLING_CHANGED_EVENT, refresh);
    return () => {
      cancelled = true;
      window.removeEventListener(BILLING_CHANGED_EVENT, refresh);
    };
  }, [siteId]);
  const text = sub ? upgradeNudge(sub, reason) : null;
  if (!text) return null;
  return (
    <p className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-koi-deep/5 px-4 py-3 text-sm">
      <span>{text}</span>
      <Link href={`/dashboard/${siteId}/billing`} className="font-medium text-koi-deep">See plans →</Link>
    </p>
  );
}
