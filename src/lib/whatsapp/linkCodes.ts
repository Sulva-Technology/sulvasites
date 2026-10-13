// One-time codes that prove a WhatsApp number belongs to a dashboard user. Pure apart from node:crypto.
import { createHash, randomInt } from "node:crypto";

export const LINK_CODE_TTL_MS = 15 * 60_000;
export const LINK_MAX_FAILED = 5;
export const LINK_FAIL_WINDOW_MS = 60 * 60_000;

export function generateCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

export function hashCode(code: string, pepper: string): string {
  return createHash("sha256").update(`${pepper}:${code}`).digest("hex");
}

export function linkDeepLink(publicNumber: string, code: string): string {
  return `https://wa.me/${publicNumber}?text=${encodeURIComponent(`LINK ${code}`)}`;
}

/**
 * "LINK 482913" or "link:482913" -> the code. Anything else -> null. The word LINK is required: a bare
 * six-digit number is an onboarding email code, not a link code.
 */
export function parseLinkCommand(text: string): string | null {
  const m = /^\s*link\s*[:#-]?\s*([0-9]{6})\s*$/i.exec(text);
  return m ? m[1] : null;
}
