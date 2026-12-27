"use client";

import { useCallback, useEffect, useState } from "react";

import { apiFetch, Notice } from "@/components/shop-admin/common";
import { PillButton } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { SelectField, TextField } from "@/components/ui/Field";
import { StatusPill } from "@/components/ui/StatusPill";
import { dateLabel, HANDOVER_DAYS, type HandoverBilling, type HandoverStatus } from "@/lib/handover/core";
import { formatNaira, isPromoActive, monthlyPrice, OFFERED_TIERS, PLAN_INFO, TRIAL_DAYS, type Tier } from "@/lib/marketing/pricing";

type Handover = {
  email: string; tier: Tier; billing: HandoverBilling; status: HandoverStatus;
  sentAt: string; expiresAt: string; acceptedAt: string | null; expired: boolean;
};
type State = { installed: boolean; hasOwnPlan: boolean; handover: Handover | null };

const terms = (h: Handover) => (h.billing === "managed" ? "billed by us" : `${TRIAL_DAYS}-day trial, then ${PLAN_INFO[h.tier].name}`);

/** Emails a finished site to the client, who becomes its owner when they accept. */
export default function HandoverCard({ siteId, published }: { siteId: string; published: boolean }) {
  const path = `/api/admin/sites/${encodeURIComponent(siteId)}/handover`;
  const [state, setState] = useState<State | null>(null);
  const [email, setEmail] = useState("");
  const [tier, setTier] = useState<Tier>("business");
  const [billing, setBilling] = useState<HandoverBilling>("trial");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "error" | "ok"; text: string } | null>(null);

  const load = useCallback(() => apiFetch<State>(path).then((r) => r, () => null).then((res) => {
    if (res?.ok) setState(res.data);
    else setMsg({ kind: "error", text: res?.data.error ?? "Could not load this. Refresh the page to try again." });
  }), [path]);
  useEffect(() => { void load(); }, [load]);

  async function run(init: RequestInit, done: string) {
    setBusy(true);
    setMsg(null);
    const res = await apiFetch<object>(path, init).catch(() => null);
    setMsg(res?.ok ? { kind: "ok", text: done } : { kind: "error", text: res?.data.error ?? "Could not reach the server. Please try again." });
    if (res?.ok) setEditing(false);
    await load();
    setBusy(false);
  }
  const send = (i: { email: string; tier: Tier; billing: HandoverBilling }) =>
    run({ method: "POST", body: JSON.stringify(i) }, `Sent to ${i.email.trim()}.`);

  const h = state?.handover ?? null;
  const waiting = h?.status === "waiting";
  // An accepted "billed by us" site has no plan of its own, so only the handover says it is done.
  const showForm = state && state.installed && !state.hasOwnPlan && h?.status !== "accepted" && (!waiting || editing);
  const promo = isPromoActive();

  return (
    <Card>
      <CardHeader
        title="Send to client"
        description="Email this site to your client. It becomes theirs when they accept, and you keep your access."
        action={h && !(waiting && editing) ? (
          <StatusPill tone={h.status === "accepted" ? "live" : h.expired ? "warn" : "draft"}>
            {h.status === "accepted" ? "Accepted" : h.expired ? "Expired" : "Waiting"}
          </StatusPill>
        ) : undefined}
      />

      {!state && !msg ? <p className="text-sm text-koi-ink/60">Loading…</p> : null}
      {state && !state.installed ? <Notice kind="warn">Run database migration 047 to switch this on.</Notice> : null}

      {h?.status === "accepted" ? (
        <p className="text-sm text-koi-ink/75">{h.email} took control on {dateLabel(h.acceptedAt ?? h.sentAt)} ({terms(h)}).</p>
      ) : state?.hasOwnPlan ? (
        <p className="text-sm text-koi-ink/75">This site already has its own plan. To give more people access, use Team below.</p>
      ) : null}

      {h && waiting && !editing && !state?.hasOwnPlan ? (
        <div className="space-y-4">
          <p className="text-sm text-koi-ink/75">
            Sent to <strong className="break-all">{h.email}</strong> on {dateLabel(h.sentAt)} ({terms(h)}).{" "}
            {h.expired ? "The link expired before they used it." : `The link works until ${dateLabel(h.expiresAt)}.`}
          </p>
          <div className="flex flex-wrap gap-2">
            <PillButton size="sm" arrow={false} loading={busy} onClick={() => send(h)}>Send again</PillButton>
            <PillButton size="sm" variant="quiet" disabled={busy} onClick={() => {
              setEmail(h.email);
              setTier(h.tier);
              setBilling(h.billing);
              setMsg(null);
              setEditing(true);
            }}>Change details</PillButton>
            <PillButton size="sm" variant="quiet" disabled={busy} onClick={() => run({ method: "DELETE" }, "Cancelled. The link no longer works.")}>Cancel</PillButton>
          </div>
        </div>
      ) : null}

      {showForm ? (
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void send({ email, tier, billing }); }}>
          <div className="sm:col-span-2">
            <TextField label="Client's email" type="email" required autoComplete="off" placeholder="client@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <SelectField label="How they pay" value={billing} onChange={(e) => setBilling(e.target.value as HandoverBilling)}
            hint={billing === "trial" ? "The trial starts when they accept. The site pauses if they don't pick a plan." : "They can't pay online, and the site has no plan limits."}>
            <option value="trial">{TRIAL_DAYS}-day free trial, then they pay online</option>
            <option value="managed">They pay me directly</option>
          </SelectField>
          {billing === "trial" ? (
            <SelectField label="Plan" value={tier} onChange={(e) => setTier(e.target.value as Tier)} hint="They can change it from their dashboard.">
              {OFFERED_TIERS.map((t) => <option key={t} value={t}>{PLAN_INFO[t].name}, {formatNaira(monthlyPrice(t, promo))} a month</option>)}
            </SelectField>
          ) : null}
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <PillButton type="submit" loading={busy} disabled={!published}>{busy ? "Sending…" : "Send to client"}</PillButton>
            {editing ? <PillButton variant="quiet" disabled={busy} onClick={() => setEditing(false)}>Back</PillButton> : null}
            <span className="text-xs text-koi-ink/60">
              {published ? `The link works for ${HANDOVER_DAYS} days.${editing ? " The earlier link will stop working." : ""}` : "Publish the site first, so your client can see it."}
            </span>
          </div>
        </form>
      ) : null}

      {msg ? <div className="mt-4"><Notice kind={msg.kind}>{msg.text}</Notice></div> : null}
    </Card>
  );
}
