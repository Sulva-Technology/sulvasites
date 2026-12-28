// One "Ask AI" turn, end to end on the server: native tool calling when a tool-calling model is
// configured (llm.server.ts toolCallingModel), else — or when that fails before proposing anything —
// the JSON-in-text path on the free-tier chain. Both return the same validated proposals; nothing is
// written here. The API route and the evaluation script both call this. Relative imports only.
import { extractJson } from "../groq.server.ts";
import { aiChatWithInfo, aiToolChat, assistantSeesImages, toolCallingModel } from "../llm.server.ts";
import { describeAttachments, enrichProductImages, transcribeDocuments } from "../productImages.server.ts";
import { SAMPLING } from "../prompts/rules.ts";
import { effortFor, type AssistantMessage, type AssistantResult, type SiteSnapshot } from "../siteAssistant.ts";
import { runToolLoop } from "./loop.ts";
import { buildAgentPrompt, buildAssistantPrompt, type AttachmentNote } from "./prompt.ts";
import { preloadReads, type ReadEnv } from "./readTools.ts";
import { ProposalCollector, parseAssistantOutput } from "./writeTools.ts";
import type { Attachment } from "./types.ts";

type Env = Record<string, string | undefined>;

/** The model answered, but not with anything usable (e.g. broken JSON). */
export class AssistantOutputError extends Error {}

export type TurnMeta = {
  path: "tools" | "json";
  provider?: string;
  model?: string;
  steps?: number;
  reads?: string[];
  /** The tool-calling path failed and the JSON path answered instead. */
  fellBack?: boolean;
  /** Why the last change was turned down, if one was. */
  refusal?: string | null;
};

export type TurnInput = {
  snapshot: SiteSnapshot;
  messages: AssistantMessage[];
  focusPage?: string;
  attachments?: Attachment[];
  readEnv: ReadEnv;
  /** Epoch ms by which the turn must be finished. */
  deadline: number;
  env?: Env;
  fetch?: typeof fetch;
  /** Skip the stock-photo search for new products (tests and evaluation). */
  skipProductPhotos?: boolean;
};

/** Told to the model when no vision model could describe a file. Placing the photo does not need one. */
const UNSEEN_NOTE = "(no description this time, which is fine: place it with set_photo or use it for a product as asked)";

/** Leave this much of the deadline for photo search after the model answers. */
const PHOTO_RESERVE_MS = 12_000;

function ownerTextOf(messages: AssistantMessage[]): string {
  return messages.filter((m) => m.role === "user").map((m) => m.content).join("\n");
}

/** What each file shows, for a model that cannot see them. The text of documents is given separately. */
async function notesFor(attachments: Attachment[], describe: boolean, env: Env, fetchImpl?: typeof fetch): Promise<AttachmentNote[]> {
  if (!describe) return attachments.map((a) => ({ kind: a.kind }));
  const pictures = attachments.filter((a) => a.kind !== "document");
  const seen = await describeAttachments(pictures, { env, fetch: fetchImpl });
  return attachments.map((a) => ({ kind: a.kind, note: a.kind === "document" ? undefined : seen[pictures.indexOf(a)] || UNSEEN_NOTE }));
}

async function runTools(input: TurnInput, env: Env): Promise<AssistantResult & { meta: TurnMeta }> {
  const { snapshot, messages, focusPage, attachments = [], readEnv, deadline } = input;
  const seesImages = assistantSeesImages(env);
  const reading = transcribeDocuments(attachments, { env, fetch: input.fetch });
  // A model that sees the file itself can start at once; its prices are checked against the text when it answers.
  const [notes, fileText] = await Promise.all([notesFor(attachments, !seesImages, env, input.fetch), seesImages ? "" : reading]);
  const { system, user } = buildAgentPrompt({ snapshot, messages, focusPage, attachments: notes, fileText });
  const collector = new ProposalCollector(snapshot, ownerTextOf(messages), attachments);
  const last = messages[messages.length - 1]?.content ?? "";
  let served: { provider: string; model: string } | undefined;
  const loop = await runToolLoop({
    user: { role: "user", content: user, images: seesImages && attachments.length ? attachments.map((a) => a.url) : undefined },
    collector,
    readEnv,
    deadline: deadline - (input.skipProductPhotos ? 0 : PHOTO_RESERVE_MS),
    chat: async ({ messages: msgs, tools, final, timeoutMs }) => {
      const turn = await aiToolChat(
        { system, messages: msgs, tools, final, timeoutMs, maxTokens: SAMPLING.assistant.maxTokens, reasoningEffort: effortFor(last) },
        { env, fetch: input.fetch },
      );
      served = { provider: turn.provider, model: turn.model };
      if (turn.calls.length) collector.readFile(await reading);
      return turn;
    },
  });
  return { ...collector.result(loop.reply), meta: { path: "tools", ...served, steps: loop.steps, reads: loop.reads, refusal: collector.refusal } };
}

/** Plain words that talk of a change waiting for the owner ("Here are today's orders" is not one). */
const CLAIMS_CHANGE = /\btap apply\b|\b(this|the|each) card\b|\bi(?:'|’)ve (added|put|made|changed|updated|set|removed)\b/i;

async function runJson(input: TurnInput, env: Env): Promise<AssistantResult & { meta: TurnMeta }> {
  const { snapshot, messages, focusPage, attachments = [], readEnv, deadline } = input;
  const last = messages[messages.length - 1]?.content ?? "";
  const [notes, fileText, preloaded] = await Promise.all([
    notesFor(attachments, true, env, input.fetch), transcribeDocuments(attachments, { env, fetch: input.fetch }), preloadReads(readEnv, last),
  ]);
  const { system, user } = buildAssistantPrompt({ snapshot, messages, focusPage, attachments: notes, fileText, preloaded });
  const reserve = input.skipProductPhotos ? 1000 : PHOTO_RESERVE_MS;
  const reply = await aiChatWithInfo(
    {
      system,
      user,
      json: true,
      task: "assistant",
      ...SAMPLING.assistant,
      reasoningEffort: effortFor(last),
      timeoutMs: Math.max(15_000, Math.min(38_000, deadline - Date.now() - reserve)),
    },
    { env, fetch: input.fetch },
  );
  let raw: unknown;
  try {
    raw = extractJson(reply.text);
  } catch {
    // Asked a question, the model sometimes just answers it in plain words: that is a good reply. Broken JSON,
    // or words that promise a change nobody can apply, are not.
    if (!reply.text.trim() || /[{}]/.test(reply.text) || CLAIMS_CHANGE.test(reply.text)) throw new AssistantOutputError("The AI gave a garbled answer.");
    raw = { reply: reply.text, actions: [] };
  }
  const { refusal, ...answer } = parseAssistantOutput(raw, snapshot, ownerTextOf(messages), attachments, fileText);
  return { ...answer, meta: { path: "json", provider: reply.provider, model: reply.model, refusal } };
}

export async function runAssistantTurn(input: TurnInput): Promise<AssistantResult & { meta: TurnMeta }> {
  const env = input.env ?? process.env;
  let result: AssistantResult & { meta: TurnMeta };
  if (toolCallingModel(env)) {
    try {
      result = await runTools(input, env);
    } catch (e) {
      // Nothing was proposed yet: the free-tier JSON path answers instead, if there is time.
      if (input.deadline - Date.now() < 20_000) throw e;
      console.error("Tool-calling assistant failed; using the JSON path:", e instanceof Error ? e.message : e);
      result = await runJson(input, env);
      result.meta.fellBack = true;
    }
  } else {
    result = await runJson(input, env);
  }
  if (!input.skipProductPhotos) {
    await enrichProductImages(result.actions, input.deadline - 1500, { env, fetch: input.fetch }, input.attachments ?? []);
  } else {
    // Still bind attached photos to the products that use them.
    await enrichProductImages(result.actions, 0, { env, fetch: input.fetch }, input.attachments ?? []);
  }
  return result;
}
