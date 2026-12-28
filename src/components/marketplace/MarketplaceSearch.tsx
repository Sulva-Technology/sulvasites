"use client";

import { useRef, useState } from "react";

import { apiFetch, Notice } from "@/components/shop-admin/common";
import { PillButton } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { SelectField, TextField } from "@/components/ui/Field";
import { RESULTS_PER_PAGE } from "@/lib/marketplace/core";
import { CATEGORIES, categoryLabel, CITIES, cityLabel } from "@/lib/marketplace/places";
import { formatNaira } from "@/lib/shop/money";

type Result = {
  kind: "product" | "service" | "business"; siteId: string; business: string; city: string; category: string;
  title: string; priceKobo: number | null; fromPrice: boolean; image: string | null; url: string;
};
type Search = { q: string; city: string; category: string; page: number };
type Reply = { results: Result[]; total: number; city: string | null };

/** The shopper's search, as the team tries it. Its links are plain ones, so trying it never counts as shopper traffic. */
export function MarketplaceSearch() {
  const [q, setQ] = useState("");
  const [city, setCity] = useState("");
  const [category, setCategory] = useState("");
  const [shown, setShown] = useState<{ search: Search; reply: Reply } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const latest = useRef(0);

  async function run(search: Search) {
    const id = ++latest.current;
    setBusy(true);
    setError(null);
    const params = new URLSearchParams({ q: search.q, city: search.city, category: search.category, page: String(search.page) });
    const r = await apiFetch<Reply>(`/api/admin/marketplace/search?${params}`).catch(() => null);
    if (id !== latest.current) return; // a newer search is on its way
    if (r?.ok) setShown({ search, reply: r.data });
    else setError(r?.data.error ?? "Could not reach the server. Please try again.");
    setBusy(false);
  }

  const reply = shown?.reply;
  const search = shown?.search;
  return (
    <div className="space-y-5">
      <Card>
        <form className="grid gap-4 sm:grid-cols-[2fr_1fr_1fr]" onSubmit={(e) => { e.preventDefault(); void run({ q, city, category, page: 0 }); }}>
          <TextField label="What are you looking for?" type="search" maxLength={100} placeholder="e.g. wedding cakes in Ibadan" value={q} onChange={(e) => setQ(e.target.value)} />
          <SelectField label="City" value={city} onChange={(e) => setCity(e.target.value)}>
            <option value="">Any city</option>
            {CITIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
          </SelectField>
          <SelectField label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">Any category</option>
            {CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
          </SelectField>
          <div className="sm:col-span-3"><PillButton type="submit" loading={busy}>Search</PillButton></div>
        </form>
      </Card>
      {error ? <Notice kind="error">{error}</Notice> : null}
      {reply && search ? (
        <p role="status" className="text-sm text-koi-ink/75">
          {reply.total === 0 ? "Nothing found" : `${reply.total.toLocaleString("en-NG")} ${reply.total === 1 ? "result" : "results"}`}
          {reply.city ? ` in ${cityLabel(reply.city)}` : ""}. Only sellers you&apos;ve approved appear.
        </p>
      ) : null}
      {reply?.results.length ? (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {reply.results.map((r, i) => (
            <li key={`${r.siteId} ${r.kind} ${r.title} ${i}`}>
              <a href={r.url} target="_blank" rel="noopener noreferrer" className="block h-full overflow-hidden rounded-3xl bg-white ring-1 ring-koi-ink/10 transition hover:ring-koi-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-koi-orange">
                {r.image ? (
                  // Client photos live on many hosts, so next/image can't be set up for them.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={r.image} alt="" loading="lazy" className="aspect-[4/3] w-full bg-koi-paper object-cover" />
                ) : null}
                <span className="block p-4 text-sm">
                  <span className="block font-semibold text-koi-ink">{r.title}</span>
                  {r.priceKobo !== null ? <span className="mt-0.5 block text-koi-ink">{r.fromPrice ? "From " : ""}{formatNaira(r.priceKobo)}</span> : null}
                  <span className="mt-2 block text-koi-ink/60">
                    {r.kind === "business" ? categoryLabel(r.category) : r.business} · {cityLabel(r.city)}
                  </span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      {reply && search && (search.page > 0 || (search.page + 1) * RESULTS_PER_PAGE < reply.total) ? (
        <nav aria-label="Result pages" className="flex items-center gap-3 text-sm">
          <PillButton size="sm" variant="quiet" disabled={busy || search.page === 0} onClick={() => run({ ...search, page: search.page - 1 })}>Previous</PillButton>
          <span>Page {search.page + 1}</span>
          <PillButton size="sm" variant="quiet" disabled={busy || (search.page + 1) * RESULTS_PER_PAGE >= reply.total} onClick={() => run({ ...search, page: search.page + 1 })}>Next</PillButton>
        </nav>
      ) : null}
    </div>
  );
}
