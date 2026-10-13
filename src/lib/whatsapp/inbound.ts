// Decides what to do with each webhook event. Pure: all IO goes through `deps`, so every branch is
// testable with fakes. Phase 2 (edit by chat) and Phase 3 (onboarding) plug in through `deps.chat`.
import { hashCode, LINK_FAIL_WINDOW_MS, LINK_MAX_FAILED, parseLinkCommand } from "./linkCodes.ts";
import type { ButtonEvent, InboundEvent, MediaEvent, StatusEvent, TextEvent, WaEvent } from "./webhookPayload.ts";

export type SendResult = { ok: true; wamid: string } | { ok: false; code: string; message: string };

export type ContactRow = { userId: string; optedOut: boolean };
export type UserSite = { siteId: string; name: string; role: "owner" | "staff"; staffAlerts: boolean };
export type PendingAction = {
  id: string;
  phone: string;
  userId: string;
  siteId: string;
  kind: string;
  payload: Record<string, unknown>;
  status: "pending" | "applying" | "done" | "undoing" | "undone" | "expired" | "cancelled";
  expiresAt: string;
};
export type OutboundLog = {
  phone: string;
  userId?: string | null;
  siteId?: string | null;
  kind: string;
  template?: string | null;
  body?: string | null;
  result: SendResult;
  mock: boolean;
};

export interface WaStore {
  /** Records an inbound message; false when this wamid was already seen (Meta retry). */
  claimInbound(e: { wamid: string; phone: string; kind: string; body: string | null; userId: string | null }): Promise<boolean>;
  touchConversation(phone: string, nowIso: string): Promise<void>;
  findContactByPhone(phone: string): Promise<ContactRow | null>;
  setOptedOut(phone: string, optedOut: boolean): Promise<void>;
  linkFailures(phone: string): Promise<{ count: number; windowStart: string | null }>;
  setLinkFailures(phone: string, count: number, windowStart: string | null): Promise<void>;
  /** Atomically marks an unused, unexpired code used and returns its user; null when none. */
  consumeLinkCode(codeHash: string, nowIso: string): Promise<{ userId: string } | null>;
  /** Binds phone to user: drops any other user's claim on the phone, replaces the user's old number. */
  linkPhone(userId: string, phone: string): Promise<void>;
  userSites(userId: string): Promise<UserSite[]>;
  getPendingAction(id: string): Promise<PendingAction | null>;
  setPendingActionStatus(id: string, status: PendingAction["status"]): Promise<void>;
  memberRole(userId: string, siteId: string): Promise<"owner" | "staff" | null>;
  /** Sets the inbox message to replied (scoped to site). Returns the visitor name, or null when missing. */
  markInboxReplied(siteId: string, messageId: string): Promise<{ name: string } | null>;
  applyStatus(wamid: string, status: StatusEvent["status"], errorCode: string | null): Promise<void>;
  logOutbound(o: OutboundLog): Promise<void>;
}

export type ChatContext = { phone: string; contact: ContactRow; sites: UserSite[] };

/** Optional Phase 2/3 handlers. Return true when they handled the event. */
export interface ChatHandlers {
  text?(ev: TextEvent, ctx: ChatContext): Promise<boolean>;
  button?(ev: ButtonEvent, ctx: ChatContext): Promise<boolean>;
  media?(ev: MediaEvent, ctx: ChatContext): Promise<boolean>;
  /** Messages from numbers no user has linked (Phase 3 onboarding). */
  unknown?(ev: InboundEvent): Promise<boolean>;
}

export type InboundDeps = {
  store: WaStore;
  sendText(to: string, body: string): Promise<SendResult>;
  mock: boolean;
  pepper: string;
  origin: string;
  now(): number;
  chat?: ChatHandlers;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const COPY = {
  linkInvalid: "That code isn't valid or has expired. Get a new one from your Sulva Sites dashboard (WhatsApp tab).",
  linkLocked: "Too many tries. Get a new code from your dashboard and try again in an hour.",
  stopped: "WhatsApp alerts paused. Send START to turn them back on.",
  started: "WhatsApp alerts are back on.",
  notLinked: (origin: string) =>
    `Hi, this is Sulva Sites. Create your website at ${origin}/signup, or link your account from your dashboard (WhatsApp tab).`,
  comingSoon: (origin: string) =>
    `Editing your site by chat is coming soon. For now, use your dashboard: ${origin}/dashboard`,
  doneOk: (name: string) => `Marked done ✓ ${name}`.trim(),
  doneAlready: "Already marked done ✓",
  doneExpired: (url: string) => `This alert has expired. Open your inbox: ${url}`,
  doneNoAccess: "You no longer have access to this site.",
  unknownButton: "That button has expired.",
};

export function linkedReply(sites: UserSite[]): string {
  if (sites.length === 0) return "✅ Linked. You aren't a member of any site yet, so there are no alerts to send.";
  const alerting = sites.filter((s) => s.role === "owner" || s.staffAlerts);
  const muted = sites.filter((s) => s.role === "staff" && !s.staffAlerts);
  const parts = [];
  parts.push(alerting.length ? `✅ Linked. You'll get WhatsApp alerts for: ${alerting.map((s) => s.name).join(", ")}.` : "✅ Linked.");
  if (muted.length) parts.push(`Your site owner hasn't turned on staff alerts yet for: ${muted.map((s) => s.name).join(", ")}.`);
  parts.push("Send STOP any time to pause alerts.");
  return parts.join("\n");
}

const STATUS_RANK: Record<string, number> = { queued: 0, mock: 0, sent: 1, delivered: 2, read: 3, failed: 4 };

/** Status callbacks arrive out of order; never move a message backwards (failed always wins). */
export function nextStatus(current: string | null, incoming: StatusEvent["status"]): StatusEvent["status"] | null {
  if (incoming === "failed") return current === "failed" ? null : "failed";
  if (current === "failed") return null;
  return (STATUS_RANK[incoming] ?? 0) > (STATUS_RANK[current ?? "queued"] ?? 0) ? incoming : null;
}

export async function handleEvents(events: WaEvent[], deps: InboundDeps): Promise<void> {
  for (const ev of events) {
    try {
      if (ev.type === "status") await deps.store.applyStatus(ev.wamid, ev.status, ev.errorCode);
      else await handleInbound(ev, deps);
    } catch (err) {
      console.error("[whatsapp] event failed", { type: ev.type, error: err instanceof Error ? err.message : "error" });
    }
  }
}

async function reply(deps: InboundDeps, to: string, body: string, kind: string, userId: string | null = null): Promise<void> {
  const result = await deps.sendText(to, body);
  await deps.store.logOutbound({ phone: to, userId, kind, body, result, mock: deps.mock });
}

function bodyOf(ev: InboundEvent): string | null {
  if (ev.type === "text") return ev.text;
  if (ev.type === "button") return ev.payload;
  if (ev.type === "unsupported") return `[${ev.kind}]`;
  return ev.caption ? `[${ev.type}] ${ev.caption}` : `[${ev.type}]`;
}

export async function handleInbound(ev: InboundEvent, deps: InboundDeps): Promise<void> {
  const { store } = deps;
  const contact = await store.findContactByPhone(ev.from);
  const fresh = await store.claimInbound({
    wamid: ev.wamid,
    phone: ev.from,
    kind: `inbound_${ev.type}`,
    body: bodyOf(ev),
    userId: contact?.userId ?? null,
  });
  if (!fresh) return;
  await store.touchConversation(ev.from, new Date(deps.now()).toISOString());

  if (ev.type === "text") {
    const code = parseLinkCommand(ev.text);
    if (code) return linkNumber(ev.from, code, deps);
    const word = ev.text.trim().toUpperCase();
    if (contact && (word === "STOP" || word === "UNSUBSCRIBE")) {
      await store.setOptedOut(ev.from, true);
      return reply(deps, ev.from, COPY.stopped, "opt_out", contact.userId);
    }
    if (contact && word === "START") {
      await store.setOptedOut(ev.from, false);
      return reply(deps, ev.from, COPY.started, "opt_in", contact.userId);
    }
  }

  if (!contact) {
    if (deps.chat?.unknown && (await deps.chat.unknown(ev))) return;
    return reply(deps, ev.from, COPY.notLinked(deps.origin), "not_linked");
  }

  if (ev.type === "button" && ev.payload.startsWith("done:")) return markDone(ev, contact, deps);

  const ctx: ChatContext = { phone: ev.from, contact, sites: await store.userSites(contact.userId) };
  if (ev.type === "text" && deps.chat?.text && (await deps.chat.text(ev, ctx))) return;
  if (ev.type === "button" && deps.chat?.button && (await deps.chat.button(ev, ctx))) return;
  if (ev.type !== "text" && ev.type !== "button" && ev.type !== "unsupported" && deps.chat?.media && (await deps.chat.media(ev, ctx))) return;
  if (ev.type === "button") return reply(deps, ev.from, COPY.unknownButton, "reply", contact.userId);
  return reply(deps, ev.from, COPY.comingSoon(deps.origin), "reply", contact.userId);
}

async function linkNumber(phone: string, code: string, deps: InboundDeps): Promise<void> {
  const { store } = deps;
  const now = deps.now();
  const fails = await store.linkFailures(phone);
  const windowOpen = fails.windowStart !== null && now - Date.parse(fails.windowStart) < LINK_FAIL_WINDOW_MS;
  if (windowOpen && fails.count >= LINK_MAX_FAILED) return reply(deps, phone, COPY.linkLocked, "link_locked");

  const claimed = await store.consumeLinkCode(hashCode(code, deps.pepper), new Date(now).toISOString());
  if (!claimed) {
    await store.setLinkFailures(phone, windowOpen ? fails.count + 1 : 1, windowOpen ? fails.windowStart : new Date(now).toISOString());
    return reply(deps, phone, COPY.linkInvalid, "link_failed");
  }
  await store.linkPhone(claimed.userId, phone);
  await store.setLinkFailures(phone, 0, null);
  const sites = await store.userSites(claimed.userId);
  return reply(deps, phone, linkedReply(sites), "link", claimed.userId);
}

async function markDone(ev: ButtonEvent, contact: ContactRow, deps: InboundDeps): Promise<void> {
  const { store } = deps;
  const id = ev.payload.slice(5);
  const action = UUID.test(id) ? await store.getPendingAction(id) : null;
  // Wrong phone looks exactly like a missing action: never confirm another account's ids exist.
  if (!action || action.phone !== ev.from || action.kind !== "inbox_done") {
    return reply(deps, ev.from, COPY.unknownButton, "reply", contact.userId);
  }
  const inboxUrl = `${deps.origin}/dashboard/${action.siteId}/inbox`;
  if (action.status === "done") return reply(deps, ev.from, COPY.doneAlready, "reply", contact.userId);
  if (action.status !== "pending" || Date.parse(action.expiresAt) <= deps.now()) {
    if (action.status === "pending") await store.setPendingActionStatus(action.id, "expired");
    return reply(deps, ev.from, COPY.doneExpired(inboxUrl), "reply", contact.userId);
  }
  if (action.userId !== contact.userId || !(await store.memberRole(action.userId, action.siteId))) {
    await store.setPendingActionStatus(action.id, "cancelled");
    return reply(deps, ev.from, COPY.doneNoAccess, "reply", contact.userId);
  }
  const messageId = typeof action.payload.inbox_message_id === "string" ? action.payload.inbox_message_id : "";
  const updated = UUID.test(messageId) ? await store.markInboxReplied(action.siteId, messageId) : null;
  await store.setPendingActionStatus(action.id, "done");
  if (!updated) return reply(deps, ev.from, COPY.doneExpired(inboxUrl), "reply", contact.userId);
  return reply(deps, ev.from, COPY.doneOk(updated.name), "reply", contact.userId);
}
