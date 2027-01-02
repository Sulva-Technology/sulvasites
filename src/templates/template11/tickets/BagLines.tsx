"use client";

import Link from "next/link";

import { formatNaira } from "@/lib/shop/money";
import { productHref, variantLabelOf, type ResolvedLine } from "@/templates/template7/shop/helpers";
import { useT11 } from "../ctx";
import { IconMinus, IconPlus, IconTicket, IconTrash } from "../icons";
import { eventInfo } from "./eventInfo";

export type LineProblem = { reason: string; available?: number };

const REASONS: Record<string, string> = {
  unavailable: "No longer on sale",
  out_of_stock: "Sold out",
  sold_out: "Sold out",
  insufficient_stock: "Not enough tickets left",
  variant_required: "Choose your ticket again",
  invalid_quantity: "That number of tickets is not available",
};

function problemText(p: LineProblem): string {
  if (p.reason === "insufficient_stock" && typeof p.available === "number") {
    return p.available > 0 ? `Only ${p.available} left. Reduce the number of tickets.` : "Sold out";
  }
  return REASONS[p.reason] ?? "This ticket has a problem";
}

/** The bag's ticket lines: event, ticket type, date, quantity stepper, remove and line total. */
export default function BagLines({
  rows,
  onNavigate,
  serverProblems,
  readOnly = false,
}: {
  rows: ResolvedLine[];
  onNavigate?: () => void;
  serverProblems?: Record<number, LineProblem>;
  readOnly?: boolean;
}) {
  const { baseUrl, announce, cart } = useT11();

  return (
    <ul className="t11-tk-lines">
      {rows.map((r) => {
        const name = r.product?.name ?? "This event";
        const tier = variantLabelOf(r.variant);
        const when = r.product ? eventInfo(r.product.description).shortDate : null;
        const server = serverProblems?.[r.index];
        const problem: LineProblem | null = server ?? (r.problem ? { reason: r.problem } : null);
        const atMax = r.maxQty !== null && r.line.quantity >= r.maxQty;
        return (
          <li key={`${r.line.productId}-${r.line.variantId ?? "x"}`} className="t11-tk-line" data-problem={!!problem}>
            <span className="t11-tk-line-ico" aria-hidden="true">
              <IconTicket size={20} />
            </span>
            <div className="t11-tk-line-main">
              <p className="t11-tk-line-name">
                {r.product ? (
                  <Link href={productHref(baseUrl, r.product)} onClick={onNavigate}>
                    {name}
                  </Link>
                ) : (
                  name
                )}
              </p>
              <p className="t11-tk-line-meta">
                {[tier, when, r.problem !== "unavailable" ? `${formatNaira(r.unitKobo)} each` : null].filter(Boolean).join(" · ")}
              </p>
              {problem ? (
                <p className="t11-tk-line-problem" role="alert">
                  {problemText(problem)}
                </p>
              ) : null}
              {!readOnly ? (
                <div className="t11-tk-line-actions">
                  {r.problem !== "unavailable" && r.problem !== "sold_out" ? (
                    <div className="t11-tk-stepper" role="group" aria-label={`Number of ${name} tickets`}>
                      <button
                        type="button"
                        aria-label={`One fewer ${name} ticket`}
                        onClick={() => {
                          cart.adjustQuantity(r.line, -1);
                          announce(r.line.quantity <= 1 ? `${name} removed from your tickets` : `${name}: ${r.line.quantity - 1} tickets`);
                        }}
                      >
                        <IconMinus size={14} />
                      </button>
                      <span aria-live="polite" aria-atomic="true">
                        {r.line.quantity}
                      </span>
                      <button
                        type="button"
                        aria-label={`One more ${name} ticket`}
                        disabled={atMax}
                        onClick={() => {
                          cart.adjustQuantity(r.line, 1);
                          announce(`${name}: ${r.line.quantity + 1} tickets`);
                        }}
                      >
                        <IconPlus size={14} />
                      </button>
                    </div>
                  ) : null}
                  <button
                    type="button"
                    className="t11-tk-remove"
                    aria-label={`Remove ${name} tickets`}
                    onClick={() => {
                      cart.remove(r.line);
                      announce(`${name} removed from your tickets`);
                    }}
                  >
                    <IconTrash size={15} /> Remove
                  </button>
                </div>
              ) : (
                <p className="t11-tk-line-meta">
                  {r.line.quantity} {r.line.quantity === 1 ? "ticket" : "tickets"}
                </p>
              )}
            </div>
            <p className="t11-tk-line-total">{r.problem === "unavailable" ? "" : formatNaira(r.totalKobo)}</p>
          </li>
        );
      })}
    </ul>
  );
}
