/** Public storefront data shapes shared by the loader, the routes and shop-capable templates. */
import type { CheckoutMode } from "./checkoutMode.ts";
import type { DeliveryZone } from "./deliveryZones.ts";

export type ShopImage = { url: string; alt: string };

export type ShopVariant = {
  id: string;
  options: Record<string, string>;
  /** null = use the product price. */
  priceKobo: number | null;
  /** null = untracked (always available). */
  stock: number | null;
  sku: string | null;
  position: number;
};

export type ShopProduct = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  images: ShopImage[];
  priceKobo: number;
  compareAtKobo: number | null;
  categoryId: string | null;
  featured: boolean;
  position: number;
  variants: ShopVariant[];
};

export type ShopCategory = { id: string; slug: string; name: string; position: number };

export type ShopSettings = {
  deliveryFeeKobo: number;
  deliveryZones?: DeliveryZone[];
  pickupEnabled: boolean;
  pickupNote: string | null;
  /** How customers buy: Paystack, WhatsApp, or both (migration 018). */
  checkoutMode: CheckoutMode;
  /** Number WhatsApp orders go to; null = the site's contact WhatsApp. */
  whatsappNumber: string | null;
};

export type ShopData = {
  siteId: string;
  currency: "NGN";
  settings: ShopSettings;
  categories: ShopCategory[];
  products: ShopProduct[];
};

export type ShopView =
  | { kind: "list" }
  | { kind: "category"; slug: string }
  | { kind: "product"; slug: string }
  | { kind: "cart" }
  | { kind: "checkout" }
  | { kind: "order"; reference: string };

/** Payment states reported by GET /api/shop/[siteId]/orders/[reference]/verify. */
export type OrderPaymentState = "paid" | "pending" | "failed" | "cancelled" | "refund_pending" | "refunded";

export type OrderStatusItem = {
  name: string;
  variantLabel: string | null;
  unitKobo: number;
  quantity: number;
  lineTotalKobo: number;
};

export type OrderStatus = {
  reference: string;
  payment: OrderPaymentState;
  status: string;
  firstName: string;
  deliveryMethod: "delivery" | "pickup";
  subtotalKobo: number;
  deliveryKobo: number;
  totalKobo: number;
  items: OrderStatusItem[];
  /** One per guest, on sites that sell event tickets. */
  tickets: OrderTicket[];
};
/** link is what the QR code holds. */
export type OrderTicket = { code: string; event: string; tier: string | null; seat: number; quantity: number; checkedIn: boolean; link: string; startsAt: string | null; endsAt: string | null; place: string };
