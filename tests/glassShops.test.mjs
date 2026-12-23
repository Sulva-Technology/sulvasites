import { test } from "node:test";
import assert from "node:assert/strict";

import { chooseTemplateFallback } from "../src/lib/ai/templateChoice.ts";
import { briefFromAnswers } from "../src/lib/signup/fallbackSite.ts";
import { suggestTemplates } from "../src/lib/signup/suggest.ts";
import { groupValues, lowToHigh } from "../src/templates/shared/glass/lib.ts";

const answers = (whatTheyDo) => ({ businessName: "Test Stores", whatTheyDo, city: "Lagos", whatsapp: "08030000000", sellOnline: true });

const SHOPS = {
  t19: ["We sell perfumes and body oils", "skincare and makeup store", "fragrance shop"],
  t20: ["We sell phones and laptops", "gadgets and accessories store", "electronics shop"],
  t21: ["groceries and foodstuff delivery", "supermarket", "we sell provisions"],
  t22: ["We make and sell furniture", "home decor and lighting store", "sofas and beds"],
  t23: ["We sell jewellery and watches", "gold necklaces and earrings", "jewelry store"],
  t24: ["gift boxes and hampers", "toy shop for kids", "surprise gifts and souvenirs"],
};

for (const [key, lines] of Object.entries(SHOPS)) {
  test(`${key}: a shop that sells what the design is made for is sent to it`, () => {
    for (const what of lines) {
      const a = answers(what);
      assert.equal(chooseTemplateFallback(briefFromAnswers(a, "")).templateKey, key, what);
      assert.equal(suggestTemplates(a)[0], key, `suggested for ${what}`);
    }
  });
}

test("ages and sizes are listed low to high, and words keep the order the shop used", () => {
  assert.deepEqual(["All ages", "10 and up", "3 to 5", "0 to 2"].sort(lowToHigh), ["0 to 2", "3 to 5", "10 and up", "All ages"]);
  const item = (description) => ({ description, variants: [] });
  assert.deepEqual(groupValues([item("Mood: Woody"), item("Mood: Floral")], ["Mood"]).map((v) => v.value), ["Woody", "Floral"]);
});

test("a salon, spa or make-up artist who does not sell online keeps a booking design", () => {
  for (const what of ["makeup artist for brides", "hair and nails salon", "skincare clinic and spa"]) {
    const { templateKey } = chooseTemplateFallback(briefFromAnswers({ ...answers(what), sellOnline: false }, ""));
    assert.ok(!Object.keys(SHOPS).includes(templateKey), `${what}: ${templateKey}`);
  }
});
