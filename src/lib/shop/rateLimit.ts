import { NextResponse } from "next/server";
import { createHmac } from "node:crypto";
import { requireServiceClient } from "./serviceClient.server";
import { checkWindow, MAX_KEYS, type Bucket } from "./rateWindow";

const buckets = new Map<string, Bucket>();

function throttled(retryAfter: number): NextResponse {
  return NextResponse.json(
    { error: `Too many requests. Try again in ${retryAfter}s.` },
    { status: 429, headers: { "Retry-After": String(retryAfter), "Cache-Control": "no-store" } },
  );
}

export async function shopRateLimit(key: string, limit: number, windowMs: number): Promise<NextResponse | null> {
  const local = checkWindow(buckets, key, limit, windowMs, Date.now(), MAX_KEYS);
  if (local !== null) return throttled(local);
  const db = requireServiceClient();
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!db || !secret) return null;
  const hashed = createHmac("sha256", secret).update(key).digest("hex");
  try {
    const { data, error } = await db.rpc("consume_route_limit", { p_key: hashed, p_limit: limit, p_window_ms: windowMs });
    if (!error && typeof data === "number" && data > 0) return throttled(data);
    if (error) console.error("[rate-limit] shared counter unavailable", error.code);
  } catch {
    console.error("[rate-limit] shared counter unavailable");
  }
  return null;
}
