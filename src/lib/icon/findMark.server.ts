// Asks the vision model where a logo's mark is, so the icon can be just that part.
// Relative imports only (Node test runner).
import { extractJson, type GroqDeps } from "../ai/groq.server.ts";
import { aiVisionChat, visionConfigured } from "../ai/llm.server.ts";
import type { Box } from "./render.ts";

const SYSTEM =
  "You find the part of a business logo that works as a tiny app icon. That is its symbol, emblem or monogram (large initials), including any shapes that are part of it. " +
  "Leave out the business name written in full, taglines, lists of services, contact details and background decoration. " +
  'Reply with one JSON object only: {"found":true,"box_2d":[ymin,xmin,ymax,xmax]} with whole numbers from 0 to 1000, where 0,0 is the top left corner and 1000,1000 the bottom right. ' +
  'The box must hold the whole mark, tightly. When the logo is only a written name, or the mark already fills the picture, reply {"found":false}.';

/** The model's answer as a box, null when the logo has no separate mark, or undefined when the answer makes no sense. */
export function parseMark(reply: unknown): Box | null | undefined {
  if (!reply || typeof reply !== "object") return undefined;
  const { found, box_2d: b } = reply as { found?: unknown; box_2d?: unknown };
  if (found === false) return null;
  if (!Array.isArray(b) || b.length !== 4 || !b.every((n) => typeof n === "number" && n >= 0 && n <= 1000)) return undefined;
  const [y0, x0, y1, x1] = (b as number[]).map((n) => n / 1000) as [number, number, number, number];
  const box = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  return box.w >= 0.04 && box.h >= 0.04 ? box : undefined;
}

/** Null when the logo has no separate mark. Throws when no model gave a usable answer, so the caller can try again later. */
export async function findMark(imageUrl: string, deps: GroqDeps & { timeoutMs?: number } = {}): Promise<Box | null> {
  if (!visionConfigured(deps.env ?? process.env)) throw new Error("No vision model is configured.");
  const reply = await aiVisionChat(
    { system: SYSTEM, user: "Where is the mark in this logo?", images: [imageUrl], temperature: 0, reasoningEffort: "low", maxTokens: 3000, timeoutMs: deps.timeoutMs ?? 40_000 },
    { env: deps.env, fetch: deps.fetch },
  );
  const mark = parseMark(extractJson(reply));
  if (mark === undefined) throw new Error("The vision model's answer was not a box.");
  return mark;
}
