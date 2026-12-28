import type { CartLine } from "./cart.ts";
import { viaField } from "../marketplace/via.ts";

export type CheckoutPayload = {
  lines: CartLine[];
  customer: { name: string; email: string; phone: string };
  deliveryMethod: "delivery" | "pickup";
  deliveryArea?: string;
  deliveryQuoteKobo?: number;
  address?: string | null;
  notes?: string | null;
};

export type CheckoutProblem = { lineIndex: number; reason: string; available?: number };

export type CheckoutResult =
  | { ok: true; authorizationUrl: string; reference: string }
  | { ok: false; error: string; problems?: CheckoutProblem[] };

export type CheckoutEnv = {
  fetch: typeof fetch;
  /** Current page URL; sent so the server can build the Paystack callback on the right host. */
  href: string;
  assign: (url: string) => void;
};

function browserEnv(): CheckoutEnv {
  return { fetch: (...a) => fetch(...a), href: location.href, assign: (u) => location.assign(u) };
}

type Attempt = { fingerprint: string; key: string; expiresAt: number };
const attempts = new Map<string, Attempt>();

const attemptStorageKey = (siteId: string) => `sulva:checkout:${siteId}`;

async function attemptKey(siteId: string, payload: string): Promise<string | undefined> {
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi?.subtle || !cryptoApi.randomUUID) return undefined;
  const digest = await cryptoApi.subtle.digest("SHA-256", new TextEncoder().encode(payload));
  const fingerprint = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  let previous = attempts.get(siteId);
  if (!previous) {
    try {
      previous = JSON.parse(globalThis.sessionStorage.getItem(attemptStorageKey(siteId)) ?? "null") ?? undefined;
    } catch {
      previous = undefined;
    }
  }
  if (previous?.fingerprint === fingerprint && previous.expiresAt > Date.now() && typeof previous.key === "string") {
    attempts.set(siteId, previous);
    return previous.key;
  }
  const attempt = { fingerprint, key: cryptoApi.randomUUID(), expiresAt: Date.now() + 24 * 60 * 60_000 };
  attempts.set(siteId, attempt);
  try {
    globalThis.sessionStorage.setItem(attemptStorageKey(siteId), JSON.stringify(attempt));
  } catch {
    return attempt.key;
  }
  return attempt.key;
}

/** POSTs the cart to the checkout API and, on success, redirects to Paystack's hosted page. */
export async function startCheckout(
  siteId: string,
  payload: CheckoutPayload,
  env: CheckoutEnv = browserEnv(),
): Promise<CheckoutResult> {
  let res: Response;
  let key: string | undefined;
  try {
    const body = JSON.stringify({ ...payload, ...viaField(siteId), returnUrl: env.href });
    key = await attemptKey(siteId, body);
    res = await env.fetch(`/api/shop/${encodeURIComponent(siteId)}/checkout`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(key ? { "idempotency-key": key } : {}) },
      body,
    });
  } catch {
    return { ok: false, error: "Network error. Check your connection and try again." };
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    /* non-JSON body */
  }
  const o = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  if (!res.ok) {
    if (o.resetAttempt === true && attempts.get(siteId)?.key === key) {
      attempts.delete(siteId);
      try {
        globalThis.sessionStorage.removeItem(attemptStorageKey(siteId));
      } catch {
        // The in-memory entry was already cleared.
      }
    }
    return {
      ok: false,
      error: typeof o.error === "string" ? o.error : "Could not start checkout. Please try again.",
      problems: Array.isArray(o.problems) ? (o.problems as CheckoutProblem[]) : undefined,
    };
  }
  const url = typeof o.authorizationUrl === "string" ? o.authorizationUrl : "";
  let parsed: URL | null = null;
  try {
    parsed = new URL(url);
  } catch {
    /* invalid */
  }
  if (!parsed || parsed.protocol !== "https:" || typeof o.reference !== "string") {
    return { ok: false, error: "Could not start checkout. Please try again." };
  }
  env.assign(parsed.toString());
  return { ok: true, authorizationUrl: parsed.toString(), reference: o.reference };
}
