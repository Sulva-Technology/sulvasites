// Meta WhatsApp Cloud API webhook JSON -> typed events. Pure; tolerant of junk.

export type InboundBase = { from: string; wamid: string; timestamp: number; profileName: string | null };
export type MediaKind = "image" | "audio" | "video" | "document";
export type TextEvent = { type: "text"; text: string } & InboundBase;
export type ButtonEvent = { type: "button"; payload: string } & InboundBase;
export type MediaEvent = { type: MediaKind; mediaId: string; mime: string; caption: string | null } & InboundBase;
export type UnsupportedEvent = { type: "unsupported"; kind: string } & InboundBase;
export type StatusEvent = {
  type: "status";
  wamid: string;
  status: "sent" | "delivered" | "read" | "failed";
  errorCode: string | null;
  timestamp: number;
};
export type InboundEvent = TextEvent | ButtonEvent | MediaEvent | UnsupportedEvent;
export type WaEvent = InboundEvent | StatusEvent;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const MEDIA = new Set<string>(["image", "audio", "video", "document"]);
const STATUSES = new Set<string>(["sent", "delivered", "read", "failed"]);

export function parseWebhook(body: unknown): WaEvent[] {
  if (!isObj(body) || body.object !== "whatsapp_business_account") return [];
  const out: WaEvent[] = [];
  for (const entry of arr(body.entry)) {
    if (!isObj(entry)) continue;
    for (const change of arr(entry.changes)) {
      if (!isObj(change) || !isObj(change.value)) continue;
      const value = change.value;
      const names = new Map<string, string>();
      for (const c of arr(value.contacts)) {
        if (!isObj(c) || !isObj(c.profile)) continue;
        const id = str(c.wa_id);
        const name = str(c.profile.name);
        if (id && name) names.set(id, name);
      }
      for (const m of arr(value.messages)) {
        const ev = parseMessage(m, names);
        if (ev) out.push(ev);
      }
      for (const s of arr(value.statuses)) {
        if (!isObj(s)) continue;
        const wamid = str(s.id);
        const status = str(s.status);
        if (!wamid || !status || !STATUSES.has(status)) continue;
        const err = arr(s.errors)[0];
        const code = isObj(err) && (typeof err.code === "number" || typeof err.code === "string") ? String(err.code) : null;
        out.push({ type: "status", wamid, status: status as StatusEvent["status"], errorCode: code, timestamp: Number(s.timestamp) || 0 });
      }
    }
  }
  return out;
}

function parseMessage(m: unknown, names: Map<string, string>): InboundEvent | null {
  if (!isObj(m)) return null;
  const from = str(m.from);
  const wamid = str(m.id);
  const type = str(m.type);
  if (!from || !wamid || !type) return null;
  const base: InboundBase = { from, wamid, timestamp: Number(m.timestamp) || 0, profileName: names.get(from) ?? null };
  if (type === "text" && isObj(m.text) && typeof m.text.body === "string") return { type: "text", ...base, text: m.text.body.trim() };
  if (type === "button" && isObj(m.button)) {
    const payload = str(m.button.payload) ?? str(m.button.text);
    if (payload) return { type: "button", ...base, payload };
  }
  if (type === "interactive" && isObj(m.interactive)) {
    const i = m.interactive;
    const reply = isObj(i.button_reply) ? i.button_reply : isObj(i.list_reply) ? i.list_reply : null;
    const id = reply ? str(reply.id) : null;
    if (id) return { type: "button", ...base, payload: id };
  }
  if (MEDIA.has(type) && isObj(m[type])) {
    const media = m[type] as Obj;
    const mediaId = str(media.id);
    if (mediaId) {
      return { type: type as MediaKind, ...base, mediaId, mime: str(media.mime_type) ?? "application/octet-stream", caption: str(media.caption) };
    }
  }
  return { type: "unsupported", ...base, kind: type };
}
