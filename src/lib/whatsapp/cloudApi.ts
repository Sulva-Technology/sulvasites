// WhatsApp Cloud API (Meta Graph) client. Never throws. In mock mode it logs and returns fake ids,
// so everything runs before Meta access exists. `fetch` is injectable for tests.
import type { TemplateMessage } from "./alerts.ts";
import type { SendResult } from "./inbound.ts";

export type WaConfig = {
  mode: "live" | "mock";
  phoneNumberId: string;
  accessToken: string;
  appSecret: string;
  verifyToken: string;
  publicNumber: string;
  pepper: string;
  graphVersion: string;
};

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export function waConfigFromEnv(env: Record<string, string | undefined>): WaConfig {
  const v = (k: string) => env[k]?.trim() ?? "";
  const phoneNumberId = v("WA_PHONE_NUMBER_ID");
  const accessToken = v("WA_ACCESS_TOKEN");
  const live = phoneNumberId !== "" && accessToken !== "" && v("WA_MOCK") !== "1";
  return {
    mode: live ? "live" : "mock",
    phoneNumberId,
    accessToken,
    appSecret: v("WA_APP_SECRET"),
    verifyToken: v("WA_VERIFY_TOKEN"),
    publicNumber: v("WA_PUBLIC_NUMBER").replace(/[^0-9]/g, ""),
    // A missing pepper still hashes (codes are short-lived and single use) but production should set it.
    pepper: v("WA_LINK_PEPPER") || v("WA_APP_SECRET") || "sulva-dev-pepper",
    graphVersion: v("WA_GRAPH_VERSION") || "v21.0",
  };
}

function mockId(): string {
  return `mock.${crypto.randomUUID()}`;
}

async function post(cfg: WaConfig, body: Record<string, unknown>, fetchImpl: FetchLike): Promise<SendResult> {
  if (cfg.mode === "mock") {
    console.info("[whatsapp:mock] send", JSON.stringify(body).slice(0, 600));
    return { ok: true, wamid: mockId() };
  }
  try {
    const res = await fetchImpl(`https://graph.facebook.com/${cfg.graphVersion}/${cfg.phoneNumberId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", ...body }),
      signal: AbortSignal.timeout(8000),
    });
    const json = (await res.json().catch(() => null)) as
      | { messages?: { id?: string }[]; error?: { code?: number | string; message?: string } }
      | null;
    const wamid = json?.messages?.[0]?.id;
    if (res.ok && wamid) return { ok: true, wamid };
    return { ok: false, code: String(json?.error?.code ?? res.status), message: String(json?.error?.message ?? `HTTP ${res.status}`).slice(0, 300) };
  } catch (err) {
    return { ok: false, code: "network", message: err instanceof Error ? err.message.slice(0, 300) : "network error" };
  }
}

export function sendText(cfg: WaConfig, to: string, body: string, fetchImpl: FetchLike = fetch): Promise<SendResult> {
  return post(cfg, { to, type: "text", text: { preview_url: true, body: body.slice(0, 4096) } }, fetchImpl);
}

export function sendTemplate(cfg: WaConfig, to: string, t: TemplateMessage, fetchImpl: FetchLike = fetch): Promise<SendResult> {
  return post(cfg, { to, type: "template", template: { name: t.name, language: { code: t.language }, components: t.components } }, fetchImpl);
}

export type ReplyButton = { id: string; title: string };

/** Up to 3 reply buttons (titles max 20 chars) under a body of up to 1024 chars. */
export function sendButtons(cfg: WaConfig, to: string, body: string, buttons: ReplyButton[], fetchImpl: FetchLike = fetch): Promise<SendResult> {
  return post(
    cfg,
    {
      to,
      type: "interactive",
      interactive: {
        type: "button",
        body: { text: body.slice(0, 1024) },
        action: { buttons: buttons.slice(0, 3).map((b) => ({ type: "reply", reply: { id: b.id.slice(0, 256), title: b.title.slice(0, 20) } })) },
      },
    },
    fetchImpl,
  );
}

export type ListRow = { id: string; title: string; description?: string };

/** A list picker (up to 10 rows, titles max 24 chars) behind one button. */
export function sendList(cfg: WaConfig, to: string, body: string, button: string, rows: ListRow[], fetchImpl: FetchLike = fetch): Promise<SendResult> {
  return post(
    cfg,
    {
      to,
      type: "interactive",
      interactive: {
        type: "list",
        body: { text: body.slice(0, 1024) },
        action: {
          button: button.slice(0, 20),
          sections: [
            {
              title: "Options",
              rows: rows.slice(0, 10).map((r) => ({
                id: r.id.slice(0, 200),
                title: r.title.slice(0, 24),
                ...(r.description ? { description: r.description.slice(0, 72) } : {}),
              })),
            },
          ],
        },
      },
    },
    fetchImpl,
  );
}

/** Media download: resolve the media id to a short-lived URL, then fetch the bytes with the token. */
export async function downloadMedia(
  cfg: WaConfig,
  mediaId: string,
  maxBytes: number,
  fetchImpl: FetchLike = fetch,
): Promise<{ ok: true; bytes: Uint8Array; mime: string } | { ok: false; message: string }> {
  if (cfg.mode === "mock") return { ok: false, message: "Media download is unavailable in mock mode" };
  try {
    const auth = { Authorization: `Bearer ${cfg.accessToken}` };
    const meta = await fetchImpl(`https://graph.facebook.com/${cfg.graphVersion}/${encodeURIComponent(mediaId)}`, {
      headers: auth,
      signal: AbortSignal.timeout(8000),
    });
    const info = (await meta.json().catch(() => null)) as { url?: string; mime_type?: string; file_size?: number } | null;
    if (!meta.ok || !info?.url) return { ok: false, message: `media lookup HTTP ${meta.status}` };
    if (typeof info.file_size === "number" && info.file_size > maxBytes) return { ok: false, message: "File too large" };
    const file = await fetchImpl(info.url, { headers: auth, signal: AbortSignal.timeout(20000) });
    if (!file.ok) return { ok: false, message: `media download HTTP ${file.status}` };
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.byteLength > maxBytes) return { ok: false, message: "File too large" };
    return { ok: true, bytes, mime: info.mime_type ?? file.headers.get("content-type") ?? "application/octet-stream" };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message.slice(0, 300) : "download failed" };
  }
}
