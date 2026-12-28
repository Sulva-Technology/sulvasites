"use client";

import { useEffect, useState } from "react";

import { apiFetch, Notice } from "@/components/shop-admin/common";
import { Card, CardHeader } from "@/components/ui/Card";
import { StatusPill } from "@/components/ui/StatusPill";
import { CLIENT_GOAL, SELLERS_TO_OPEN, sellersInvited, type Overview } from "@/lib/marketplace/core";
import { categoryLabel, cityLabel } from "@/lib/marketplace/places";
import { formatNaira } from "@/lib/shop/money";

const count = (n: number) => n.toLocaleString("en-NG");

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div>
      <dt className="text-sm text-koi-ink/60">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold tabular-nums tracking-tight text-koi-ink">{value}</dd>
      {note ? <dd className="mt-0.5 text-xs text-koi-ink/60">{note}</dd> : null}
    </div>
  );
}

export function MarketplaceOverview() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void apiFetch<Overview>("/api/admin/marketplace").catch(() => null).then((r) => {
      if (!live) return;
      if (r?.ok) setData(r.data);
      else setError(r?.data.error ?? "Could not reach the server. Refresh to try again.");
    });
    return () => { live = false; };
  }, []);

  if (error) return <Notice kind="error">{error}</Notice>;
  if (!data) return <p className="text-sm text-koi-ink/60">Loading…</p>;
  const { clients, sellers, places, month } = data;
  const ready = places.filter((p) => p.listed >= SELLERS_TO_OPEN).length;

  return (
    <div className="space-y-6">
      {sellersInvited() ? null : (
        <Notice kind="info">Owners aren&apos;t being asked to join yet. Set NEXT_PUBLIC_MARKETPLACE_SELLERS to on and redeploy to invite them.</Notice>
      )}
      <Card>
        <CardHeader title={`${count(clients.paying)} of ${CLIENT_GOAL} paying clients`} description="Published websites paying their plan online." />
        <div className="h-2 overflow-hidden rounded-full bg-koi-ink/10" aria-hidden="true">
          <div className="h-full rounded-full bg-koi-deep" style={{ width: `${Math.min(100, (clients.paying / CLIENT_GOAL) * 100)}%` }} />
        </div>
        <dl className="mt-5 grid gap-5 sm:grid-cols-3">
          <Stat label="Billed by you, or free" value={count(clients.managed)} note="Not counted above" />
          <Stat label="On a free trial" value={count(clients.trial)} />
          <Stat label="No city or category yet" value={count(clients.unplaced)} note="Set it on each site's page" />
        </dl>
      </Card>

      <Card>
        <CardHeader title="Sellers" />
        <dl className="grid gap-5 sm:grid-cols-3">
          <Stat label="Joined" value={count(sellers.joined)} />
          <Stat label="Waiting to be checked" value={count(sellers.waiting)} />
          <Stat label="Ready to list" value={count(sellers.listed)} />
        </dl>
      </Card>

      <Card>
        <CardHeader
          title={ready ? `${count(ready)} ${ready === 1 ? "group is" : "groups are"} ready to open` : "No group is ready to open yet"}
          description={`A city and category is ready once it has ${SELLERS_TO_OPEN} sellers you've checked.`}
        />
        {places.length === 0 ? <p className="text-sm text-koi-ink/60">Businesses appear here once they have a city and category.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[34rem] text-left text-sm">
              <thead className="text-xs text-koi-ink/60">
                <tr>
                  <th className="py-2 pr-4 font-medium">City</th>
                  <th className="py-2 pr-4 font-medium">Category</th>
                  <th className="py-2 pr-4 text-right font-medium">Clients</th>
                  <th className="py-2 pr-4 text-right font-medium">Joined</th>
                  <th className="py-2 pr-4 text-right font-medium">Ready to list</th>
                  <th className="py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-koi-ink/5">
                {places.map((p) => (
                  <tr key={`${p.city} ${p.category}`}>
                    <td className="py-2.5 pr-4 font-medium">{cityLabel(p.city)}</td>
                    <td className="py-2.5 pr-4">{categoryLabel(p.category)}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{count(p.placed)}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{count(p.joined)}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{count(p.listed)}</td>
                    <td className="py-2.5 whitespace-nowrap">
                      {p.listed >= SELLERS_TO_OPEN ? <StatusPill tone="live">Ready</StatusPill> : <span className="text-koi-ink/60">Needs {SELLERS_TO_OPEN - p.listed} more</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <CardHeader title="Sent to clients in the last 30 days" description="These stay at zero until shoppers can use the marketplace." />
        <dl className="grid gap-5 sm:grid-cols-3">
          <Stat label="Visits" value={count(month.visits)} />
          <Stat label="Orders started" value={count(month.orders)} />
          <Stat label="Orders paid" value={count(month.paidOrders)} note={formatNaira(month.paidKobo)} />
        </dl>
      </Card>
    </div>
  );
}
