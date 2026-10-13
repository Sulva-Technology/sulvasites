// The weekly WhatsApp bot scorecard ("Know well the condition of your flocks"). Pure: turns raw counts
// into the numbers the team reviews each week. Relative imports only (Node test runner).

export type ScorecardCounts = {
  linkedOwners: number;
  inboundMessages: number;
  alertsSent: number;
  alertsDelivered: number;
  editsProposed: number;
  editsApproved: number;
  editsUndone: number;
  paidTemplates: number;
  /** Per-message cost of a business-initiated (utility) template, in naira. 0 = not configured. */
  templateCostNgn: number;
  whatsappSites: { total: number; paid: number };
  dashboardSites: { total: number; paid: number };
  openHandoffs: number;
};

export type Scorecard = {
  linkedOwners: number;
  messagesPerOwner: number | null;
  alertDeliveryRate: number | null;
  editSuccessRate: number | null;
  undoRate: number | null;
  costPerOwnerNgn: number | null;
  paidTemplates: number;
  trialToPaid: { whatsapp: number | null; dashboard: number | null };
  openHandoffs: number;
};

const ratio = (n: number, d: number): number | null => (d > 0 ? Math.round((n / d) * 1000) / 1000 : null);

/** Statuses that mean the owner is paying. */
export const PAID_STATUSES = ["active", "past_due", "cancelling"];

export function buildScorecard(c: ScorecardCounts): Scorecard {
  return {
    linkedOwners: c.linkedOwners,
    messagesPerOwner: c.linkedOwners > 0 ? Math.round((c.inboundMessages / c.linkedOwners) * 10) / 10 : null,
    alertDeliveryRate: ratio(c.alertsDelivered, c.alertsSent),
    editSuccessRate: ratio(c.editsApproved, c.editsProposed),
    undoRate: ratio(c.editsUndone, c.editsApproved),
    costPerOwnerNgn: c.templateCostNgn > 0 && c.linkedOwners > 0 ? Math.round((c.paidTemplates * c.templateCostNgn) / c.linkedOwners) : null,
    paidTemplates: c.paidTemplates,
    trialToPaid: { whatsapp: ratio(c.whatsappSites.paid, c.whatsappSites.total), dashboard: ratio(c.dashboardSites.paid, c.dashboardSites.total) },
    openHandoffs: c.openHandoffs,
  };
}

export function pct(v: number | null): string {
  return v === null ? "-" : `${Math.round(v * 100)}%`;
}
