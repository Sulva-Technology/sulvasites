"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { apiFetch, Notice } from "@/components/shop-admin/common";
import { PillButton } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { StatusPill } from "@/components/ui/StatusPill";
import { Tabs } from "@/components/ui/Tabs";
import { SELLERS_PER_PAGE, type Listing } from "@/lib/marketplace/core";
import { categoryLabel, cityLabel } from "@/lib/marketplace/places";
import { buildWhatsAppLink } from "@/templates/shared/links";

type Seller = Listing & { siteId: string; name: string; url: string; joinedAt: string | null; phone: string | null; email: string | null; address: string | null };
type Which = "waiting" | "verified";

/** Why a business would not show to shoppers even after it is checked. */
function holdUp(s: Seller): string | null {
  if (!s.published) return "Website not published";
  if (!s.live) return "Plan paused";
  if (s.billing === "trialing") return "On a free trial";
  return null;
}

export function MarketplaceSellers() {
  const [which, setWhich] = useState<Which>("waiting");
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{ sellers: Seller[]; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => apiFetch<{ sellers: Seller[]; total: number }>(`/api/admin/marketplace?sellers=${which}&page=${page}`)
    .catch(() => null).then((r) => (r?.ok ? { ok: true as const, data: r.data } : { ok: false as const, error: r?.data.error ?? "Could not reach the server. Refresh to try again." })), [which, page]);
  useEffect(() => {
    let live = true;
    void load().then((r) => {
      if (!live) return;
      if (r.ok) setData(r.data);
      else setError(r.error);
    });
    return () => { live = false; };
  }, [load]);

  function show(next: Which, nextPage: number) {
    if (next === which && nextPage === page) return;
    setData(null);
    setError(null);
    setWhich(next);
    setPage(nextPage);
  }

  async function decide(s: Seller, ok: boolean) {
    setBusy(s.siteId);
    setError(null);
    const r = await apiFetch<object>("/api/admin/marketplace", {
      method: "POST", body: JSON.stringify({ siteId: s.siteId, ok, name: s.name, city: s.city, category: s.category }),
    }).catch(() => null);
    const fresh = await load();
    if (fresh.ok) {
      // The last business on a page was just moved out of it.
      if (!fresh.data.sellers.length && page > 0) setPage(page - 1);
      setData(fresh.data);
    }
    if (!r?.ok) setError(r?.data.error ?? "Could not reach the server. Please try again.");
    setBusy(null);
  }

  return (
    <div className="space-y-4">
      <Tabs label="Which sellers" items={[{ id: "waiting", label: "Waiting" }, { id: "verified", label: "Checked" }]} active={which} onChange={(id) => show(id as Which, 0)} />
      {which === "waiting" ? (
        <p className="max-w-2xl text-sm text-koi-ink/75">
          Before you approve, open the website, call or message the owner, and make sure the business is real and sells what it says.
        </p>
      ) : null}
      {error ? <Notice kind="error">{error}</Notice> : null}
      {!data && !error ? <p className="text-sm text-koi-ink/60">Loading…</p> : null}
      {data && data.sellers.length === 0 ? <p className="text-sm text-koi-ink/60">{which === "waiting" ? "Nobody is waiting." : "No checked sellers yet."}</p> : null}
      {data?.sellers.map((s) => {
        const hold = holdUp(s);
        return (
          <Card key={s.siteId}>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 space-y-1 text-sm">
                <p className="text-base font-semibold text-koi-ink">{s.name}</p>
                <p>{categoryLabel(s.category)} in {cityLabel(s.city)}</p>
                <p className="break-words text-koi-ink/75">
                  <a href={s.url} target="_blank" rel="noopener noreferrer" className="underline">{s.url.replace("https://", "")}</a>
                  {s.phone ? <> · <a href={buildWhatsAppLink(s.phone)} target="_blank" rel="noopener noreferrer" className="underline">{s.phone}</a></> : null}
                  {s.email ? <> · <a href={`mailto:${s.email}`} className="underline">{s.email}</a></> : null}
                </p>
                {s.address ? <p className="text-koi-ink/60">{s.address}</p> : null}
                {s.renamed ? <p className="text-amber-900">Renamed since you last checked it.</p> : null}
                {hold ? <p className="pt-1"><StatusPill tone="warn">{hold}</StatusPill></p> : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {which === "waiting"
                  ? <PillButton size="sm" arrow={false} loading={busy === s.siteId} disabled={busy !== null} onClick={() => decide(s, true)}>Approve</PillButton>
                  : <PillButton size="sm" variant="quiet" loading={busy === s.siteId} disabled={busy !== null} onClick={() => decide(s, false)}>Take back approval</PillButton>}
                <Link href={`/admin/sites/${s.siteId}`} className="rounded-full px-3 py-1.5 text-xs text-koi-ink underline">Manage site</Link>
              </div>
            </div>
          </Card>
        );
      })}
      {data && (page > 0 || (page + 1) * SELLERS_PER_PAGE < data.total) ? (
        <nav aria-label="Seller pages" className="flex items-center gap-3 text-sm">
          <PillButton size="sm" variant="quiet" disabled={page === 0} onClick={() => show(which, page - 1)}>Previous</PillButton>
          <span>Page {page + 1}</span>
          <PillButton size="sm" variant="quiet" disabled={(page + 1) * SELLERS_PER_PAGE >= data.total} onClick={() => show(which, page + 1)}>Next</PillButton>
        </nav>
      ) : null}
    </div>
  );
}
