// Supabase (service role) implementation of the WhatsApp stores. Server only.
import type { SupabaseClient } from "@supabase/supabase-js";

import type { ContactLike, MemberLike } from "./alerts";
import type { Conversation, ConvoState, EditPayload } from "./editChat";
import { nextStatus, type OutboundLog, type PendingAction, type UserSite, type WaStore } from "./inbound";
import type { AlertStore } from "./sendAlerts";

const clip = (s: string | null | undefined, n: number) => (s == null ? null : s.slice(0, n));

function fail(step: string, error: { message: string } | null): never {
  throw new Error(`${step}: ${error?.message ?? "unknown"}`);
}

export type WaFullStore = WaStore &
  AlertStore & {
    getConversation(phone: string): Promise<Conversation>;
    saveConversation(phone: string, c: Conversation): Promise<void>;
    createAction(a: { phone: string; userId: string; siteId: string; kind: "edit" | "publish_site"; payload: EditPayload | Record<string, unknown>; expiresAt: string }): Promise<string>;
    transitionAction(id: string, from: PendingAction["status"], to: PendingAction["status"], payload?: Record<string, unknown>): Promise<boolean>;
    lastApplied(phone: string): Promise<PendingAction | null>;
  };

export function supabaseWaStore(db: SupabaseClient): WaFullStore {
  return {
    async claimInbound(e) {
      const { error } = await db.from("wa_messages").insert({
        direction: "in",
        phone_e164: e.phone,
        user_id: e.userId,
        kind: e.kind,
        wamid: e.wamid,
        status: "received",
        body: clip(e.body, 500),
      });
      if (!error) return true;
      if (error.code === "23505") return false;
      fail("claimInbound", error);
    },

    async touchConversation(phone, nowIso) {
      const { error } = await db
        .from("wa_conversations")
        .upsert({ phone_e164: phone, last_inbound_at: nowIso, updated_at: nowIso }, { onConflict: "phone_e164" });
      if (error) fail("touchConversation", error);
    },

    async findContactByPhone(phone) {
      const { data, error } = await db.from("wa_contacts").select("user_id, opted_out").eq("phone_e164", phone).maybeSingle();
      if (error) fail("findContactByPhone", error);
      return data ? { userId: data.user_id as string, optedOut: Boolean(data.opted_out) } : null;
    },

    async setOptedOut(phone, optedOut) {
      const { error } = await db.from("wa_contacts").update({ opted_out: optedOut, updated_at: new Date().toISOString() }).eq("phone_e164", phone);
      if (error) fail("setOptedOut", error);
    },

    async linkFailures(phone) {
      const { data, error } = await db
        .from("wa_conversations")
        .select("failed_link_attempts, failed_link_window_start")
        .eq("phone_e164", phone)
        .maybeSingle();
      if (error) fail("linkFailures", error);
      return { count: Number(data?.failed_link_attempts ?? 0), windowStart: (data?.failed_link_window_start as string | null) ?? null };
    },

    async setLinkFailures(phone, count, windowStart) {
      const { error } = await db
        .from("wa_conversations")
        .upsert({ phone_e164: phone, failed_link_attempts: count, failed_link_window_start: windowStart }, { onConflict: "phone_e164" });
      if (error) fail("setLinkFailures", error);
    },

    async consumeLinkCode(codeHash, nowIso) {
      // Single UPDATE ... WHERE used_at IS NULL: two concurrent messages cannot both claim a code.
      const { data, error } = await db
        .from("wa_link_codes")
        .update({ used_at: nowIso })
        .eq("code_hash", codeHash)
        .is("used_at", null)
        .gt("expires_at", nowIso)
        .select("user_id")
        .maybeSingle();
      if (error) fail("consumeLinkCode", error);
      return data ? { userId: data.user_id as string } : null;
    },

    async linkPhone(userId, phone) {
      const { error } = await db.rpc("wa_link_phone", { p_user: userId, p_phone: phone });
      if (error) fail("linkPhone", error);
    },

    async userSites(userId) {
      const { data: members, error } = await db.from("site_members").select("site_id, role").eq("user_id", userId);
      if (error) fail("userSites", error);
      const ids = (members ?? []).map((m) => m.site_id as string);
      if (ids.length === 0) return [];
      const [profiles, sites, settings] = await Promise.all([
        db.from("business_profiles").select("site_id, business_name").in("site_id", ids),
        db.from("sites").select("id, slug").in("id", ids),
        db.from("site_whatsapp_settings").select("site_id, staff_alerts").in("site_id", ids),
      ]);
      const name = new Map<string, string>();
      for (const s of sites.data ?? []) name.set(s.id as string, s.slug as string);
      for (const p of profiles.data ?? []) if (p.business_name) name.set(p.site_id as string, p.business_name as string);
      const staff = new Map((settings.data ?? []).map((s) => [s.site_id as string, Boolean(s.staff_alerts)]));
      return (members ?? []).map(
        (m): UserSite => ({
          siteId: m.site_id as string,
          name: name.get(m.site_id as string) ?? "your site",
          role: m.role === "owner" ? "owner" : "staff",
          staffAlerts: staff.get(m.site_id as string) ?? false,
        }),
      );
    },

    async getPendingAction(id) {
      const { data, error } = await db
        .from("wa_pending_actions")
        .select("id, phone_e164, user_id, site_id, kind, payload, status, expires_at")
        .eq("id", id)
        .maybeSingle();
      if (error) fail("getPendingAction", error);
      if (!data) return null;
      return {
        id: data.id as string,
        phone: data.phone_e164 as string,
        userId: data.user_id as string,
        siteId: data.site_id as string,
        kind: data.kind as string,
        payload: (data.payload ?? {}) as Record<string, unknown>,
        status: data.status as PendingAction["status"],
        expiresAt: data.expires_at as string,
      };
    },

    async setPendingActionStatus(id, status) {
      const { error } = await db
        .from("wa_pending_actions")
        .update({ status, resolved_at: status === "pending" ? null : new Date().toISOString() })
        .eq("id", id);
      if (error) fail("setPendingActionStatus", error);
    },

    async memberRole(userId, siteId) {
      const { data, error } = await db.from("site_members").select("role").eq("user_id", userId).eq("site_id", siteId).maybeSingle();
      if (error) fail("memberRole", error);
      return data?.role === "owner" || data?.role === "staff" ? data.role : null;
    },

    async markInboxReplied(siteId, messageId) {
      const { data, error } = await db
        .from("inbox_messages")
        .update({ status: "replied" })
        .eq("id", messageId)
        .eq("site_id", siteId)
        .select("name")
        .maybeSingle();
      if (error) fail("markInboxReplied", error);
      return data ? { name: data.name as string } : null;
    },

    async applyStatus(wamid, status, errorCode) {
      const { data, error } = await db.from("wa_messages").select("id, status").eq("wamid", wamid).eq("direction", "out").maybeSingle();
      if (error) fail("applyStatus", error);
      if (!data) return;
      const next = nextStatus((data.status as string | null) ?? null, status);
      if (!next) return;
      const { error: upErr } = await db
        .from("wa_messages")
        .update({ status: next, error_code: errorCode, updated_at: new Date().toISOString() })
        .eq("id", data.id);
      if (upErr) fail("applyStatus update", upErr);
    },

    async logOutbound(o: OutboundLog) {
      const { error } = await db.from("wa_messages").insert({
        direction: "out",
        phone_e164: o.phone,
        user_id: o.userId ?? null,
        site_id: o.siteId ?? null,
        kind: o.kind.slice(0, 40),
        template: clip(o.template, 80),
        wamid: o.result.ok ? clip(o.result.wamid, 200) : null,
        status: o.result.ok ? (o.mock ? "mock" : "sent") : "failed",
        error_code: o.result.ok ? null : clip(o.result.code, 40),
        error: o.result.ok ? null : clip(o.result.message, 300),
        body: clip(o.body, 500),
      });
      if (error) console.error("[whatsapp] log failed", error.message);
    },

    // AlertStore
    async siteMembers(siteId): Promise<MemberLike[]> {
      const { data, error } = await db.from("site_members").select("user_id, role").eq("site_id", siteId);
      if (error) fail("siteMembers", error);
      return (data ?? []).map((m) => ({ userId: m.user_id as string, role: m.role as string }));
    },

    async contactsFor(userIds): Promise<ContactLike[]> {
      if (userIds.length === 0) return [];
      const { data, error } = await db.from("wa_contacts").select("user_id, phone_e164, opted_out").in("user_id", userIds);
      if (error) fail("contactsFor", error);
      return (data ?? []).map((c) => ({ userId: c.user_id as string, phone: c.phone_e164 as string, optedOut: Boolean(c.opted_out) }));
    },

    async staffAlerts(siteId) {
      const { data, error } = await db.from("site_whatsapp_settings").select("staff_alerts").eq("site_id", siteId).maybeSingle();
      if (error) fail("staffAlerts", error);
      return Boolean(data?.staff_alerts);
    },

    async countOutbound(siteId, kind, sinceIso) {
      const { count, error } = await db
        .from("wa_messages")
        .select("id", { count: "exact", head: true })
        .eq("site_id", siteId)
        .eq("direction", "out")
        .eq("kind", kind)
        .gte("created_at", sinceIso);
      if (error) fail("countOutbound", error);
      return count ?? 0;
    },

    async lastInboundAt(phone) {
      const { data, error } = await db.from("wa_conversations").select("last_inbound_at").eq("phone_e164", phone).maybeSingle();
      if (error) fail("lastInboundAt", error);
      return (data?.last_inbound_at as string | null) ?? null;
    },

    async getConversation(phone): Promise<Conversation> {
      const { data, error } = await db.from("wa_conversations").select("site_id, state").eq("phone_e164", phone).maybeSingle();
      if (error) fail("getConversation", error);
      return { siteId: (data?.site_id as string | null) ?? null, state: ((data?.state ?? {}) as ConvoState) };
    },

    async saveConversation(phone, c) {
      const { error } = await db
        .from("wa_conversations")
        .upsert({ phone_e164: phone, site_id: c.siteId, state: c.state, updated_at: new Date().toISOString() }, { onConflict: "phone_e164" });
      if (error) fail("saveConversation", error);
    },

    async createAction(a) {
      const { data, error } = await db
        .from("wa_pending_actions")
        .insert({ phone_e164: a.phone, user_id: a.userId, site_id: a.siteId, kind: a.kind, payload: a.payload, expires_at: a.expiresAt })
        .select("id")
        .single();
      if (error || !data) fail("createAction", error);
      return data.id as string;
    },

    async transitionAction(id, from, to, payload) {
      const { data, error } = await db.rpc("wa_transition_action", { p_id: id, p_from: from, p_to: to, p_payload: payload ?? null });
      if (error) fail("transitionAction", error);
      return data === true;
    },

    async lastApplied(phone) {
      const { data, error } = await db
        .from("wa_pending_actions")
        .select("id")
        .eq("phone_e164", phone)
        .eq("kind", "edit")
        .eq("status", "done")
        .order("resolved_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) fail("lastApplied", error);
      return data ? this.getPendingAction(data.id as string) : null;
    },

    async createPendingAction(a) {
      const { data, error } = await db
        .from("wa_pending_actions")
        .insert({ phone_e164: a.phone, user_id: a.userId, site_id: a.siteId, kind: a.kind, payload: a.payload, expires_at: a.expiresAt })
        .select("id")
        .single();
      if (error || !data) fail("createPendingAction", error);
      return data.id as string;
    },
  };
}
