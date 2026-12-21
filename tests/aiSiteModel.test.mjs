import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";

import { BuildTrace, traceLogLine } from "../src/lib/ai/buildTrace.ts";
import { aiChatWithInfo, taskModel } from "../src/lib/ai/llm.server.ts";
import { openRouterBody } from "../src/lib/ai/openrouter.server.ts";
import { resetProviderHealth } from "../src/lib/ai/providerHealth.ts";
import { buildSite } from "../src/lib/ai/siteBuilder.ts";

beforeEach(() => resetProviderHealth());

const SITE_ENV = {
  OPENROUTER_API_KEY: "or",
  AI_MODEL_SITE: "openrouter:openai/gpt-oss-120b",
  AI_MODEL_SITE_PROVIDERS: "Cerebras, groq",
};

/** An OpenRouter-shaped answer, naming the upstream provider like the real API does. */
function ok(text, provider = "Cerebras") {
  return new Response(JSON.stringify({ provider, choices: [{ message: { content: text } }] }), { status: 200 });
}

function harness(env, ...answers) {
  const calls = [];
  return {
    calls,
    deps: {
      env,
      sleep: async () => {},
      fetch: async (url, init) => {
        calls.push({ url, body: JSON.parse(init.body) });
        const a = answers.shift();
        if (typeof a === "function") return a(init);
        return a ?? ok("{}");
      },
    },
  };
}

test("AI_MODEL_SITE reads the model and the upstream providers to try first", () => {
  assert.deepEqual(taskModel("site", SITE_ENV), { provider: "openrouter", model: "openai/gpt-oss-120b", order: ["cerebras", "groq"] });
  assert.deepEqual(taskModel("site", { ...SITE_ENV, AI_MODEL_SITE_PROVIDERS: "" }), { provider: "openrouter", model: "openai/gpt-oss-120b" });
  assert.deepEqual(taskModel("site", { ...SITE_ENV, AI_MODEL_SITE_PROVIDERS: "cerebras, bad name!" }).order, ["cerebras"]);
  assert.equal(taskModel("site", { AI_MODEL_SITE: "openai/gpt-oss-120b" }), null, "no key, no site model");
});

test("body: routing pins providers and requires every parameter, keeping data_collection deny", () => {
  const b = openRouterBody("openai/gpt-oss-120b", { user: "u", json: true }, null, { order: ["cerebras", "groq"], requireParameters: true });
  assert.deepEqual(b.provider, { data_collection: "deny", order: ["cerebras", "groq"], require_parameters: true });
  assert.equal(openRouterBody("x:free", { user: "u" }, null, { order: ["cerebras"] }).provider.data_collection, undefined);
});

test("a site call goes to gpt-oss-120b on Cerebras first, thinking low, JSON only", async () => {
  const h = harness(SITE_ENV, ok('{"a":1}'));
  const r = await aiChatWithInfo({ user: "write", json: true, task: "site", reasoningEffort: "medium" }, h.deps);
  assert.equal(r.text, '{"a":1}');
  assert.equal(r.model, "openai/gpt-oss-120b");
  assert.equal(r.upstream, "Cerebras");
  const body = h.calls[0].body;
  assert.equal(body.model, "openai/gpt-oss-120b");
  assert.equal(body.models, undefined, "no OpenRouter model fallback: the free chain is the fallback");
  assert.deepEqual(body.provider, { data_collection: "deny", order: ["cerebras", "groq"], require_parameters: true });
  assert.deepEqual(body.reasoning, { effort: "low", exclude: true });
  assert.deepEqual(body.response_format, { type: "json_object" });
});

test("AI_MODEL_SITE_REASONING overrides the default low effort", async () => {
  const h = harness({ ...SITE_ENV, AI_MODEL_SITE_REASONING: "medium" }, ok("{}"));
  await aiChatWithInfo({ user: "write", json: true, task: "site" }, h.deps);
  assert.equal(h.calls[0].body.reasoning.effort, "medium");
});

test("other tasks are untouched: no pinning, no require_parameters, their own effort", async () => {
  const h = harness({ ...SITE_ENV, AI_MODEL_SMALL: "openrouter:openai/gpt-x" }, ok("done"));
  await aiChatWithInfo({ user: "rewrite", task: "small", reasoningEffort: "medium" }, h.deps);
  assert.equal(h.calls[0].body.model, "openai/gpt-x");
  assert.deepEqual(h.calls[0].body.provider, { data_collection: "deny" });
  assert.equal(h.calls[0].body.reasoning.effort, "medium");
});

test("when the site model fails, the free providers still answer", async () => {
  const down = () => new Response("busy", { status: 503 });
  const h = harness({ ...SITE_ENV, GROQ_API_KEY: "g" }, down, down, ok("from free chain", "Venice"));
  const r = await aiChatWithInfo({ user: "write", json: true, task: "site" }, h.deps);
  assert.equal(r.text, "from free chain");
  assert.notEqual(r.model, "openai/gpt-oss-120b");
  assert.deepEqual(r.attempts.map((a) => [a.model, a.ok]), [["openai/gpt-oss-120b", false], [r.model, true]]);
});

test("buildSite sends every call to the site model, and the log names the upstream provider", async () => {
  const models = [];
  const tasks = [];
  const deps = {
    env: SITE_ENV,
    sleep: async () => {},
    fetch: async (url, init) => {
      const body = JSON.parse(init.body);
      models.push(body.model);
      const prompt = body.messages.map((m) => m.content).join("\n");
      return ok(prompt.includes("template selector") ? JSON.stringify({ templateKey: "t7", photoCategory: "food" }) : "{}");
    },
  };
  const chat = async (opts) => {
    tasks.push(opts.task);
    return (await aiChatWithInfo(opts, deps)).text;
  };
  await buildSite({ state: { businessName: "Kings Bakery", whatTheyDo: "We bake bread", location: "Lagos" }, templateOverride: "t7" }, { chat });
  assert.ok(models.length >= 5);
  assert.ok(models.every((m) => m === "openai/gpt-oss-120b"));
  assert.ok(tasks.every((t) => t === "site"));

  const trace = new BuildTrace();
  trace.call({ label: "plan", provider: "openrouter", model: "openai/gpt-oss-120b", upstream: "Cerebras", ms: 900, ok: true });
  assert.deepEqual(JSON.parse(traceLogLine(trace.summary())).providers, { "openrouter:openai/gpt-oss-120b@Cerebras": 1 });
});
