// Phase 2: owners edit their site by chatting. Text, photos and voice notes go to the same "Ask AI"
// agent as the dashboard; every proposed change comes back as an Approve / Skip card, and nothing is
// written until the owner taps Approve. Every applied change gets an Undo button.
// Pure: all IO through `deps`. Relative imports only (Node test runner).
import type { ApplyResult, UndoRecord, UndoResult } from "../ai/assistantApplyCore.ts";
import type { Attachment } from "../ai/agent/types.ts";
import { cardChanges, cardHeading, cardItems, cardNotes, showsAtOnce, takenDown } from "../ai/actionCard.ts";
import { guessAttachmentKind } from "../ai/agent/attachments.ts";
import { priceChanges, wasPricesRemoved } from "../ai/priceAdjust.ts";
import { isProductAction, type AssistantAction, type AssistantMessage, type AssistantResult } from "../ai/siteAssistant.ts";
import type { ChatContext, PendingAction, SendResult, UserSite } from "./inbound.ts";
import type { ButtonEvent, MediaEvent, TextEvent } from "./webhookPayload.ts";

export const EDIT_TTL_MS = 24 * 60 * 60_000;
export const HISTORY_MAX = 8;
const HISTORY_CHARS = 1500;
const WA_TEXT_MAX = 4000;

export type ConvoState = {
  history?: AssistantMessage[];
  /** A message that arrived before the owner picked which site to edit. */
  pending?: { text: string; attachments: Attachment[] } | null;
  /** Photos from a request the assistant answered with a question, kept for the owner's reply. */
  photos?: Attachment[] | null;
  /** Phase 3 onboarding and handoff keep their own keys here. */
  [key: string]: unknown;
};

export type Conversation = { siteId: string | null; state: ConvoState };

export type EditPayload = { action: AssistantAction; siteName: string; undo?: UndoRecord };

type Meta = { userId?: string | null; siteId?: string | null };

export interface EditDeps {
  now(): number;
  origin: string;
  sendText(to: string, body: string, kind: string, meta?: Meta): Promise<SendResult>;
  sendButtons(to: string, body: string, buttons: { id: string; title: string }[], kind: string, meta?: Meta): Promise<SendResult>;
  sendList(to: string, body: string, button: string, rows: { id: string; title: string; description?: string }[], kind: string, meta?: Meta): Promise<SendResult>;
  getConversation(phone: string): Promise<Conversation>;
  saveConversation(phone: string, c: Conversation): Promise<void>;
  createAction(a: { phone: string; userId: string; siteId: string; kind: "edit"; payload: EditPayload; expiresAt: string }): Promise<string>;
  getAction(id: string): Promise<PendingAction | null>;
  /** Atomic status change (compare-and-set); false when another request got there first. */
  transitionAction(id: string, from: PendingAction["status"], to: PendingAction["status"], payload?: Record<string, unknown>): Promise<boolean>;
  /** The phone's most recent applied edit that can still be undone. */
  lastApplied(phone: string): Promise<PendingAction | null>;
  memberRole(userId: string, siteId: string): Promise<"owner" | "staff" | null>;
  /** Plan allowance (shared with the dashboard's Ask AI). */
  quota(siteId: string, userId: string): Promise<{ ok: true; reservation?: string } | { ok: false; message: string }>;
  runTurn(i: { siteId: string; messages: AssistantMessage[]; attachments: Attachment[] }): Promise<AssistantResult>;
  recordUsage(siteId: string, userId: string, result: AssistantResult, reservation?: string): Promise<void>;
  releaseQuota?(siteId: string, reservation: string): Promise<void>;
  apply(siteId: string, action: AssistantAction): Promise<ApplyResult>;
  undo(siteId: string, undo: UndoRecord): Promise<UndoResult>;
  storeImage(siteId: string, ev: MediaEvent): Promise<{ url: string } | { error: string }>;
  transcribe(ev: MediaEvent): Promise<{ text: string } | { error: string }>;
  /** Short burst limit per phone (spam / runaway loops). */
  allowBurst(phone: string): boolean;
}

export const EDIT_COPY = {
  help: [
    "Tell me what to change on your website, for example:",
    "• Change my opening hours to 9am to 6pm",
    "• Add a FAQ about delivery",
    "• Add jollof rice to the menu for ₦3,500",
    "• Raise all my prices by 10%",
    "• Who ordered today?",
    "Send a photo with a caption, a photo of your price list, or a voice note.",
    "Nothing changes until you tap Approve. Tap Undo to reverse a change.",
    "Commands: SITE (switch site), UNDO (last change), NEW (fresh chat), STOP (pause alerts).",
  ].join("\n"),
  staffOnly: "Editing by chat is for site owners. Ask your site owner to make the change, or use the dashboard.",
  noSites: "You aren't a member of any site yet.",
  pickSite: "Which site do you want to edit?",
  slowDown: "You're sending messages very fast. Give me a moment, then try again.",
  thinking: "On it…",
  approveBody: (summary: string, where: string) => `Proposed change${where ? ` (${where})` : ""}:\n${summary}`,
  applied: (summary: string, live: boolean) => `✅ Done: ${summary}${live ? "\nIt's live on your site now." : "\nSaved. Publish from your dashboard when you're ready."}`,
  takenDown: (summary: string) => `✅ Done: ${summary}\nVisitors can't see it any more. Tap Undo to bring it back.`,
  skipped: "Skipped. Nothing was changed.",
  undone: "↩️ Undone. Your site is back as it was.",
  nothingToUndo: "There's no recent change to undo.",
  expired: "This suggestion has expired. Send your request again for a fresh one.",
  alreadyApplied: "Already applied ✓",
  alreadyHandled: "Already handled.",
  noAccess: "You no longer have permission to edit this site.",
  failed: (why: string) => `I couldn't make that change: ${why}`,
  aiDown: "Sorry, I couldn't think that through just now. Please send it again in a minute.",
  aiDownAgain: "Sorry, I'm still having trouble. Try again in a few minutes, or a person from our team can help.",
  freshChat: "Fresh start. What would you like to change?",
  switched: (name: string) => `Now editing ${name}. What would you like to change?`,
  heard: (text: string) => `🎙️ I heard: "${text}"`,
  voiceFailed: "I couldn't make out that voice note. Please try again or type it.",
  mediaFailed: "I couldn't save that file. Please try again.",
  resendPhoto: "Pick the site above, then send the photo again.",
  sendPages: "I can't open files here yet, but I can read photos of them. Send a clear photo or screenshot of each page and tell me what to do with it. You can also attach a PDF to Ask AI on your dashboard.",
  unsupportedMedia: "I can read text, photos and voice notes. Please send one of those.",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function ownerSites(sites: UserSite[]): UserSite[] {
  return sites.filter((s) => s.role === "owner");
}

/** Where an edit lands, for the approval card ("Home page, live"). */
export function whereLabel(a: AssistantAction): string {
  if ("pageLabel" in a && typeof a.pageLabel === "string") return `${a.pageLabel}${a.pageLive ? ", live" : ", draft"}`;
  if (a.type === "update_profile") return "business details";
  if (a.type === "add_page") return "new page, draft";
  if (a.type === "add_blog_post") return a.post.publish ? "blog, will publish" : "blog draft";
  if (a.type === "update_blog_post" || a.type === "set_post_status") return a.postLive ? "blog, live" : "blog draft";
  if (a.type === "adjust_prices" && a.lists?.length) return cardHeading(a).toLowerCase();
  if (a.type === "add_items" || a.type === "update_item" || a.type === "remove_items") return a.listLabel.toLowerCase();
  if (a.type === "set_colors" || a.type === "set_logo" || a.type === "set_menu_order") return "whole website";
  if (a.type === "mark_orders_done") return "orders";
  return isProductAction(a.type) ? "shop" : "";
}

const PRICES_SHOWN = 10;

/** What the approval card says. A price change lists real old and new prices, since there is no screen to open. */
export function cardSummary(a: AssistantAction): string {
  if (a.type !== "adjust_prices") {
    const items = cardItems(a);
    const lines = [
      ...items.slice(0, PRICES_SHOWN).map((i) => `• ${i.name.slice(0, 50)}${i.price ? `: ${i.price}` : ""}`),
      ...(items.length > PRICES_SHOWN ? [`…and ${items.length - PRICES_SHOWN} more.`] : []),
      ...cardChanges(a).map((c) => `• ${c.path}: ${c.before.slice(0, 60)} → ${c.after.slice(0, 90)}`),
      ...(a.type === "add_items" && a.keep.length ? [`The ${a.keep.length} already on your page stay too.`] : []),
      ...cardNotes(a),
    ];
    return [a.summary, ...lines].join("\n");
  }
  const all = priceChanges(a);
  const lines = all.slice(0, PRICES_SHOWN).map((c) => `• ${c.label.slice(0, 50)}: ${c.before} → ${c.after}`);
  if (all.length > PRICES_SHOWN) lines.push(`…and ${all.length - PRICES_SHOWN} more.`);
  const removed = wasPricesRemoved(a);
  if (removed) lines.push(`The crossed-out old price comes off ${removed} product${removed === 1 ? "" : "s"}.`);
  return [a.summary, ...lines].join("\n");
}

/** Whether an applied change is visible to visitors straight away. */
export function goesLive(a: AssistantAction): boolean {
  if (a.type === "set_page_status") return a.publish;
  if ("pageLive" in a && typeof a.pageLive === "boolean") return a.pageLive;
  if (a.type === "add_page") return false;
  if (a.type === "add_blog_post") return a.post.publish;
  if (a.type === "update_blog_post") return showsAtOnce(a);
  return true;
}

export function pushHistory(history: AssistantMessage[] | undefined, msg: AssistantMessage): AssistantMessage[] {
  const next = [...(history ?? []), { role: msg.role, content: msg.content.slice(0, HISTORY_CHARS) }];
  // Keep pairs: drop from the front until within the cap and starting with a user message.
  while (next.length > HISTORY_MAX || (next.length > 0 && next[0]!.role !== "user")) next.shift();
  return next;
}

function chunk(text: string): string {
  return text.length > WA_TEXT_MAX ? `${text.slice(0, WA_TEXT_MAX - 1)}…` : text;
}

/** Chooses the site to edit, or asks. Returns null when it has replied instead. */
async function resolveSite(ctx: ChatContext, convo: Conversation, deps: EditDeps): Promise<UserSite | null> {
  const owned = ownerSites(ctx.sites);
  const meta = { userId: ctx.contact.userId };
  if (owned.length === 0) {
    await deps.sendText(ctx.phone, ctx.sites.length ? EDIT_COPY.staffOnly : EDIT_COPY.noSites, "edit_refused", meta);
    return null;
  }
  const current = owned.find((s) => s.siteId === convo.siteId);
  if (current) return current;
  if (owned.length === 1) return owned[0]!;
  await askSite(ctx.phone, owned, deps, meta);
  return null;
}

async function askSite(phone: string, owned: UserSite[], deps: EditDeps, meta: Meta) {
  if (owned.length <= 3) {
    await deps.sendButtons(phone, EDIT_COPY.pickSite, owned.map((s) => ({ id: `site:${s.siteId}`, title: s.name.slice(0, 20) })), "site_picker", meta);
  } else {
    await deps.sendList(phone, EDIT_COPY.pickSite, "Choose site", owned.slice(0, 10).map((s) => ({ id: `site:${s.siteId}`, title: s.name.slice(0, 24) })), "site_picker", meta);
  }
}

export async function handleOwnerText(ev: TextEvent, ctx: ChatContext, deps: EditDeps): Promise<boolean> {
  const meta = { userId: ctx.contact.userId };
  const word = ev.text.trim().toUpperCase();
  if (word === "HELP" || word === "MENU" || word === "HI" || word === "HELLO") {
    await deps.sendText(ctx.phone, EDIT_COPY.help, "help", meta);
    return true;
  }
  const convo = await deps.getConversation(ctx.phone);
  if (word === "SITE" || word === "SITES" || word === "SWITCH") {
    const owned = ownerSites(ctx.sites);
    if (owned.length === 0) await deps.sendText(ctx.phone, EDIT_COPY.staffOnly, "edit_refused", meta);
    else await askSite(ctx.phone, owned, deps, meta);
    return true;
  }
  if (word === "NEW" || word === "RESET") {
    await deps.saveConversation(ctx.phone, { siteId: convo.siteId, state: { ...convo.state, history: [], pending: null } });
    await deps.sendText(ctx.phone, EDIT_COPY.freshChat, "reply", meta);
    return true;
  }
  if (word === "UNDO") {
    const last = await deps.lastApplied(ctx.phone);
    if (!last) {
      await deps.sendText(ctx.phone, EDIT_COPY.nothingToUndo, "reply", meta);
      return true;
    }
    await undoAction(last, ctx, deps);
    return true;
  }
  return runEdit(ctx, convo, ev.text, [], deps);
}

export async function handleOwnerMedia(ev: MediaEvent, ctx: ChatContext, deps: EditDeps): Promise<boolean> {
  const meta = { userId: ctx.contact.userId };
  const convo = await deps.getConversation(ctx.phone);
  if (ev.type === "audio") {
    const heard = await deps.transcribe(ev);
    if ("error" in heard || !heard.text.trim()) {
      await deps.sendText(ctx.phone, EDIT_COPY.voiceFailed, "reply", meta);
      return true;
    }
    await deps.sendText(ctx.phone, EDIT_COPY.heard(heard.text.trim().slice(0, 500)), "transcript", meta);
    return runEdit(ctx, convo, heard.text.trim(), [], deps);
  }
  if (ev.type !== "image") {
    await deps.sendText(ctx.phone, ev.type === "document" ? EDIT_COPY.sendPages : EDIT_COPY.unsupportedMedia, "reply", meta);
    return true;
  }
  const site = await resolveSite(ctx, convo, deps);
  const caption = ev.caption?.trim() || "I sent a photo. Use it on my website where it fits best.";
  if (!site) {
    // Photos are stored in a site's own folder, so the owner picks the site first, then resends.
    if (ownerSites(ctx.sites).length > 1) await deps.sendText(ctx.phone, EDIT_COPY.resendPhoto, "reply", meta);
    return true;
  }
  const stored = await deps.storeImage(site.siteId, ev);
  if ("error" in stored) {
    await deps.sendText(ctx.phone, EDIT_COPY.mediaFailed, "reply", { ...meta, siteId: site.siteId });
    return true;
  }
  const kind = guessAttachmentKind("", caption);
  return runEdit(ctx, { ...convo, siteId: site.siteId }, caption, [{ kind, url: stored.url, name: "whatsapp-photo" }], deps);
}

async function runEdit(ctx: ChatContext, convo: Conversation, text: string, attachments: Attachment[], deps: EditDeps): Promise<boolean> {
  const meta = { userId: ctx.contact.userId };
  if (!deps.allowBurst(ctx.phone)) {
    await deps.sendText(ctx.phone, EDIT_COPY.slowDown, "rate_limited", meta);
    return true;
  }
  const site = await resolveSite(ctx, convo, deps);
  if (!site) {
    if (ownerSites(ctx.sites).length > 1) {
      await deps.saveConversation(ctx.phone, { siteId: convo.siteId, state: { ...convo.state, pending: { text, attachments } } });
    }
    return true;
  }
  const siteMeta = { ...meta, siteId: site.siteId };
  const quota = await deps.quota(site.siteId, ctx.contact.userId);
  if (!quota.ok) {
    await deps.sendText(ctx.phone, quota.message, "quota", siteMeta);
    return true;
  }

  // A reply to "which page?" still means the photo sent just before it (same site only).
  if (!attachments.length && convo.siteId === site.siteId) attachments = convo.state.photos ?? [];

  const history = pushHistory(convo.state.history, { role: "user", content: text });
  let result: AssistantResult;
  try {
    result = await deps.runTurn({ siteId: site.siteId, messages: history, attachments });
    await deps.recordUsage(site.siteId, ctx.contact.userId, result, quota.reservation);
  } catch (err) {
    if (quota.reservation) await deps.releaseQuota?.(site.siteId, quota.reservation);
    console.error("[whatsapp] assistant turn failed", { site: site.siteId, error: err instanceof Error ? err.message : "error" });
    const failures = (typeof convo.state.aiFailures === "number" ? convo.state.aiFailures : 0) + 1;
    await deps.saveConversation(ctx.phone, { siteId: site.siteId, state: { ...convo.state, aiFailures: failures } });
    if (failures >= 2) {
      await deps.sendButtons(ctx.phone, EDIT_COPY.aiDownAgain, [{ id: "agent", title: "Talk to a person" }], "ai_error", siteMeta);
    } else {
      await deps.sendText(ctx.phone, EDIT_COPY.aiDown, "ai_error", siteMeta);
    }
    return true;
  }
  await deps.saveConversation(ctx.phone, {
    siteId: site.siteId,
    state: { ...convo.state, pending: null, photos: result.actions.length ? null : attachments, aiFailures: 0, history: pushHistory(history, { role: "assistant", content: result.reply || "(proposed changes)" }) },
  });

  if (result.reply) await deps.sendText(ctx.phone, chunk(result.reply), "assistant_reply", siteMeta);
  const expiresAt = new Date(deps.now() + EDIT_TTL_MS).toISOString();
  for (const action of result.actions) {
    const id = await deps.createAction({
      phone: ctx.phone,
      userId: ctx.contact.userId,
      siteId: site.siteId,
      kind: "edit",
      payload: { action, siteName: site.name },
      expiresAt,
    });
    await deps.sendButtons(
      ctx.phone,
      EDIT_COPY.approveBody(cardSummary(action), whereLabel(action)).slice(0, 1024),
      [
        { id: `approve:${id}`, title: "Approve" },
        { id: `skip:${id}`, title: "Skip" },
      ],
      "approval",
      siteMeta,
    );
  }
  return true;
}

export async function handleOwnerButton(ev: ButtonEvent, ctx: ChatContext, deps: EditDeps): Promise<boolean> {
  const meta = { userId: ctx.contact.userId };
  const [verb, id = ""] = ev.payload.split(":", 2) as [string, string?];
  if (verb === "site") {
    const site = ownerSites(ctx.sites).find((s) => s.siteId === id);
    if (!site || !(await deps.memberRole(ctx.contact.userId, site.siteId))) {
      await deps.sendText(ctx.phone, EDIT_COPY.noAccess, "reply", meta);
      return true;
    }
    const convo = await deps.getConversation(ctx.phone);
    const pending = convo.state.pending;
    const next: Conversation = { siteId: site.siteId, state: { ...convo.state, history: [], pending: null, photos: null } };
    await deps.saveConversation(ctx.phone, next);
    if (pending?.text) return runEdit(ctx, next, pending.text, [], deps);
    await deps.sendText(ctx.phone, EDIT_COPY.switched(site.name), "reply", { ...meta, siteId: site.siteId });
    return true;
  }
  if (verb !== "approve" && verb !== "skip" && verb !== "undo") return false;

  const action = UUID.test(id) ? await deps.getAction(id) : null;
  if (!action || action.phone !== ctx.phone || action.kind !== "edit") {
    await deps.sendText(ctx.phone, EDIT_COPY.expired, "reply", meta);
    return true;
  }
  if (verb === "undo") {
    await undoAction(action, ctx, deps);
    return true;
  }
  const siteMeta = { ...meta, siteId: action.siteId };
  if (action.status !== "pending") {
    await deps.sendText(ctx.phone, action.status === "done" ? EDIT_COPY.alreadyApplied : EDIT_COPY.alreadyHandled, "reply", siteMeta);
    return true;
  }
  if (Date.parse(action.expiresAt) <= deps.now()) {
    await deps.transitionAction(action.id, "pending", "expired");
    await deps.sendText(ctx.phone, EDIT_COPY.expired, "reply", siteMeta);
    return true;
  }
  if (verb === "skip") {
    if (await deps.transitionAction(action.id, "pending", "cancelled")) await deps.sendText(ctx.phone, EDIT_COPY.skipped, "reply", siteMeta);
    return true;
  }

  // Approve. Re-check ownership now: the approval may be hours after the suggestion.
  if (action.userId !== ctx.contact.userId || (await deps.memberRole(action.userId, action.siteId)) !== "owner") {
    await deps.transitionAction(action.id, "pending", "cancelled");
    await deps.sendText(ctx.phone, EDIT_COPY.noAccess, "reply", siteMeta);
    return true;
  }
  // Double taps arrive as two webhooks: only the request that wins this transition applies.
  if (!(await deps.transitionAction(action.id, "pending", "applying"))) {
    await deps.sendText(ctx.phone, EDIT_COPY.alreadyHandled, "reply", siteMeta);
    return true;
  }
  const payload = action.payload as unknown as EditPayload;
  let applied: ApplyResult;
  try {
    applied = await deps.apply(action.siteId, payload.action);
  } catch (err) {
    applied = { ok: false, error: err instanceof Error ? err.message : "unexpected error" };
  }
  if (!applied.ok) {
    await deps.transitionAction(action.id, "applying", "pending");
    await deps.sendText(ctx.phone, EDIT_COPY.failed(applied.error), "apply_failed", siteMeta);
    return true;
  }
  await deps.transitionAction(action.id, "applying", "done", { ...payload, undo: applied.undo ?? undefined });
  const said = (takenDown(payload.action) ? EDIT_COPY.takenDown(payload.action.summary) : EDIT_COPY.applied(payload.action.summary, goesLive(payload.action))).slice(0, 1024);
  if (applied.undo) await deps.sendButtons(ctx.phone, said, [{ id: `undo:${action.id}`, title: "Undo" }], "applied", siteMeta);
  else await deps.sendText(ctx.phone, said, "applied", siteMeta);
  return true;
}

async function undoAction(action: PendingAction, ctx: ChatContext, deps: EditDeps): Promise<void> {
  const siteMeta = { userId: ctx.contact.userId, siteId: action.siteId };
  if (action.status === "undone") {
    await deps.sendText(ctx.phone, EDIT_COPY.alreadyHandled, "reply", siteMeta);
    return;
  }
  const payload = action.payload as unknown as EditPayload;
  if (action.status !== "done" || !payload.undo) {
    await deps.sendText(ctx.phone, EDIT_COPY.nothingToUndo, "reply", siteMeta);
    return;
  }
  if (action.userId !== ctx.contact.userId || (await deps.memberRole(action.userId, action.siteId)) !== "owner") {
    await deps.sendText(ctx.phone, EDIT_COPY.noAccess, "reply", siteMeta);
    return;
  }
  if (!(await deps.transitionAction(action.id, "done", "undoing"))) {
    await deps.sendText(ctx.phone, EDIT_COPY.alreadyHandled, "reply", siteMeta);
    return;
  }
  let res: UndoResult;
  try {
    res = await deps.undo(action.siteId, payload.undo);
  } catch (err) {
    res = { ok: false, error: err instanceof Error ? err.message : "unexpected error" };
  }
  if (!res.ok) {
    await deps.transitionAction(action.id, "undoing", "done");
    await deps.sendText(ctx.phone, EDIT_COPY.failed(res.error), "undo_failed", siteMeta);
    return;
  }
  await deps.transitionAction(action.id, "undoing", "undone");
  await deps.sendText(ctx.phone, EDIT_COPY.undone, "undone", siteMeta);
}
