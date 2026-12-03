type ProviderRefund = { id?: unknown; transaction?: unknown; status?: unknown; currency?: unknown; amount?: unknown };
type ProviderTransaction = { id?: unknown; reference?: unknown; domain?: unknown };

export function checkCardRefund(refund: ProviderRefund, transaction: ProviderTransaction, order: {
  refundId: string; reference: string; totalKobo: number; liveOnly: boolean;
}): string | null {
  if (String(refund.id) !== order.refundId || !Number.isSafeInteger(transaction.id)
      || refund.transaction !== transaction.id || transaction.reference !== order.reference
      || (order.liveOnly && transaction.domain !== "live")) {
    return "That refund does not belong to this order.";
  }
  if (refund.currency !== "NGN" || !Number.isSafeInteger(refund.amount) || refund.amount !== order.totalKobo) {
    return "This refund does not match the full order total. Partial refunds need separate reconciliation.";
  }
  if (refund.status !== "processed") return "Paystack has not finished processing this refund. Try again after it is processed.";
  return null;
}
