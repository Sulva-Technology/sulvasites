"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { formatNaira } from "@/lib/shop/money";
import { allowedTransitions, ORDER_STATUS_LABEL, type OrderStatus } from "@/lib/shop/orderStatus";
import { getAuthenticatedClient } from "@/lib/supabase/browser";
import { apiFetch, btnCls, btnDangerCls, cardCls, errMsg, inputCls, Notice, type ShopAdminProps } from "./common";
import { ChannelBadge, customerLabel, isWhatsAppOrder, OrderFlags, StatusBadge } from "./OrderInbox";
import RefundControl from "./RefundControl";
import ShopAdminTabs from "./ShopAdminTabs";

type Order = {
  id: string;
  reference: string;
  status: OrderStatus;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  delivery_method: "delivery" | "pickup";
  delivery_address: string | null;
  notes: string | null;
  subtotal_kobo: number;
  delivery_kobo: number;
  total_kobo: number;
  payment_mode: string | null;
  paystack_reference: string | null;
  refund_reference: string | null;
  paid_at: string | null;
  stock_issue: boolean;
  amount_mismatch: boolean;
  paid_after_cancel: boolean;
  channel?: "paystack" | "whatsapp";
  created_at: string;
};
type Item = {
  id: string;
  name: string;
  variant_label: string | null;
  unit_price_kobo: number;
  quantity: number;
  line_total_kobo: number;
};

const ACTION_LABEL: Partial<Record<OrderStatus, string>> = {
  fulfilled: "Mark fulfilled",
  cancelled: "Cancel order",
  refunded: "Mark refunded",
};

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[8rem_1fr] gap-2 py-1 text-sm">
      <dt className="text-koi-ink/55">{label}</dt>
      <dd className="min-w-0 break-words text-koi-ink">{children}</dd>
    </div>
  );
}

export default function OrderDetail(props: ShopAdminProps & { orderId: string }) {
  const { siteId, basePath, orderId, role } = props;
  const events = props.section === "events";
  const [order, setOrder] = useState<Order | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [refundId, setRefundId] = useState("");

  const load = useCallback(async () => {
    try {
      const db = await getAuthenticatedClient();
      const [o, it] = await Promise.all([
        db.from("orders").select("*").eq("id", orderId).eq("site_id", siteId).maybeSingle(),
        db.from("order_items").select("id, name, variant_label, unit_price_kobo, quantity, line_total_kobo").eq("order_id", orderId).eq("site_id", siteId),
      ]);
      if (o.error) throw o.error;
      if (it.error) throw it.error;
      if (!o.data) {
        setErr("Order not found.");
      } else {
        const d = o.data as Order;
        setOrder({ ...d, subtotal_kobo: Number(d.subtotal_kobo), delivery_kobo: Number(d.delivery_kobo), total_kobo: Number(d.total_kobo) });
      }
      setItems(
        ((it.data ?? []) as Item[]).map((x) => ({
          ...x,
          unit_price_kobo: Number(x.unit_price_kobo),
          line_total_kobo: Number(x.line_total_kobo),
        })),
      );
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setLoaded(true);
    }
  }, [siteId, orderId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function setStatus(next: OrderStatus) {
    if (!order) return;
    const warn =
      next === "cancelled"
        ? events ? "Cancel this order? Its tickets go back on sale." : "Cancel this order? Stock is not restored automatically."
        : next === "refunded"
          ? "Mark this WhatsApp order refunded? Return the money to the customer first."
          : null;
    if (warn && !window.confirm(warn)) return;
    setBusy(true);
    setErr(null);
    setOk(null);
    try {
      // The user's own session client: RLS and the order status guard decide what is allowed.
      const db = await getAuthenticatedClient();
      const { data, error } = await db.from("orders").update({ status: next }).eq("id", order.id).eq("site_id", siteId).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("The order could not be updated.");
      setOk(`Order marked ${ORDER_STATUS_LABEL[next].toLowerCase()}.`);
      await load();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  async function verifyRefund() {
    if (!order || !refundId.trim()) return;
    setBusy(true);
    setErr(null);
    setOk(null);
    try {
      const response = await apiFetch(`/api/sites/${siteId}/shop/orders/${order.id}/refund`, {
        method: "POST", body: JSON.stringify({ refundId }),
      });
      if (!response.ok) throw new Error(response.data.error ?? "Could not verify the refund.");
      setOk("Paystack confirmed the full refund. The order has been updated.");
      setRefundId("");
      await load();
    } catch (error) {
      setErr(errMsg(error));
    } finally {
      setBusy(false);
    }
  }

  const onRefund = useCallback((r: { kind: "ok" | "error"; text: string; changed: boolean }) => {
    setErr(r.kind === "error" ? r.text : null);
    setOk(r.kind === "ok" ? r.text : null);
    if (r.changed) void load();
  }, [load]);

  // WhatsApp orders are paid in the chat, so a member confirms them here (complete_whatsapp_order,
  // migration 015). That marks the order paid and takes the items out of stock, like a Paystack payment.
  async function markCompleted() {
    if (!order) return;
    if (!window.confirm(`Mark ${order.reference} completed? Only do this once the customer has paid you. ${events ? "They get their tickets." : "Stock will be updated."}`)) return;
    setBusy(true);
    setErr(null);
    setOk(null);
    try {
      const db = await getAuthenticatedClient();
      const { data, error } = await db.rpc("complete_whatsapp_order", { p_order: order.id });
      if (error) throw error;
      if (data === "not_pending") throw new Error("This order is no longer open, so it can't be completed.");
      setOk(data === "already_completed" ? "This order was already completed." : "Order completed and recorded as paid.");
      await load();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  const whatsapp = order ? isWhatsAppOrder(order) : false;
  const canComplete = !!order && whatsapp && order.status === "pending";
  // Nothing is sent out for a ticket, so "fulfilled" means nothing here.
  const actions = order ? allowedTransitions(order, role).filter((a) => !events || a !== "fulfilled") : [];

  return (
    <div>
      <h1 className="mb-4 text-xl font-semibold tracking-tight text-koi-ink">{props.section === "events" ? "Events" : "Shop"}</h1>
      <ShopAdminTabs {...props} active="orders" />
      <div className="mb-3">
        <Link href={`${basePath}/orders`} className="text-sm text-koi-deep underline">
          Back to orders
        </Link>
      </div>
      {err ? (
        <div className="mb-3">
          <Notice kind="error">{err}</Notice>
        </div>
      ) : null}
      {ok ? (
        <div className="mb-3">
          <Notice kind="ok">{ok}</Notice>
        </div>
      ) : null}
      {!loaded ? (
        <div className="text-sm text-koi-ink/60">Loading…</div>
      ) : order ? (
        <div className="space-y-4">
          {order.paid_after_cancel && order.status !== "refunded" ? (
            <Notice kind="error">
              Paid after cancel – refund required. The customer paid {formatNaira(order.total_kobo)} for an order that was already
              cancelled. Refund them under Actions below.
            </Notice>
          ) : null}
          {order.amount_mismatch ? (
            <Notice kind="error">The amount Paystack reported does not match this order total, so it was not marked paid. Check the payment in Paystack before acting.</Notice>
          ) : null}
          {order.stock_issue ? (
            <Notice kind="warn">
              {events ? "More tickets were sold than there are, because this payment came in late. Make room for this guest, or refund them."
                : "Stock issue: some items did not have enough stock when this order was paid. Contact the customer or restock."}
            </Notice>
          ) : null}

          <section className={cardCls}>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <h2 className="font-mono text-sm font-semibold text-koi-ink">{order.reference}</h2>
              <ChannelBadge o={order} />
              <StatusBadge status={order.status} />
              <OrderFlags o={order} />
            </div>
            <dl>
              <Row label="Placed">{new Date(order.created_at).toLocaleString()}</Row>
              <Row label={whatsapp ? "Completed" : "Paid"}>
                {order.paid_at ? new Date(order.paid_at).toLocaleString() : whatsapp ? "Not yet" : "Not paid"}
              </Row>
              {order.total_kobo === 0 ? <Row label="Payment">Free</Row> : whatsapp ? (
                <Row label="Payment">On WhatsApp (outside Paystack)</Row>
              ) : (
                <>
                  <Row label="Paystack ref">{order.paystack_reference ?? "—"}</Row>
                  <Row label="Payment mode">{order.payment_mode === "own_keys" ? "Shop's own Paystack" : order.payment_mode === "platform" ? "Sulvatech Paystack" : "—"}</Row>
                </>
              )}
            </dl>
          </section>

          <section className={cardCls}>
            <h2 className="mb-2 text-sm font-semibold text-koi-ink">Customer</h2>
            <dl>
              <Row label="Name">{customerLabel(order)}</Row>
              <Row label="Email">{order.customer_email || "—"}</Row>
              <Row label="Phone">{order.customer_phone || (whatsapp ? "See the WhatsApp chat" : "—")}</Row>
              {events ? null : <Row label="Delivery">{order.delivery_method === "pickup" ? "Pickup" : "Delivery"}</Row>}
              {order.delivery_address ? <Row label="Address"><span className="whitespace-pre-wrap">{order.delivery_address}</span></Row> : null}
              {order.notes ? <Row label="Notes"><span className="whitespace-pre-wrap">{order.notes}</span></Row> : null}
            </dl>
          </section>

          <section className={cardCls}>
            <h2 className="mb-2 text-sm font-semibold text-koi-ink">{events ? "Tickets" : "Items"}</h2>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[28rem] text-left text-sm">
                <thead className="text-xs uppercase text-koi-ink/55">
                  <tr>
                    <th className="py-1 pr-3">Item</th>
                    <th className="py-1 pr-3">Price</th>
                    <th className="py-1 pr-3">Qty</th>
                    <th className="py-1 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((i) => (
                    <tr key={i.id} className="border-t border-koi-ink/5">
                      <td className="py-2 pr-3 text-koi-ink">
                        {i.name}
                        {i.variant_label ? <span className="text-koi-ink/55"> ({i.variant_label})</span> : null}
                      </td>
                      <td className="py-2 pr-3">{formatNaira(i.unit_price_kobo)}</td>
                      <td className="py-2 pr-3">{i.quantity}</td>
                      <td className="py-2 text-right">{formatNaira(i.line_total_kobo)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <dl className="mt-3 ml-auto max-w-xs text-sm">
              {events ? null : (
                <>
                  <div className="flex justify-between py-0.5"><dt className="text-koi-ink/55">Subtotal</dt><dd>{formatNaira(order.subtotal_kobo)}</dd></div>
                  <div className="flex justify-between py-0.5"><dt className="text-koi-ink/55">Delivery</dt><dd>{formatNaira(order.delivery_kobo)}</dd></div>
                </>
              )}
              <div className="flex justify-between border-t border-koi-ink/10 py-1 font-semibold text-koi-ink"><dt>Total</dt><dd>{formatNaira(order.total_kobo)}</dd></div>
            </dl>
          </section>

          <section className={cardCls}>
            <h2 className="mb-2 text-sm font-semibold text-koi-ink">Actions</h2>
            {canComplete ? (
              <p className="mb-3 text-sm text-koi-ink/70">
                The customer sent this order on WhatsApp. Once they have paid you, mark it completed to record the sale and {events ? "give them their tickets" : "update stock"}.
              </p>
            ) : null}
            {actions.length === 0 && !canComplete ? (
              <p className="text-sm text-koi-ink/60">No status changes are available for this order.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {canComplete ? (
                  <button type="button" className={btnCls} disabled={busy} onClick={() => void markCompleted()}>
                    Mark completed
                  </button>
                ) : null}
                {actions.filter((action) => action !== "refunded" || whatsapp).map((a) => (
                  <button
                    key={a}
                    type="button"
                    className={a === "cancelled" || a === "refunded" ? btnDangerCls : btnCls}
                    disabled={busy}
                    onClick={() => setStatus(a)}
                  >
                    {ACTION_LABEL[a] ?? ORDER_STATUS_LABEL[a]}
                  </button>
                ))}
              </div>
            )}
            {!whatsapp && order.total_kobo > 0 && actions.includes("refunded") ? (
              <div className="mt-3 space-y-3">
                <RefundControl
                  path={`/api/sites/${siteId}/shop/orders/${order.id}/refund`}
                  amountKobo={order.total_kobo}
                  started={!!order.refund_reference}
                  platform={order.payment_mode === "platform"}
                  role={role}
                  onResult={onRefund}
                />
                {order.refund_reference ? null : (
                  <details className="text-sm">
                    <summary className="cursor-pointer text-koi-ink/70">Already refunded it in Paystack?</summary>
                    <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); void verifyRefund(); }}>
                      <label>Paystack refund ID
                        <input className={inputCls} value={refundId} onChange={(event) => setRefundId(event.target.value)} inputMode="numeric" maxLength={15} required />
                      </label>
                      <button className={btnCls} type="submit" disabled={busy || !refundId.trim()}>Record refund</button>
                    </form>
                  </details>
                )}
              </div>
            ) : null}
            {order.status === "refunded" && order.refund_reference ? <p className="mt-2 text-sm">Paystack refund ID: {order.refund_reference}</p> : null}
            <p className="mt-3 text-xs text-koi-ink/55">
              {whatsapp
                ? "Refunds for WhatsApp orders are made directly with the customer; \"Mark refunded\" only records it here."
                : events ? "A refund returns the full amount, and the tickets stop working at the door." : "A refund returns the full amount. Stock is not added back automatically."}
              {role === "staff" ? " Only the shop owner can refund an order." : ""}
            </p>
          </section>
        </div>
      ) : null}
    </div>
  );
}
