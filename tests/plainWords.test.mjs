// Owners never see builder jargon or leaked code in "Ask AI".
import { test } from "node:test";
import assert from "node:assert/strict";

import { parseAssistantOutput } from "../src/lib/ai/agent/writeTools.ts";
import { plainField, plainReply, plainWords } from "../src/lib/ai/plainWords.ts";
import { fixtureSite } from "./eval/assistantCases.mjs";

test("leaked tool arguments never reach the owner", () => {
  assert.equal(plainReply('{"page":"menu","section":0,"content":{"type":"hero"}}'), "");
  assert.equal(plainReply('I made it shorter. {"page":"home","section":1} Tap Apply.'), "I made it shorter.  Tap Apply.");
  assert.equal(plainReply("**Done** {maybe}"), "Done {maybe}");
  const r = parseAssistantOutput(
    { reply: '{"page":"home"}', actions: [{ type: "edit_section", page: "home", section: 0, content: { headline: "Home-cooked jollof in Lekki" }, summary: "Shorter hero headline and subtext" }] },
    fixtureSite(),
  );
  assert.match(r.reply, /tap Apply/);
  assert.equal(r.actions[0].summary, "Shorter top headline and the words under it");
});

test("builder words become plain ones, the owner's own words stay", () => {
  assert.equal(plainWords("Update the hero section image"), "Update the top section image");
  assert.equal(plainWords("The CTA button now says Call"), "The button now says Call");
  assert.equal(plainWords("Home page SEO title"), "Home page Google title");
  for (const own of ["We sell SEO audits", "Hero Burgers is open", "Our hero is Mama"]) assert.equal(plainWords(own, own), own);
  assert.equal(plainWords("Home hero: a clearer sub\u2011text"), "top of the Home page: a clearer words under the headline");
  assert.equal(plainWords("SEO: a new title"), "Google search: a new title");
});

test("change lists name fields the way people do", () => {
  assert.equal(plainField("subtext"), "Words under the headline");
  assert.equal(plainField("items[2].desc"), "Description (number 2)");
  assert.equal(plainField("Opening hours"), "Opening hours");
  assert.equal(plainField("Ankara dress · Size M"), "Ankara dress · Size M");
});
