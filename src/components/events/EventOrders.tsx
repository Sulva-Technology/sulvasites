"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { btnGhostCls, cardCls, errMsg, inputCls, Notice, type ShopAdminProps } from "@/components/shop-admin/common";
import { ChannelBadge, customerLabel, OrderFlags, StatusBadge, type OrderRow } from "@/components/shop-admin/OrderInbox";
import ShopAdminTabs from "@/components/shop-admin/ShopAdminTabs";
import { formatNaira } from "@/lib/booking/core";
import { getAuthenticatedClient } from "@/lib/supabase/browser";

type Row = OrderRow & { customer_phone: string; order_items: Array<{ name: string; variant_label: string | null; quantity: number }> };
const LIMIT = 50;

/** Ticket orders only. Product orders of the same website stay under Shop. */
export default function EventOrders(props: ShopAdminProps) {
  const { siteId, basePath } = props;
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("open");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const asked = useRef(0);

  const load = useCallback(async () => {
    const id = ++asked.current;
    try {
      const db = await getAuthenticatedClient();
      let query = db.from("orders")
        .select("id, reference, status, customer_name, customer_email, customer_phone, total_kobo, paid_at, stock_issue, amount_mismatch, paid_after_cancel, channel, created_at, order_items!inner(name, variant_label, quantity, event_id)")
        .eq("site_id", siteId).not("order_items.event_id", "is", null)
        .order("created_at", { ascending: false }).range(page * LIMIT, page * LIMIT + LIMIT);
      // Someone who left the payment page is noise, but a WhatsApp buyer is waiting for an answer.
      if (filter === "open") query = query.or("status.in.(paid,fulfilled),and(status.eq.pending,channel.eq.whatsapp),paid_after_cancel.eq.true");
      else if (filter === "waiting") query = query.eq("status", "pending").eq("channel", "whatsapp");
      else if (filter !== "all") query = query.eq("status", filter);
      // Characters with a meaning in the filter would break it.
      const words = q.replace(/[^\p{L}\p{N}@+\-. ]/gu, "").trim();
      if (words) query = query.or(["customer_name", "customer_email", "customer_phone", "reference"].map((c) => `${c}.ilike."%${words}%"`).join(","));
      const { data, error: failed } = await query;
      if (id !== asked.current) return;
      if (failed) throw failed;
      setError("");
      setRows(data as unknown as Row[]);
    } catch (e) {
      if (id === asked.current) setError(/42703|PGRST200/.test(String((e as { code?: string } | null)?.code)) ? "Events aren't switched on for your website yet. Ask Sulva Sites to turn them on." : errMsg(e));
    }
  }, [siteId, filter, q, page]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 200);
    return () => clearTimeout(timer);
  }, [load]);

  const shown = rows?.slice(0, LIMIT) ?? [];
  return (
    <div>
      <h1 className="mb-4 text-xl font-semibold tracking-tight text-koi-ink">Events</h1>
      <ShopAdminTabs {...props} active="orders" />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <label className="min-w-[12rem] flex-1 text-sm font-medium text-koi-ink/80">Search
          <input className={inputCls} type="search" value={q} placeholder="Name, phone, email or reference" onChange={(e) => { setPage(0); setQ(e.target.value); }} />
        </label>
        <label className="text-sm font-medium text-koi-ink/80">Show
          <select className={inputCls} value={filter} onChange={(e) => { setPage(0); setFilter(e.target.value); }}>
            <option value="open">Paid or waiting</option>
            <option value="waiting">Waiting for you to confirm</option>
            <option value="refunded">Refunded</option>
            <option value="cancelled">Cancelled</option>
            <option value="all">All, with unpaid</option>
          </select>
        </label>
      </div>
      {error ? <div className="mb-3"><Notice kind="error">{error}</Notice></div> : null}
      <section className={cardCls}>
        {rows === null ? <p className="text-sm text-koi-ink/60">{error ? "" : "Loading…"}</p>
          : shown.length === 0 ? <p className="text-sm text-koi-ink/60">No orders to show.</p> : (
            <ul className="divide-y divide-koi-ink/10">
              {shown.map((o) => (
                <li key={o.id}>
                  <Link href={`${basePath}/orders/${o.id}`} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm hover:bg-koi-ink/[.02]">
                    <span className="min-w-0">
                      <span className="block break-words font-medium text-koi-ink">{customerLabel(o)}{o.customer_phone ? ` · ${o.customer_phone}` : ""}</span>
                      <span className="block break-words text-koi-ink/60">{o.order_items[0]?.name}: {o.order_items.map((i) => `${i.quantity} × ${i.variant_label ?? i.name}`).join(", ")}</span>
                      <span className="block text-koi-ink/60">{Number(o.total_kobo) ? formatNaira(Number(o.total_kobo)) : "Free"} · {o.reference} · {new Date(o.created_at).toLocaleDateString("en-NG")}</span>
                    </span>
                    <span className="flex flex-wrap gap-1"><ChannelBadge o={o} /><StatusBadge status={o.status} /><OrderFlags o={o} /></span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        {page > 0 || (rows?.length ?? 0) > LIMIT ? (
          <nav aria-label="Order pages" className="mt-3 flex items-center gap-3 text-sm">
            <button type="button" className={btnGhostCls} disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
            <span>Page {page + 1}</span>
            <button type="button" className={btnGhostCls} disabled={(rows?.length ?? 0) <= LIMIT} onClick={() => setPage(page + 1)}>Next</button>
          </nav>
        ) : null}
      </section>
    </div>
  );
}
