"use client";

import { useCallback, useEffect, useState } from "react";

import { apiFetch, Notice } from "@/components/shop-admin/common";
import { PillButton } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { SelectField } from "@/components/ui/Field";
import { StatusPill } from "@/components/ui/StatusPill";
import { listingStatus, type Listing } from "@/lib/marketplace/core";
import { CATEGORIES, CITIES } from "@/lib/marketplace/places";

type State = { listing: Listing | null; guess: { city: string | null; category: string | null } };

/** Where a business says yes to being listed, and under which city and category. Used by owners and by Sulvatech admins. */
export default function MarketplaceCard({ siteId, as }: { siteId: string; as: "owner" | "admin" }) {
  const path = `/api/sites/${encodeURIComponent(siteId)}/marketplace`;
  const [state, setState] = useState<State | null>(null);
  const [city, setCity] = useState("");
  const [category, setCategory] = useState("");
  const [join, setJoin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "error" | "ok"; text: string } | null>(null);

  const load = useCallback(() => apiFetch<State>(path).catch(() => null).then((res) => {
    if (!res?.ok) return setMsg({ kind: "error", text: res?.data.error ?? "Could not load this. Refresh the page to try again." });
    setState(res.data);
    setCity(res.data.guess.city ?? "");
    setCategory(res.data.guess.category ?? "");
    setJoin(res.data.listing?.joined ?? false);
  }), [path]);
  useEffect(() => { void load(); }, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const res = await apiFetch<object>(path, { method: "PUT", body: JSON.stringify({ city, category, join }) }).catch(() => null);
    if (res?.ok) {
      await load();
      setMsg({ kind: "ok", text: "Saved." });
    } else setMsg({ kind: "error", text: res?.data.error ?? "Could not reach the server. Please try again." });
    setBusy(false);
  }

  const listing = state?.listing ?? null;
  const status = listing ? listingStatus(listing) : null;
  const moved = listing?.verified && (city !== listing.city || category !== listing.category);

  return (
    <Card>
      <CardHeader
        title="Sulva marketplace"
        description="One place where shoppers search for a product or service, then buy on the seller's own website. It isn't open yet."
        action={status ? <StatusPill tone={status.tone}>{status.label}</StatusPill> : undefined}
      />
      {!state && !msg ? <p className="text-sm text-koi-ink/60">Loading…</p> : null}
      {state ? (
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={save}>
          <SelectField label="City" value={city} required={join} onChange={(e) => setCity(e.target.value)} hint="Not in the list? Pick the nearest one.">
            <option value="">Choose a city</option>
            {CITIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
          </SelectField>
          <SelectField label="Category" value={category} required={join} onChange={(e) => setCategory(e.target.value)} hint="Where shoppers would look for you first.">
            <option value="">Choose a category</option>
            {CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
          </SelectField>
          <label className="flex items-start gap-3 text-sm sm:col-span-2">
            <input type="checkbox" checked={join} onChange={(e) => setJoin(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-koi-deep" />
            <span>
              {as === "admin" ? "The owner agreed to be listed when it opens" : "List my business when it opens"}
              <span className="block text-koi-ink/60">
                Shoppers would see {as === "admin" ? "the business" : "your business"} name, city, and products or services with prices and photos.{" "}
                {as === "admin" ? "The owner" : "You"} can leave anytime.
              </span>
            </span>
          </label>
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <PillButton type="submit" loading={busy}>Save</PillButton>
            <span className="text-xs text-koi-ink/60">
              {moved ? "Changing the city or category means we check the business again." : status?.note}
            </span>
          </div>
        </form>
      ) : null}
      {msg ? <div className="mt-4"><Notice kind={msg.kind}>{msg.text}</Notice></div> : null}
    </Card>
  );
}
