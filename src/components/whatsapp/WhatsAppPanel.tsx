"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { apiFetch, Badge, btnCls, btnDangerCls, btnGhostCls, cardCls, Notice } from "@/components/shop-admin/common";
import { ALERTS_VISIBLE } from "@/lib/whatsapp/alerts";

type Status = {
  role: "owner" | "staff" | "admin";
  mode: "live" | "mock";
  configured: boolean;
  linked: { phone: string; optedOut: boolean; linkedAt: string } | null;
  staffAlerts: boolean;
  alerts: { used: number; cap: number | null };
};

type LinkCode = { code: string; deepLink: string; expiresAt: string; number: string };

function useCountdown(until: string | null): number {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!until) return;
    const tick = () => setLeft(Math.max(0, Math.round((Date.parse(until) - Date.now()) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [until]);
  return until ? left : 0;
}

export default function WhatsAppPanel({ siteId }: { siteId: string }) {
  const api = `/api/sites/${encodeURIComponent(siteId)}/whatsapp`;
  const [status, setStatus] = useState<Status | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [link, setLink] = useState<LinkCode | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [aiUsage, setAiUsage] = useState<{ used: number; limit: number | null } | null>(null);
  const left = useCountdown(link?.expiresAt ?? null);
  const wasLinked = useRef(false);

  const load = useCallback(async () => {
    const res = await apiFetch<Status>(api);
    if (!res.ok) {
      setLoadError(res.data.error ?? "Could not load WhatsApp settings.");
      return null;
    }
    setLoadError(null);
    setStatus(res.data);
    return res.data;
  }, [api]);

  useEffect(() => {
    void load().then(async (s) => {
      wasLinked.current = Boolean(s?.linked);
      if (s && s.role !== "staff") {
        const r = await apiFetch<{ usage?: { used: number; limit: number | null } }>(`/api/sites/${encodeURIComponent(siteId)}/assistant`);
        if (r.ok && r.data.usage) setAiUsage(r.data.usage);
      }
    });
  }, [load, siteId]);

  // While a code is showing, poll until the webhook links the number.
  useEffect(() => {
    if (!link || left === 0) return;
    const t = setInterval(async () => {
      const s = await load();
      if (s?.linked && !wasLinked.current) {
        wasLinked.current = true;
        setLink(null);
        setOk(ALERTS_VISIBLE ? "Your WhatsApp is linked. New enquiries and bookings will arrive there." : "Your WhatsApp is linked.");
      }
    }, 3000);
    return () => clearInterval(t);
  }, [link, left, load]);

  async function createCode() {
    setError(null);
    setOk(null);
    setBusy(true);
    try {
      wasLinked.current = Boolean(status?.linked);
      const res = await apiFetch<LinkCode>(`${api}/link`, { method: "POST" });
      if (!res.ok) {
        setError(res.data.error ?? "Could not create a code.");
        return;
      }
      setLink(res.data);
    } finally {
      setBusy(false);
    }
  }

  async function unlink() {
    if (!window.confirm(ALERTS_VISIBLE ? "Stop WhatsApp alerts and unlink this number?" : "Unlink this number?")) return;
    setError(null);
    setOk(null);
    setBusy(true);
    try {
      const res = await apiFetch(`${api}/link`, { method: "DELETE" });
      if (!res.ok) {
        setError(res.data.error ?? "Could not unlink.");
        return;
      }
      wasLinked.current = false;
      setOk("WhatsApp unlinked.");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function toggleStaff(next: boolean) {
    setError(null);
    setBusy(true);
    try {
      const res = await apiFetch(api, { method: "PATCH", body: JSON.stringify({ staffAlerts: next }) });
      if (!res.ok) {
        setError(res.data.error ?? "Could not save.");
        return;
      }
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (loadError) return <Notice kind="error">{loadError}</Notice>;
  if (!status) return <section className={cardCls}><p className="text-sm text-koi-ink/60">Loading…</p></section>;

  const isOwner = status.role === "owner" || status.role === "admin";
  const prettyNumber = link ? `+${link.number}` : "";

  return (
    <div className="space-y-6">
      <section className={cardCls}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold tracking-tight text-koi-ink">{ALERTS_VISIBLE ? "WhatsApp alerts" : "Your WhatsApp number"}</h2>
          {status.linked ? (
            <Badge tone={status.linked.optedOut ? "amber" : "green"}>{status.linked.optedOut ? "Paused" : "Linked"}</Badge>
          ) : (
            <Badge tone="gray">Not linked</Badge>
          )}
        </div>
        <p className="mt-1 text-sm text-koi-ink/60">
          {ALERTS_VISIBLE
            ? "Get every new enquiry and booking on WhatsApp, with a button to reply to the customer and one to mark it done."
            : "Link your number to edit your site by chat."}
        </p>

        {status.mode === "mock" && status.role === "admin" ? (
          <div className="mt-4">
            <Notice kind="warn">
              WhatsApp is in test mode: messages are logged, not sent. Set the WA_* environment variables to go live.
            </Notice>
          </div>
        ) : null}

        <div className="mt-4 space-y-3">
          {error ? <Notice kind="error">{error}</Notice> : null}
          {ok ? <Notice kind="ok">{ok}</Notice> : null}

          {status.linked ? (
            <div className="space-y-3">
              <p className="text-sm text-koi-ink">
                Linked number: <span className="font-medium">{status.linked.phone}</span>
              </p>
              {status.linked.optedOut ? (
                <Notice kind="warn">Messages are paused because you sent STOP. Send START to the Sulva Sites number to turn them back on.</Notice>
              ) : (
                <p className="text-sm text-koi-ink/60">Send STOP to the Sulva Sites number any time to pause messages from us.</p>
              )}
              {ALERTS_VISIBLE && !isOwner && !status.staffAlerts ? (
                <Notice kind="info">Your site owner hasn&apos;t turned on staff alerts for this site yet.</Notice>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <button type="button" className={btnGhostCls} onClick={createCode} disabled={busy}>
                  Link a different number
                </button>
                <button type="button" className={btnDangerCls} onClick={unlink} disabled={busy}>
                  Unlink
                </button>
              </div>
            </div>
          ) : !link ? (
            <button type="button" className={btnCls} onClick={createCode} disabled={busy || !status.configured}>
              Link WhatsApp
            </button>
          ) : null}

          {!status.configured && !status.linked ? (
            <p className="text-sm text-koi-ink/60">WhatsApp linking opens soon. We&apos;ll let you know.</p>
          ) : null}

          {link && left > 0 ? (
            <div className="rounded-2xl bg-koi-paper p-4 ring-1 ring-koi-ink/5">
              <p className="text-sm text-koi-ink">
                Send this code from the phone you want to link. It expires in {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}.
              </p>
              <p className="mt-3 font-mono text-3xl font-semibold tracking-[0.3em] text-koi-ink">{link.code}</p>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <a href={link.deepLink} target="_blank" rel="noopener noreferrer" className={btnCls}>
                  Open WhatsApp
                </a>
                <span className="text-sm text-koi-ink/60">
                  Or send <span className="font-mono">LINK {link.code}</span> to {prettyNumber}
                </span>
              </div>
              <p className="mt-3 text-xs text-koi-ink/50">Waiting for your message…</p>
            </div>
          ) : link ? (
            <Notice kind="warn">
              That code expired.{" "}
              <button type="button" className="underline" onClick={createCode} disabled={busy}>
                Get a new one
              </button>
            </Notice>
          ) : null}
        </div>
      </section>

      {isOwner ? (
        <section className={cardCls}>
          <h2 className="text-lg font-semibold tracking-tight text-koi-ink">Edit your site by chat</h2>
          <p className="mt-1 text-sm text-koi-ink/60">
            Once linked, message the Sulva Sites number to change your website. Nothing changes until you tap Approve, and every change has an Undo button.
          </p>
          <ul className="mt-3 space-y-1 text-sm text-koi-ink">
            <li>“Change my opening hours to 9am to 6pm”</li>
            <li>“Add a FAQ about delivery”</li>
            <li>A photo with the caption “add this to the gallery”</li>
            <li>A voice note, if you prefer talking to typing</li>
          </ul>
          <p className="mt-3 text-sm text-koi-ink/60">
            Commands: SITE to switch site, UNDO for the last change, NEW for a fresh chat, AGENT for a person.
          </p>
          {aiUsage ? (
            <p className="mt-3 text-sm text-koi-ink/60">
              AI edits this month (dashboard and WhatsApp together): <span className="font-medium text-koi-ink">{aiUsage.used}</span>
              {aiUsage.limit !== null ? ` of ${aiUsage.limit}` : ""}
            </p>
          ) : null}
        </section>
      ) : null}

      {ALERTS_VISIBLE && isOwner ? (
        <section className={cardCls}>
          <h2 className="text-lg font-semibold tracking-tight text-koi-ink">Site settings</h2>
          <label className="mt-3 flex items-start gap-3 text-sm text-koi-ink">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4"
              checked={status.staffAlerts}
              disabled={busy}
              onChange={(e) => void toggleStaff(e.target.checked)}
            />
            <span>
              Staff WhatsApp alerts
              <span className="block text-koi-ink/60">Staff who link their own WhatsApp also get enquiry and booking alerts.</span>
            </span>
          </label>
          <p className="mt-4 text-sm text-koi-ink/60">
            Alerts this month: <span className="font-medium text-koi-ink">{status.alerts.used}</span>
            {status.alerts.cap !== null ? ` of ${status.alerts.cap}` : ""}
            {status.alerts.cap !== null && status.alerts.used >= status.alerts.cap ? " (limit reached; email alerts continue)" : ""}
          </p>
        </section>
      ) : null}
    </div>
  );
}
