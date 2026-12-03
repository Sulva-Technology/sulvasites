"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { formatNaira } from "@/lib/shop/money";
import { ORDER_STATUS_LABEL, type OrderStatus } from "@/lib/shop/orderStatus";
import { getAuthenticatedClient } from "@/lib/supabase/browser";
import { Badge, btnGhostCls, cardCls, errMsg, inputCls, Notice, type ShopAdminProps } from "./common";
import ShopAdminTabs from "./ShopAdminTabs";

export type OrderRow = {
  id: string;
  reference: string;
  status: OrderStatus;
  customer_name: string;
  customer_email: string;
  total_kobo: number;
  paid_at: string | null;
  stock_issue: boolean;
  amount_mismatch: boolean;
  paid_after_cancel: boolean;
  /** Missing until migration 015 has run; treat as "paystack". */
  channel?: "paystack" | "whatsapp";
  created_at: string;
};

const DAY_MS = 24 * 60 * 60 * 1000;
// WhatsApp orders can take a while to settle in the chat, so they stay visible longer.
const WHATSAPP_WAIT_MS = 7 * DAY_MS;

export const isWhatsAppOrder = (o: Pick<OrderRow, "channel">) => o.channel === "whatsapp";

/** Name to show for an order; WhatsApp orders may have no details (the chat identifies the shopper). */
export function customerLabel(o: Pick<OrderRow, "customer_name" | "channel">): string {
  return o.customer_name || (isWhatsAppOrder(o) ? "WhatsApp customer" : "—");
}
const LIMIT = 50;

export function OrderFlags({ o }: { o: Pick<OrderRow, "stock_issue" | "amount_mismatch" | "paid_after_cancel" | "status"> }) {
  return (
    <>
      {o.paid_after_cancel && o.status !== "refunded" ? <Badge tone="red">Paid after cancel – refund required</Badge> : null}
      {o.stock_issue ? <Badge tone="amber">Stock issue</Badge> : null}
      {o.amount_mismatch ? <Badge tone="red">Amount mismatch</Badge> : null}
    </>
  );
}

export function StatusBadge({ status }: { status: OrderStatus }) {
  const tone = status === "paid" ? "green" : status === "fulfilled" ? "blue" : status === "pending" ? "gray" : "amber";
  return <Badge tone={tone}>{ORDER_STATUS_LABEL[status]}</Badge>;
}

export function ChannelBadge({ o }: { o: Pick<OrderRow, "channel"> }) {
  return isWhatsAppOrder(o) ? <Badge tone="green">WhatsApp</Badge> : null;
}

export default function OrderInbox(props: ShopAdminProps) {
  const { siteId, basePath } = props;
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [filter, setFilter] = useState<"active" | "all" | "whatsapp" | "attention" | OrderStatus>("active");
  const [q, setQ] = useState("");

  const [page, setPage] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [attention, setAttention] = useState<number | null>(null);
  const [waitingOnWhatsApp, setWaitingOnWhatsApp] = useState<number | null>(null);
  const loadId = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++loadId.current;
    setLoaded(false);
    setErr(null);
    try {
      const db = await getAuthenticatedClient();
      const [result, flagged, waiting] = await Promise.all([
        db.rpc("shop_order_page", { p_site: siteId, p_filter: filter, p_search: q, p_offset: page * LIMIT, p_limit: LIMIT + 1 }),
        db.from("orders").select("id", { count: "exact", head: true }).eq("site_id", siteId)
          .or("and(paid_after_cancel.eq.true,status.neq.refunded),stock_issue.eq.true,amount_mismatch.eq.true"),
        db.from("orders").select("id", { count: "exact", head: true }).eq("site_id", siteId)
          .eq("channel", "whatsapp").eq("status", "pending")
          .gte("created_at", new Date(Date.now() - WHATSAPP_WAIT_MS).toISOString()),
      ]);
      if (requestId !== loadId.current) return;
      if (result.error) throw result.error;
      const rows = (result.data ?? []) as OrderRow[];
      setHasNext(rows.length > LIMIT);
      setOrders(rows.slice(0, LIMIT).map((order) => ({ ...order, total_kobo: Number(order.total_kobo) })));
      setAttention(flagged.count);
      setWaitingOnWhatsApp(waiting.count);
    } catch (error) {
      if (requestId === loadId.current) setErr(errMsg(error));
    } finally {
      if (requestId === loadId.current) setLoaded(true);
    }
  }, [siteId, filter, q, page]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 200);
    return () => { clearTimeout(timer); loadId.current++; };
  }, [load]);

  const rows = orders;

  return (
    <div>
      <h1 className="mb-4 text-xl font-semibold tracking-tight text-koi-ink">Shop</h1>
      <ShopAdminTabs {...props} active="orders" />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <label className="min-w-[12rem] flex-1 text-sm font-medium text-koi-ink/80">
          Search
          <input aria-label="Search orders" className={inputCls} value={q} placeholder="Reference, name or email" onChange={(e) => { setPage(0); setQ(e.target.value); }} />
        </label>
        <label className="text-sm font-medium text-koi-ink/80">
          Status
          <select className={inputCls} value={filter} onChange={(e) => { setPage(0); setFilter(e.target.value as typeof filter); }}>
            <option value="active">Active (hides old unpaid)</option>
            <option value="all">All</option>
            <option value="attention">Needs attention</option>
            <option value="whatsapp">WhatsApp orders</option>
            <option value="paid">Paid</option>
            <option value="fulfilled">Fulfilled</option>
            <option value="pending">Awaiting payment</option>
            <option value="cancelled">Cancelled</option>
            <option value="refunded">Refunded</option>
          </select>
        </label>
        <button type="button" className={btnGhostCls} onClick={() => void load()}>
          Refresh
        </button>
      </div>
      {attention !== null && attention > 0 ? (
        <div className="mb-3">
          <Notice kind="warn">{attention} order(s) need attention across all pages. Use the Needs attention filter to review them.</Notice>
        </div>
      ) : null}
      {waitingOnWhatsApp !== null && waitingOnWhatsApp > 0 ? (
        <div className="mb-3">
          <Notice kind="info">
            {waitingOnWhatsApp} WhatsApp order{waitingOnWhatsApp === 1 ? "" : "s"} waiting. Open one and click &quot;Mark completed&quot; once the
            customer has paid you, so the sale is recorded and stock is updated.
          </Notice>
        </div>
      ) : null}
      {err ? (
        <div className="mb-3">
          <Notice kind="error">{err}</Notice>
        </div>
      ) : null}
      <section className={cardCls}>
        {!loaded ? (
          <div className="text-sm text-koi-ink/60">Loading…</div>
        ) : rows.length === 0 ? (
          <div className="text-sm text-koi-ink/60">No orders to show.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <thead className="text-xs uppercase text-koi-ink/55">
                <tr>
                  <th className="py-1 pr-3">Order</th>
                  <th className="py-1 pr-3">Customer</th>
                  <th className="py-1 pr-3">Total</th>
                  <th className="py-1 pr-3">Status</th>
                  <th className="py-1">Date</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((o) => (
                  <tr key={o.id} className="border-t border-koi-ink/5 align-top">
                    <td className="py-2 pr-3">
                      <Link href={`${basePath}/orders/${o.id}`} className="font-mono text-xs font-medium text-blue-800 hover:underline">
                        {o.reference}
                      </Link>
                    </td>
                    <td className="py-2 pr-3">
                      <div className="text-koi-ink">{customerLabel(o)}</div>
                      <div className="text-xs text-koi-ink/55">{o.customer_email}</div>
                    </td>
                    <td className="py-2 pr-3 font-medium text-koi-ink">{formatNaira(o.total_kobo)}</td>
                    <td className="py-2 pr-3">
                      <div className="flex flex-wrap gap-1">
                        <ChannelBadge o={o} />
                        <StatusBadge status={o.status} />
                        <OrderFlags o={o} />
                      </div>
                    </td>
                    <td className="py-2 text-xs text-koi-ink/55">{new Date(o.created_at).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {page > 0 || hasNext ? (
          <nav aria-label="Order pages" className="mt-3 flex items-center gap-3 text-sm">
            <button type="button" className={btnGhostCls} disabled={!loaded || page === 0} onClick={() => setPage((value) => value - 1)}>Previous</button>
            <span>Page {page + 1}</span>
            <button type="button" className={btnGhostCls} disabled={!loaded || !hasNext} onClick={() => setPage((value) => value + 1)}>Next</button>
          </nav>
        ) : null}
      </section>
    </div>
  );
}
