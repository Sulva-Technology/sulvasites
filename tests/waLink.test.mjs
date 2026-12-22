import test from "node:test";
import assert from "node:assert/strict";

import { buildWhatsAppLink } from "../src/templates/shared/links.ts";
import { buildWhatsAppOrderLink } from "../src/lib/shop/whatsappOrder.ts";
import { replyLinks } from "../src/lib/inbox/status.ts";

test("a number typed any common way reaches the same WhatsApp chat", () => {
  for (const typed of ["07012345678", "0701 234 5678", "0701-234-5678", "+07012345678", "2347012345678", "+234 701 234 5678", "+234 (0) 701 234 5678", "002347012345678"]) {
    assert.equal(buildWhatsAppLink(typed), "https://wa.me/2347012345678", typed);
    assert.equal(buildWhatsAppOrderLink(typed, "hi"), "https://wa.me/2347012345678?text=hi", typed);
    assert.equal(replyLinks({ name: "A", email: null, phone: typed, kind: "booking" }, "B").whatsapp, "https://wa.me/2347012345678", typed);
  }
});

test("foreign numbers keep their own country code, and junk makes no link", () => {
  assert.equal(buildWhatsAppLink("+44 7911 123456"), "https://wa.me/447911123456");
  assert.equal(buildWhatsAppLink("call me"), "#");
});
