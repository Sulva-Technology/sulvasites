"use client";

import Link from "next/link";

import { formatNaira } from "@/lib/shop/money";
import { useGlass } from "../ctx";
import Img from "../parts/Img";
import { productHref, variantLabelOf, type ResolvedLine } from "./helpers";
import Stepper from "./Stepper";
import { wordsFor } from "./useBag";

export type LineProblem = { reason: string; available?: number };

const REASONS: Record<string, string> = {
  unavailable: "No longer available",
  out_of_stock: "Sold out",
  sold_out: "Sold out",
  insufficient_stock: "Not enough in stock",
  variant_required: "Choose the options again",
  invalid_quantity: "Quantity not available",
};

function problemText(p: LineProblem): string {
  if (p.reason === "insufficient_stock" && typeof p.available === "number") {
    return p.available > 0 ? `Only ${p.available} left. Reduce the quantity.` : "Sold out";
  }
  return REASONS[p.reason] ?? "This item has a problem";
}

/** What is in the cart: photo, name, options, any engraving or card message, quantity and total. */
export default function CartLines({ rows, onNavigate, serverProblems, readOnly = false }: {
  rows: ResolvedLine[];
  /** Called when a product link is followed (the drawer closes itself). */
  onNavigate?: () => void;
  /** Problems checkout reported, keyed by line index. */
  serverProblems?: Record<number, LineProblem>;
  readOnly?: boolean;
}) {
  const { baseUrl, announce, cart, personal, design } = useGlass();
  const word = design.words.cart;

  return (
    <ul className="gx-lines">
      {rows.map((r) => {
        const name = r.product?.name ?? "This item";
        const photo = r.product?.images[0];
        const label = variantLabelOf(r.variant);
        const server = serverProblems?.[r.index];
        const problem: LineProblem | null = server ?? (r.problem ? { reason: r.problem } : null);
        const words = r.product ? wordsFor(personal.list, r.line) : [];
        const gone = () => {
          words.forEach((w) => personal.set({ ...w, text: "" }));
          announce(`${name} removed from your ${word}`);
        };
        return (
          <li key={`${r.line.productId}-${r.line.variantId ?? "x"}`} className="gx-line">
            <span className="gx-thumb">{photo ? <Img src={photo.url} /> : null}</span>
            <div>
              <p className="gx-line-name">
                {r.product ? (
                  <Link href={productHref(baseUrl, r.product)} onClick={onNavigate}>
                    {name}
                  </Link>
                ) : (
                  name
                )}
              </p>
              {label ? <p>{label}</p> : null}
              {words.map((w) => (
                <p key={w.label}>
                  {w.label[0]!.toUpperCase() + w.label.slice(1)}: “{w.text}”
                </p>
              ))}
              {readOnly ? <p>Quantity {r.line.quantity}</p> : null}
              {problem ? (
                <p className="gx-err" role="alert">
                  {problemText(problem)}
                </p>
              ) : null}
            </div>
            <p className="gx-line-total">{r.problem === "unavailable" ? "" : formatNaira(r.totalKobo)}</p>
            {readOnly ? null : (
              <div className="gx-line-acts">
                {r.problem ? null : (
                  <Stepper
                    label={`Quantity of ${name}`}
                    value={r.line.quantity}
                    moreDisabled={r.maxQty !== null && r.line.quantity >= r.maxQty}
                    onLess={() => {
                      cart.adjustQuantity(r.line, -1);
                      if (r.line.quantity <= 1) gone();
                      else announce(`Quantity of ${name}: ${r.line.quantity - 1}`);
                    }}
                    onMore={() => {
                      cart.adjustQuantity(r.line, 1);
                      announce(`Quantity of ${name}: ${r.line.quantity + 1}`);
                    }}
                  />
                )}
                <button
                  type="button"
                  className="gx-textbtn"
                  aria-label={`Remove ${name}`}
                  onClick={() => {
                    cart.remove(r.line);
                    gone();
                  }}
                >
                  Remove
                </button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
