// Meta webhook signature check (X-Hub-Signature-256). Pure apart from node:crypto.
import { createHmac, timingSafeEqual } from "node:crypto";

export function verifySignature(rawBody: string, header: string | null | undefined, appSecret: string): boolean {
  if (!appSecret || typeof header !== "string" || !header.startsWith("sha256=")) return false;
  const given = header.slice(7);
  if (!/^[0-9a-f]{64}$/i.test(given)) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  return timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(given.toLowerCase(), "hex"));
}

/**
 * Whether a webhook POST may be processed. Without the app secret nobody can tell Meta's messages from a
 * stranger's, so production refuses them all, test mode included (the admin test chat does not come this way).
 */
export function webhookGate(
  cfg: { appSecret: string; mode: "live" | "mock" },
  rawBody: string,
  header: string | null | undefined,
  production: boolean,
): "ok" | "bad_signature" | "not_configured" {
  if (cfg.appSecret) return verifySignature(rawBody, header, cfg.appSecret) ? "ok" : "bad_signature";
  return cfg.mode === "live" || production ? "not_configured" : "ok";
}
