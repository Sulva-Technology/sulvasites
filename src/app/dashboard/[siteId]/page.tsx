"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { useSite } from "@/components/dashboard/SiteShell";
import UpgradeNudge from "@/components/dashboard/UpgradeNudge";
import MarketplaceCard from "@/components/marketplace/MarketplaceCard";
import { sellersInvited } from "@/lib/marketplace/core";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { formatSupabaseError } from "@/lib/supabase/formatError";
import { btnCls } from "@/components/shop-admin/common";
import { labelForPageKey } from "@/templates/pagePresets";

type PageStatus = { key: string; status: string; extra: boolean };

export default function DashboardOverviewPage() {
  const { siteId, site, role } = useSite();
  const platformDomain = (process.env.NEXT_PUBLIC_PLATFORM_DOMAIN || "soothecontrols.site")
    .trim()
    .toLowerCase();
  const canEdit = role !== "staff";
  const editor = `/dashboard/${siteId}/preview`;
  const liveUrl = `https://${site.slug}.${platformDomain}`;

  const [pages, setPages] = useState<PageStatus[]>([]);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;
    const supabase = supabaseBrowser();
    (async () => {
      try {
        const [core, extra] = await Promise.all([
          supabase.from("pages").select("key, status").eq("site_id", siteId).order("key"),
          supabase.from("extra_pages").select("key, status").eq("site_id", siteId).order("key"),
        ]);
        if (core.error) throw core.error;
        if (extra.error) throw extra.error;
        if (!isMounted) return;
        setPages([
          ...(core.data ?? []).map((p) => ({ key: p.key as string, status: p.status as string, extra: false })),
          ...(extra.data ?? []).map((p) => ({ key: p.key as string, status: p.status as string, extra: true })),
        ]);
      } catch (e) {
        if (isMounted) setErr(formatSupabaseError(e));
      }
    })();
    return () => {
      isMounted = false;
    };
  }, [siteId]);

  return (
    <div className="space-y-6">
      <section className="rounded-3xl bg-white p-5 shadow-[0_1px_0_rgba(10,15,31,.04),0_12px_40px_-20px_rgba(10,63,196,.25)] ring-1 ring-koi-ink/5">
        <div className="text-sm font-medium text-koi-ink">Your website</div>
        <div className="mt-1 text-sm text-koi-ink/60">
          Status: <span className="font-medium">{site.status}</span>
        </div>
        <a
          href={liveUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-1 inline-block text-sm text-koi-deep underline"
        >
          {liveUrl}
        </a>
        {canEdit ? (
          <div className="mt-4">
            <Link href={editor} className={`${btnCls} inline-block px-5 py-2.5`}>Preview and edit</Link>
            <p className="mt-2 text-sm text-koi-ink/60">See your website as visitors do, and tap any text or picture to change it.</p>
          </div>
        ) : null}
        {canEdit ? <div className="mt-3"><UpgradeNudge siteId={siteId} reason="domain" /></div> : null}
      </section>

      <section className="rounded-3xl bg-white p-5 shadow-[0_1px_0_rgba(10,15,31,.04),0_12px_40px_-20px_rgba(10,63,196,.25)] ring-1 ring-koi-ink/5">
        <div className="text-sm font-medium text-koi-ink">Pages</div>
        {err ? <p className="mt-2 text-sm text-red-700">{err}</p> : null}
        <ul className="mt-2 divide-y divide-koi-ink/5">
          {pages.map((p) => {
            const name = p.extra ? labelForPageKey(site.template_key, p.key) : p.key.replace(/^\w/, (c) => c.toUpperCase());
            return (
              <li key={`${p.extra ? "x" : "p"}-${p.key}`} className="flex items-center justify-between gap-4 text-sm">
                {canEdit ? (
                  <Link href={`${editor}?page=${encodeURIComponent(p.key)}`} aria-label={`Preview and edit ${name}`} className="min-w-0 flex-1 truncate py-3 text-koi-ink/80 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-koi-orange">
                    {name} <span aria-hidden="true" className="text-koi-ink/40">›</span>
                  </Link>
                ) : (
                  <span className="py-3 text-koi-ink/80">{name}</span>
                )}
                <span className={p.status === "published" ? "text-green-700" : "text-koi-ink/55"}>{p.status}</span>
              </li>
            );
          })}
          {pages.length === 0 && !err ? (
            <li className="py-2 text-sm text-koi-ink/55">No pages yet.</li>
          ) : null}
        </ul>
      </section>

      {canEdit && sellersInvited() ? <MarketplaceCard siteId={siteId} as={role === "admin" ? "admin" : "owner"} /> : null}
    </div>
  );
}
