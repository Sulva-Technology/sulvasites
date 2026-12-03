import assert from "node:assert/strict";
import { test } from "node:test";
import { parseDeliveryZones, quoteDelivery } from "../src/lib/shop/deliveryZones.ts";
import { parseCheckoutBody } from "../src/lib/shop/checkoutInput.ts";
import { parseWhatsAppOrderBody } from "../src/lib/shop/whatsappOrderInput.ts";

const zone = { name: "Ikeja", feeKobo: 125000 };
const lines = [{ productId: "12345678-1234-4321-1234-123456789abc", variantId: null, quantity: 1 }];

test("delivery zones accept a free fee and reject duplicates, invalid fees and unnamed areas", () => {
  assert.deepEqual(parseDeliveryZones([zone, { name: " Lekki ", feeKobo: 0 }]), [zone, { name: "Lekki", feeKobo: 0 }]);
  for (const extra of [
    { name: "ikeja", feeKobo: 0 }, { name: "", feeKobo: 0 }, { name: "Lekki", feeKobo: -1 },
    { name: "Lekki", feeKobo: "0" }, { name: "Lekki", feeKobo: 1.2 }, { name: "Lekki", feeKobo: 100000001 },
  ]) assert.equal(parseDeliveryZones([zone, extra]), null);
});

test("quotes only served areas and preserves flat fees and pickup", () => {
  assert.deepEqual(quoteDelivery([], 35000, "delivery", null, "12 Allen"), { feeKobo: 35000, address: "12 Allen" });
  assert.deepEqual(quoteDelivery([zone], 35000, "pickup", null, null), { feeKobo: 0, address: null });
  assert.deepEqual(quoteDelivery([zone], 35000, "delivery", "Ikeja", "12 Allen"), {
    feeKobo: 125000, address: "12 Allen\nDelivery area: Ikeja",
  });
  for (const area of [null, "Outside", "ikeja"]) assert.equal(quoteDelivery([zone], 0, "delivery", area, "12 Allen"), null);
  assert.equal(quoteDelivery([zone], 0, "delivery", "Ikeja", null), null);
});

test("card and WhatsApp payloads carry the area only for delivery", () => {
  const payload = {
    lines, deliveryMethod: "delivery", deliveryArea: "Ikeja", deliveryQuoteKobo: 125000, address: "12 Allen",
    customer: { name: "Ada Example", email: "ada@example.invalid", phone: "08012345678" },
  };
  for (const parse of [parseCheckoutBody, parseWhatsAppOrderBody]) {
    assert.equal(parse(payload).value.deliveryArea, "Ikeja");
    assert.equal(parse({ ...payload, deliveryMethod: "pickup" }).value.deliveryArea, undefined);
  }
  assert.equal(parseCheckoutBody(payload).value.deliveryQuoteKobo, 125000);
  assert.equal(parseCheckoutBody({ ...payload, deliveryQuoteKobo: "125000" }).value.deliveryQuoteKobo, undefined);
});
