import type { SiteEvent } from "@/lib/events/core";
import type { OrderStatus } from "@/lib/shop/types";

const DAY = 86_400_000;
/** 6 pm in Lagos, `days` from now. */
const at = (days: number) => `${new Date(Date.now() + days * DAY).toISOString().slice(0, 10)}T17:00:00.000Z`;

/** Made-up events for the template previews, always a few weeks away. */
export function sampleEvents(): SiteEvent[] {
  const base = { ends_at: null, photo: null, address: "12 Allen Avenue, Ikeja, Lagos" };
  return [
    {
      ...base, id: "e1", slug: "open-evening", name: "Open Evening", starts_at: at(9), ends_at: at(9).replace("T17", "T20"), venue: "Main hall",
      description: "Meet the team, see what we do and stay for small chops.\n\nDoors open at 5.30 pm. Children are welcome.",
      tickets: [
        { id: "t1", name: "Regular", note: "", price_kobo: 0, left: 42 },
        { id: "t2", name: "VIP", note: "Front row seat and a drink", price_kobo: 1_500_000, left: 6 },
        { id: "t3", name: "Table for 6", note: "", price_kobo: 8_000_000, left: 0 },
      ],
    },
    { ...base, id: "e2", slug: "weekend-workshop", name: "Weekend Workshop", starts_at: at(20), venue: "Studio 2", description: "", tickets: [{ id: "t4", name: "Seat", note: "", price_kobo: 500_000, left: null }] },
    { ...base, id: "e3", slug: "end-of-year-dinner", name: "End of Year Dinner", starts_at: at(41), venue: "Garden terrace", description: "", tickets: [] },
    { ...base, id: "e4", slug: "last-open-evening", name: "Last Open Evening", starts_at: at(-30), venue: "Main hall", description: "", tickets: [] },
  ];
}

export function sampleEventOrder(reference: string): OrderStatus {
  const e = sampleEvents()[0]!;
  const ticket = { event: e.name, tier: "VIP", quantity: 2, checkedIn: false, startsAt: e.starts_at, endsAt: e.ends_at, place: `${e.venue}, ${e.address}` };
  return {
    reference, payment: "paid", status: "paid", firstName: "Ada", deliveryMethod: "pickup", subtotalKobo: 3_000_000, deliveryKobo: 0, totalKobo: 3_000_000,
    items: [{ name: e.name, variantLabel: "VIP", quantity: 2, unitKobo: 1_500_000, lineTotalKobo: 3_000_000 }],
    tickets: [1, 2].map((seat) => ({ ...ticket, seat, code: `A1B2C3D4E5F${seat}`, link: `https://sulvasites.com/dashboard/x/events/door?code=A1B2C3D4E5F${seat}` })),
  };
}
