"use client";

import type { ShopView } from "@/lib/shop/types";
import { findProductBySlug } from "@/templates/template7/shop/helpers";
import { useT11 } from "../ctx";
import BagPage from "./BagPage";
import CheckoutPage from "./CheckoutPage";
import OrderPage from "./OrderPage";
import TicketList from "./TicketList";
import TicketPage from "./TicketPage";

/** Renders the ticket view the route asked for (events, series, event, bag, checkout, confirmation). */
export default function TicketViews({ view }: { view: ShopView }) {
  const { shop } = useT11();
  if (!shop) return null;
  switch (view.kind) {
    case "list":
      return <TicketList />;
    case "category":
      return <TicketList categorySlug={view.slug} />;
    case "product": {
      const product = findProductBySlug(shop, view.slug);
      return product ? <TicketPage key={product.id} product={product} /> : null;
    }
    case "cart":
      return <BagPage />;
    case "checkout":
      return <CheckoutPage />;
    case "order":
      return <OrderPage key={view.reference} reference={view.reference} />;
  }
}
