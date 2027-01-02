/**
 * Full refunds through Paystack, shared by shop orders and booking deposits. Relative imports only
 * (unit-tested); the caller passes `request`, already bound to the right secret key.
 *
 * Paystack is the record of what was refunded: every attempt first looks for an existing refund of the
 * same payment, so a second click, a lost reply or a refund made in the Paystack dashboard is picked up
 * instead of paid twice.
 */
import { PaystackError } from "./paystack.server.ts";

export type PaystackCall = (path: string, body?: Record<string, unknown>) => Promise<unknown>;
/** The payment as we recorded it. */
export type RefundCharge = { reference: string; amountKobo: number; liveOnly: boolean };
/** started: Paystack has it. processed: the money has left. attention: Paystack needs the customer's bank details. */
export type RefundState = "started" | "processed" | "attention";
export type RefundResult = { ok: true; id: string; state: RefundState } | { ok: false; status: number; error: string };

type Row = Record<string, unknown>;
const PAGE = 100;
const MAX_PAGES = 5;

const record = (v: unknown): Row => (v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : {});
/** Paystack sends the payment as an id in lists and as an object when a refund is created. */
const paymentId = (r: Row): unknown => (typeof r.transaction === "object" ? record(r.transaction).id : r.transaction);
const failed = (r: Row) => r.status === "failed" || r.status === "reversed";

function stateOf(r: Row): RefundState {
  if (r.status === "processed") return "processed";
  return r.status === "needs-attention" ? "attention" : "started";
}

const no = (status: number, error: string): RefundResult => ({ ok: false, status, error });
export const REFUND_UNSURE = "Paystack didn't answer, so we can't tell if the refund started. Wait a minute, then press the button again. It won't refund twice.";

/** The payment's own Paystack id, once it is confirmed to be this exact payment. */
async function findPayment(call: PaystackCall, c: RefundCharge): Promise<{ id: number; paidAt: string | null } | RefundResult> {
  const tx = record(await call(`/transaction/verify/${encodeURIComponent(c.reference)}`));
  if (!Number.isSafeInteger(tx.id) || tx.reference !== c.reference || (c.liveOnly && tx.domain !== "live")) {
    return no(409, "Paystack doesn't have a matching payment for this.");
  }
  // "reversed" is how Paystack shows a payment that has already been refunded.
  if (tx.status !== "success" && tx.status !== "reversed") return no(409, "Paystack says this payment never went through, so there is nothing to refund.");
  if (tx.currency !== "NGN" || tx.amount !== c.amountKobo) return no(409, "The amount at Paystack is different from the one recorded here. Check it in Paystack.");
  return { id: tx.id as number, paidAt: typeof tx.paid_at === "string" ? tx.paid_at : null };
}

/** The refunds Paystack holds for one payment. Filtered here too, in case the filter in the request is ignored. */
async function refundsOf(call: PaystackCall, payment: { id: number; paidAt: string | null }): Promise<Row[]> {
  const from = payment.paidAt && Number.isFinite(Date.parse(payment.paidAt)) ? `&from=${encodeURIComponent(new Date(payment.paidAt).toISOString())}` : "";
  const mine: Row[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const rows = await call(`/refund?transaction=${payment.id}${from}&perPage=${PAGE}&page=${page}`);
    if (!Array.isArray(rows)) throw new PaystackError(502, "Unexpected refund list");
    mine.push(...rows.map(record).filter((r) => paymentId(r) === payment.id));
    if (rows.length < PAGE) return mine;
  }
  return mine;
}

/** What an existing refund means for us, or null when none of them counts. */
function existing(rows: Row[], c: RefundCharge): RefundResult | null {
  const live = rows.filter((r) => !failed(r));
  if (!live.length) return null;
  const full = live.find((r) => Number(r.amount) === c.amountKobo && r.currency === "NGN");
  if (!full) return no(409, "Part of this payment was already refunded in Paystack, so finish the rest there.");
  return { ok: true, id: String(full.id), state: stateOf(full) };
}

/** Where a refund stands. `null` when Paystack has none for this payment (or the only one failed). */
export async function checkRefund(call: PaystackCall, c: RefundCharge): Promise<RefundResult | null> {
  const payment = await findPayment(call, c);
  if ("ok" in payment) return payment;
  return existing(await refundsOf(call, payment), c);
}

/** Refunds the whole payment, unless Paystack already holds a refund for it. */
export async function startRefund(call: PaystackCall, c: RefundCharge, note: string): Promise<RefundResult> {
  const payment = await findPayment(call, c);
  if ("ok" in payment) return payment;
  const before = existing(await refundsOf(call, payment), c);
  if (before) return before;

  let made: Row;
  try {
    made = record(await call("/refund", { transaction: c.reference, amount: c.amountKobo, currency: "NGN", merchant_note: note.slice(0, 200) }));
  } catch (err) {
    if (err instanceof PaystackError && err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429) {
      return no(409, `Paystack refused the refund: ${err.message}`);
    }
    return no(502, REFUND_UNSURE);
  }
  if (made.id === undefined || made.id === null || paymentId(made) !== payment.id) return no(502, REFUND_UNSURE);
  if (failed(made)) return no(409, "Paystack could not make this refund. Check your Paystack balance, then try again.");
  return { ok: true, id: String(made.id), state: stateOf(made) };
}

/** The payment a refund webhook is about. Only used to look it up: the outcome is then read from Paystack. */
export function refundEventReference(event: { event?: unknown; data?: unknown } | null): string | null {
  if (typeof event?.event !== "string" || !event.event.startsWith("refund.")) return null;
  const data = record(event.data);
  const ref = data.transaction_reference ?? record(data.transaction).reference;
  return typeof ref === "string" && ref ? ref : null;
}

/** Shops on their own Paystack refund their own money. Payments through the platform account are released by a super admin. */
export function mayRefund(paymentMode: string | null, actor: { role: string; superAdmin: boolean }): "yes" | "ask" | "no" {
  if (actor.superAdmin) return "yes";
  if (actor.role !== "owner" && actor.role !== "admin") return "no";
  return paymentMode === "own_keys" ? "yes" : "ask";
}
