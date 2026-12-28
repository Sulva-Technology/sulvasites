// Which requests "Ask AI" could not handle, so Sulvatech can see what owners ask for and build it next.
// Contact details and long numbers are taken out before anything is kept. Pure; relative imports only
// (Node test runner).
import type { AssistantResult } from "./siteAssistant.ts";

export type UnmetReason = "cannot" | "refused" | "no_answer" | "error";
export type UnmetRequest = { reason: UnmetReason; request: string; reply: string };

const MAX = 500;
const CANNOT =
  /\b(can(?:'|’)?t|cannot|can not|couldn(?:'|’)?t|could not|unable to|not able to|isn(?:'|’)?t (?:something|possible)|not something i)\b|\bmessage (?:sulva|support|us)|contact (?:sulva|support)|\bsupport (?:team )?(?:can|will)\b|(?:on|in|from|open|under) (?:your |the )?dashboard\b/i;
const NO_ANSWER = /^I did not get that one\b/;

/** Emails, phone, card and account numbers, and links. Prices such as "12,500" stay: they show what was asked. */
export function scrubRequest(text: string): string {
  return text
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[email]")
    .replace(/\bhttps?:\/\/\S+/gi, "[link]")
    .replace(/\+?\d(?:[\s().-]*\d){7,}/g, "[number]")
    .replace(/@[\w.]{3,}/g, "[handle]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX);
}

/** What to log for this answer, or null when the owner got a change, an answer or a plain question back. */
export function unmetRequest(result: AssistantResult, lastMessage: string, refusal: string | null = null): UnmetRequest | null {
  const request = scrubRequest(lastMessage);
  if (!request || result.actions.length) return null;
  const reply = result.reply.trim();
  const reason: UnmetReason | null = NO_ANSWER.test(reply) ? "no_answer"
    : CANNOT.test(reply) ? "cannot"
      : refusal && !reply.endsWith("?") ? "refused"
        : null;
  return reason ? { reason, request, reply: scrubRequest(reply) } : null;
}
