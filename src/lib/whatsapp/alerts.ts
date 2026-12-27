// Pure core of WhatsApp enquiry/booking alerts: who gets them, the monthly cap, the template.
import { featuresForSite, type SubLike } from "../billing/planFeatures.ts";
import { normalisePhone } from "./phone.ts";

/** Hidden for now: the dashboard doesn't offer or mention WhatsApp alerts. Numbers already linked still get them. */
export const ALERTS_VISIBLE: boolean = false;

export type MemberLike = { userId: string; role: string };
export type ContactLike = { userId: string; phone: string; optedOut: boolean };
export type Recipient = { userId: string; phone: string; role: "owner" | "staff" };

/** Monthly alert allowance for a site; null = no plan limits (admin-managed or legacy site). */
export function alertCapFor(sub: SubLike): number | null {
  const f = featuresForSite(sub);
  return f ? f.waAlertsMonthly : null;
}

/** Start of the current calendar month in Africa/Lagos (UTC+1, no DST). */
export function monthStartLagos(nowMs: number): Date {
  const lagos = new Date(nowMs + 60 * 60_000);
  return new Date(Date.UTC(lagos.getUTCFullYear(), lagos.getUTCMonth(), 1) - 60 * 60_000);
}

export function selectRecipients(members: MemberLike[], contacts: ContactLike[], staffAlerts: boolean): Recipient[] {
  const byUser = new Map(contacts.map((c) => [c.userId, c]));
  const out: Recipient[] = [];
  for (const m of members) {
    if (m.role !== "owner" && !(m.role === "staff" && staffAlerts)) continue;
    const c = byUser.get(m.userId);
    if (!c || c.optedOut) continue;
    out.push({ userId: m.userId, phone: c.phone, role: m.role as "owner" | "staff" });
  }
  return out;
}

/** Template parameters may not hold newlines, tabs or long space runs. */
export function oneLine(s: string, max: number): string {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

export function snippet(message: string): string {
  return oneLine(message, 200) || "(no message)";
}

export type AlertInput = {
  kind: "enquiry" | "booking";
  siteName: string;
  visitorName: string;
  message: string;
  phone: string | null;
  email: string | null;
  actionId: string;
  siteId: string;
};

export type TemplateComponent =
  | { type: "body"; parameters: { type: "text"; text: string }[] }
  | { type: "button"; sub_type: "url"; index: string; parameters: { type: "text"; text: string }[] }
  | { type: "button"; sub_type: "quick_reply"; index: string; parameters: { type: "payload"; payload: string }[] };

export type TemplateMessage = { name: string; language: string; components: TemplateComponent[] };

/**
 * sulva_new_{enquiry|booking}: URL button 0 is https://wa.me/{{1}} (visitor phone).
 * sulva_new_{enquiry|booking}_email: URL button 0 is <origin>/dashboard/{{1}} (site inbox).
 * Quick reply button 1 carries the pending action id.
 */
export function buildAlertTemplate(i: AlertInput): TemplateMessage {
  const phone = normalisePhone(i.phone);
  const contact = phone ? `+${phone}` : oneLine(i.email ?? "", 120) || "-";
  const text = (t: string) => ({ type: "text" as const, text: t });
  return {
    name: `sulva_new_${i.kind}${phone ? "" : "_email"}`,
    language: "en",
    components: [
      {
        type: "body",
        parameters: [
          text(oneLine(i.siteName, 80) || "your site"),
          text(oneLine(i.visitorName, 80) || "A visitor"),
          text(snippet(i.message)),
          text(contact),
        ],
      },
      { type: "button", sub_type: "url", index: "0", parameters: [text(phone ?? `${i.siteId}/inbox`)] },
      { type: "button", sub_type: "quick_reply", index: "1", parameters: [{ type: "payload", payload: `done:${i.actionId}` }] },
    ],
  };
}
