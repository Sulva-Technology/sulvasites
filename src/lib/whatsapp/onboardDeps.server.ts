// Server implementation of WhatsApp onboarding: email codes, account + draft site creation, publish,
// and the human handoff queue. Server only.
import type { SupabaseClient } from "@supabase/supabase-js";

import { sendSalesEmail } from "@/lib/billing/email.server";
import { normalizePhoneNg } from "@/lib/billing/identity";
import { hashSignal } from "@/lib/billing/signupSignals.server";
import { platformDomain } from "@/lib/hostSite";
import { isNotifiable, sendResend } from "@/lib/inbox/notify";
import { createTrialSite } from "@/lib/signup/createTrialSite.server";
import { withPriceList } from "@/lib/signup/ownerDetails";
import { suggestTemplates } from "@/lib/signup/suggest";
import { findUserByEmail } from "@/lib/supabase/requireSiteRole.server";
import { TEMPLATE_META } from "@/templates/meta";

import type { WaConfig } from "./cloudApi";
import { generateCode } from "./linkCodes";
import type { OnboardDeps, OnboardState } from "./onboarding";
import { platformOrigin, waSender } from "./runtime.server";
import { supabaseWaStore } from "./store.server";

/** The AI build runs inside the webhook's after() work, which shares the 60 s function limit. */
const BUILD_AI_BUDGET_MS = 30_000;

export function siteUrlFor(slug: string): string {
  return `https://${slug}.${platformDomain()}`;
}

/** Opens a handoff (once per phone while one is open) and emails the team. Never throws. */
export async function openHandoff(
  db: SupabaseClient,
  i: { phone: string; userId?: string | null; siteId?: string | null; reason: "requested" | "confused" | "onboarding" | "payment"; note: string },
): Promise<void> {
  try {
    const { data: open } = await db.from("wa_handoffs").select("id").eq("phone_e164", i.phone).eq("status", "open").limit(1).maybeSingle();
    if (open) return;
    const { error } = await db.from("wa_handoffs").insert({
      phone_e164: i.phone,
      user_id: i.userId ?? null,
      site_id: i.siteId ?? null,
      reason: i.reason,
      note: i.note.slice(0, 1000),
    });
    if (error) throw new Error(error.message);
    await sendSalesEmail(
      `WhatsApp handoff: +${i.phone}`,
      `Someone on WhatsApp needs a person.\n\nPhone: +${i.phone}\nReason: ${i.reason}\n${i.note}\n\nReply from ${platformOrigin()}/admin/whatsapp`,
    );
  } catch (err) {
    console.error("[whatsapp] handoff failed", err instanceof Error ? err.message : "error");
  }
}

export function onboardDeps(db: SupabaseClient, cfg: WaConfig): OnboardDeps {
  const store = supabaseWaStore(db);
  const send = waSender(db, cfg);
  return {
    now: () => Date.now(),
    origin: platformOrigin(),
    pepper: cfg.pepper,
    sendText: (to, body, kind) => send.text(to, body, kind),
    sendButtons: (to, body, buttons, kind) => send.buttons(to, body, buttons, kind),

    async loadState(phone) {
      const c = await store.getConversation(phone);
      const o = c.state.onboard;
      return o && typeof o === "object" ? (o as OnboardState) : null;
    },

    async saveState(phone, s) {
      const c = await store.getConversation(phone);
      const state = { ...c.state };
      if (s) state.onboard = s;
      else delete state.onboard;
      await store.saveConversation(phone, { siteId: c.siteId, state });
    },

    newCode: generateCode,

    async sendEmailCode(email, code) {
      const cfgMail = { apiKey: process.env.RESEND_API_KEY?.trim() || null, from: process.env.RESEND_FROM?.trim() || null, to: email };
      if (!isNotifiable(cfgMail)) return false;
      const text = `Your Sulva Sites code is ${code}\n\nSend it in WhatsApp to confirm your email. It expires in 15 minutes. If you didn't ask for this, ignore this email.`;
      const html = `<p>Your Sulva Sites code is</p><p style="font-size:28px;font-weight:700;letter-spacing:6px">${code}</p><p>Send it in WhatsApp to confirm your email. It expires in 15 minutes. If you didn't ask for this, ignore this email.</p>`;
      return sendResend({ apiKey: cfgMail.apiKey!, from: cfgMail.from!, to: email }, { subject: `Your Sulva Sites code: ${code}`, text, html });
    },

    async buildSite(i) {
      const secret = process.env.SIGNUP_SECRET;
      if (!secret) return { ok: false, error: "signup is not available right now" };
      // The email was verified with a code, so an existing account with it belongs to this person.
      let userId: string;
      try {
        const existing = await findUserByEmail(i.email);
        if (existing) userId = existing.userId;
        else {
          const { data, error } = await db.auth.admin.createUser({ email: i.email, email_confirm: true, app_metadata: { created_via: "whatsapp" } });
          if (error || !data.user) {
            const again = await findUserByEmail(i.email);
            if (!again) throw new Error(error?.message ?? "could not create the account");
            userId = again.userId;
          } else userId = data.user.id;
        }
      } catch (err) {
        console.error("[whatsapp] onboarding account failed", err instanceof Error ? err.message : "error");
        return { ok: false, error: "I couldn't set up your account" };
      }
      // Link before building: the number is now proven (it sent the email code), and the build may be slow.
      await store.linkPhone(userId, i.phone);

      const answers = {
        businessName: i.businessName,
        whatTheyDo: i.whatTheyDo,
        city: i.city,
        whatsapp: normalizePhoneNg(i.phone) ?? `+${i.phone}`,
        sellOnline: i.sellOnline,
      };
      const templateKey = suggestTemplates(answers)[0] ?? "t1";
      const res = await createTrialSite(db, {
        details: withPriceList({ kind: "empty" }, i.offer),
        userId,
        email: i.email,
        answers,
        templateKey,
        tier: i.sellOnline ? "commerce" : "business",
        interval: "monthly",
        deviceHash: hashSignal(`wa:${i.phone}`, secret),
        ipHash: hashSignal(`wa-net:${i.phone}`, secret),
        aiBudgetMs: BUILD_AI_BUDGET_MS,
        publish: false,
        createdVia: "whatsapp",
      });
      if (!res.ok) return { ok: false, error: res.error };
      const meta = TEMPLATE_META.find((t) => t.key === templateKey);
      return {
        ok: true,
        site: {
          siteId: res.siteId,
          slug: res.slug,
          templateKey,
          templateName: meta?.name ?? "Custom",
          siteUrl: siteUrlFor(res.slug),
          designUrl: `${platformOrigin()}/templates/${templateKey}`,
          usedAi: res.usedAi,
          notes: res.warnings,
        },
      };
    },

    async publishSite(phone, siteId) {
      const contact = await store.findContactByPhone(phone);
      if (!contact || !/^[0-9a-f-]{36}$/i.test(siteId) || (await store.memberRole(contact.userId, siteId)) !== "owner") {
        return { ok: false, error: "you don't own that site" };
      }
      const { data: site, error } = await db.from("sites").select("slug, status").eq("id", siteId).maybeSingle();
      if (error || !site) return { ok: false, error: "site not found" };
      if (site.status === "suspended") return { ok: false, error: "this site is on hold, please contact Sulva Sites" };
      if (site.status !== "published") {
        const { error: upErr } = await db.from("sites").update({ status: "published" }).eq("id", siteId).eq("status", site.status as string);
        if (upErr) return { ok: false, error: "please try again in a moment" };
      }
      return { ok: true, siteUrl: siteUrlFor(site.slug as string) };
    },

    async handoff(phone, reason, note) {
      await openHandoff(db, { phone, reason, note });
    },

    loginHelp: (email) =>
      `To use your dashboard on a computer, go to ${platformOrigin()}/forgot-password, enter ${email} and set a password.`,
  };
}
