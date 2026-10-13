// Sends WhatsApp alerts for one new inbox message. All IO through `deps`; never throws.
import type { SubLike } from "../billing/planFeatures.ts";
import { alertCapFor, buildAlertTemplate, monthStartLagos, selectRecipients, type ContactLike, type MemberLike, type TemplateMessage } from "./alerts.ts";
import type { OutboundLog, SendResult } from "./inbound.ts";

export const PENDING_ACTION_TTL_MS = 7 * 24 * 60 * 60_000;
const SERVICE_WINDOW_MS = 24 * 60 * 60_000;

export const CAP_NOTICE =
  "You've used this month's WhatsApp alerts for your plan. New messages still arrive by email and in your dashboard inbox.";

export interface AlertStore {
  siteMembers(siteId: string): Promise<MemberLike[]>;
  contactsFor(userIds: string[]): Promise<ContactLike[]>;
  staffAlerts(siteId: string): Promise<boolean>;
  countOutbound(siteId: string, kind: string, sinceIso: string): Promise<number>;
  lastInboundAt(phone: string): Promise<string | null>;
  createPendingAction(a: {
    phone: string;
    userId: string;
    siteId: string;
    kind: "inbox_done";
    payload: Record<string, unknown>;
    expiresAt: string;
  }): Promise<string>;
  logOutbound(o: OutboundLog): Promise<void>;
}

export type AlertDeps = {
  store: AlertStore;
  sendTemplate(to: string, t: TemplateMessage): Promise<SendResult>;
  sendText(to: string, body: string): Promise<SendResult>;
  mock: boolean;
  now(): number;
};

export type InboxAlert = {
  siteId: string;
  siteName: string;
  sub: SubLike;
  message: { id: string; kind: "enquiry" | "booking"; name: string; email: string | null; phone: string | null; message: string };
};

export type AlertOutcome = { sent: number; failed: number; capped: boolean; recipients: number };

export async function sendInboxAlerts(a: InboxAlert, deps: AlertDeps): Promise<AlertOutcome> {
  const outcome: AlertOutcome = { sent: 0, failed: 0, capped: false, recipients: 0 };
  try {
    const { store } = deps;
    const members = await store.siteMembers(a.siteId);
    if (members.length === 0) return outcome;
    const [contacts, staffAlerts] = await Promise.all([store.contactsFor(members.map((m) => m.userId)), store.staffAlerts(a.siteId)]);
    const recipients = selectRecipients(members, contacts, staffAlerts);
    outcome.recipients = recipients.length;
    if (recipients.length === 0) return outcome;

    const now = deps.now();
    const since = monthStartLagos(now).toISOString();
    const cap = alertCapFor(a.sub);
    if (cap !== null) {
      const used = await store.countOutbound(a.siteId, "alert", since);
      if (used + recipients.length > cap) {
        outcome.capped = true;
        if ((await store.countOutbound(a.siteId, "alert_cap", since)) === 0) {
          for (const r of recipients) {
            // Free-form text only reaches people who wrote to us in the last 24h; otherwise skip.
            const last = await store.lastInboundAt(r.phone);
            const inWindow = last !== null && now - Date.parse(last) < SERVICE_WINDOW_MS;
            const result: SendResult = inWindow
              ? await deps.sendText(r.phone, CAP_NOTICE)
              : { ok: false, code: "outside_window", message: "Cap notice skipped outside the 24h window" };
            await store.logOutbound({ phone: r.phone, userId: r.userId, siteId: a.siteId, kind: "alert_cap", body: CAP_NOTICE, result, mock: deps.mock });
          }
        }
        return outcome;
      }
    }

    for (const r of recipients) {
      const actionId = await store.createPendingAction({
        phone: r.phone,
        userId: r.userId,
        siteId: a.siteId,
        kind: "inbox_done",
        payload: { inbox_message_id: a.message.id },
        expiresAt: new Date(now + PENDING_ACTION_TTL_MS).toISOString(),
      });
      const template = buildAlertTemplate({
        kind: a.message.kind,
        siteName: a.siteName,
        visitorName: a.message.name,
        message: a.message.message,
        phone: a.message.phone,
        email: a.message.email,
        actionId,
        siteId: a.siteId,
      });
      const result = await deps.sendTemplate(r.phone, template);
      if (result.ok) outcome.sent++;
      else outcome.failed++;
      const bodyText = template.components[0].parameters.map((p) => ("text" in p ? p.text : "")).join(" | ");
      await store.logOutbound({ phone: r.phone, userId: r.userId, siteId: a.siteId, kind: "alert", template: template.name, body: bodyText, result, mock: deps.mock });
    }
  } catch (err) {
    console.error("[whatsapp] alerts failed", { site: a.siteId, error: err instanceof Error ? err.message : "error" });
  }
  return outcome;
}
