import test from "node:test";
import assert from "node:assert/strict";

import { chooseTemplateFallback, resolveTemplateChoice } from "../src/lib/ai/templateChoice.ts";
import { briefFromAnswers } from "../src/lib/signup/fallbackSite.ts";
import { suggestTemplates } from "../src/lib/signup/suggest.ts";

const answers = (whatTheyDo, sellOnline) => ({ businessName: "Test Visuals", whatTheyDo, city: "Lagos", whatsapp: "08030000000", sellOnline });

test("photographers get a showcase design, even after ticking sell online", () => {
  for (const what of ["photographer", "photography", "We do photography and videography", "wedding photography and events"]) {
    for (const sellOnline of [false, true]) {
      const a = answers(what, sellOnline);
      assert.equal(suggestTemplates(a)[0], "t2", `${what} ${sellOnline}`);
      assert.equal(chooseTemplateFallback(briefFromAnswers(a, "")).templateKey, "t2", `${what} ${sellOnline}`);
      assert.equal(resolveTemplateChoice({ templateKey: "t3" }, briefFromAnswers(a, "")).templateKey, "t3");
    }
  }
});

test("selling camera goods, or anything else, online still gets a shop", () => {
  for (const [what, keys] of [["camera and photography equipment store", ["t13", "t14", "t20"]], ["we sell phones", ["t20"]], ["we sell crafts", ["t13", "t14"]]]) {
    const { templateKey } = chooseTemplateFallback(briefFromAnswers(answers(what, true), ""));
    assert.ok(keys.includes(templateKey), `${what}: ${templateKey}`);
  }
});
