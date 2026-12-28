"use client";

import { useEffect, useState } from "react";

import { apiFetch, btnGhostCls, cardCls, Notice } from "@/components/shop-admin/common";
import { useShellHero } from "@/components/ui/AppShell";
import { PageHero } from "@/components/ui/PageHero";

type Unmet = {
  id: number; channel: "dashboard" | "whatsapp"; reason: "cannot" | "refused" | "no_answer" | "error";
  request: string; reply: string; created_at: string; sites: { name: string | null; slug: string | null } | null;
};
type Week = { ready: boolean; requests: Unmet[]; total: number; from?: string; to?: string };

const REASONS: Record<Unmet["reason"], string> = {
  cannot: "It said it can't do this",
  refused: "Its suggestion was turned down by our checks",
  no_answer: "It did not understand",
  error: "It broke or timed out",
};
const ORDER: Unmet["reason"][] = ["cannot", "refused", "no_answer", "error"];

export default function AdminRequestsPage() {
  const [week, setWeek] = useState(0);
  const [data, setData] = useState<Week | null>(null);
  const [error, setError] = useState<string | null>(null);

  useShellHero(<PageHero title="What Ask AI" accent="couldn't do" subtitle="Owners' own words, week by week. The next thing to build is usually in here." />);

  useEffect(() => {
    let cancelled = false;
    void apiFetch<Week>(`/api/admin/requests?week=${week}`).then((r) => {
      if (cancelled) return;
      if (!r.ok) setError(r.data.error ?? "Could not load the list.");
      else {
        setError(null);
        setData(r.data);
      }
    });
    return () => { cancelled = true; };
  }, [week]);

  function show(next: number) {
    setData(null);
    setWeek(next);
  }

  const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "");
  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <nav aria-label="Weeks" className="flex flex-wrap items-center gap-3 text-sm">
        <button type="button" className={btnGhostCls} disabled={week >= 25 || !data} onClick={() => show(week + 1)}>Week before</button>
        <span aria-live="polite" className="text-white">{week === 0 ? "Last 7 days" : `${day(data?.from)} to ${day(data?.to)}`}{data?.ready ? ` · ${data.total} ${data.total === 1 ? "request" : "requests"}` : ""}</span>
        <button type="button" className={btnGhostCls} disabled={week === 0 || !data} onClick={() => show(week - 1)}>Week after</button>
      </nav>
      {error ? <Notice kind="error">{error}</Notice> : null}
      {!data && !error ? <p className="text-sm">Loading…</p> : null}
      {data && !data.ready ? <Notice kind="error">Nothing is being kept yet. Run migration 049_ai_unmet_requests.sql in Supabase and this list starts filling.</Notice> : null}
      {data?.ready && !data.requests.length ? <p className="text-sm">Nothing this week. Every request got a change, an answer or a question back.</p> : null}
      {data && data.total > data.requests.length ? <p className="text-sm">Showing the newest {data.requests.length}.</p> : null}
      {ORDER.map((reason) => {
        const rows = data?.requests.filter((r) => r.reason === reason) ?? [];
        return rows.length ? (
          <section key={reason} className={cardCls}>
            <h2 className="font-medium">{REASONS[reason]} <span className="text-sm text-koi-ink/60">· {rows.length}</span></h2>
            <ul className="mt-2 divide-y divide-koi-ink/10">
              {rows.map((r) => (
                <li key={r.id} className="py-3 text-sm">
                  <p className="break-words font-medium">&ldquo;{r.request}&rdquo;</p>
                  {r.reply ? <p className="mt-1 break-words text-koi-ink/70">It answered: {r.reply}</p> : null}
                  <p className="mt-1 text-xs text-koi-ink/60">
                    {r.sites?.name ?? r.sites?.slug ?? "A site"} · {r.channel === "whatsapp" ? "WhatsApp" : "Dashboard"} · {new Date(r.created_at).toLocaleString()}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        ) : null;
      })}
    </div>
  );
}
