"use client";

import { useCallback, useEffect, useState } from "react";

import { apiFetch, btnCls, btnGhostCls, cardCls, inputCls, Notice } from "@/components/shop-admin/common";
import { useShellHero } from "@/components/ui/AppShell";
import { PageHero } from "@/components/ui/PageHero";
import { pct, type Scorecard } from "@/lib/whatsapp/scorecard";

type Msg = { direction: "in" | "out"; kind: string; body: string | null; status: string | null; created_at: string };
type Handoff = {
  id: string; phone: string; masked: string; reason: string; note: string | null; siteId: string | null;
  createdAt: string; canReply: boolean; messages: Msg[];
};
type Overview = {
  mode: "live" | "mock"; scorecard: Scorecard; handoffs: Handoff[];
  handoffTotal: number;
  handoffsHasNext: boolean;
  eventReview: { count: number; items: Array<{ id: number; time: string; phone: string | null }> } | null;
};

export default function AdminWhatsAppPage() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  useShellHero(<PageHero title="WhatsApp" accent="bot" subtitle="This week's scorecard, people waiting for a human, and the test chat." />);

  const [version, setVersion] = useState(0);
  const [handoffPage, setHandoffPage] = useState(0);
  const load = useCallback(async () => setVersion((v) => v + 1), []);

  useEffect(() => {
    let cancelled = false;
    const run = () =>
      apiFetch<Overview>(`/api/admin/whatsapp?page=${handoffPage}`).then((r) => {
        if (cancelled) return;
        if (!r.ok) setError(r.data.error ?? "Could not load.");
        else {
          setError(null);
          setData(r.data);
        }
      });
    void run();
    const t = setInterval(() => void run(), 30_000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [version, handoffPage]);

  function openHandoffPage(page: number) {
    setData(null);
    setHandoffPage(page);
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {error ? <Notice kind="error">{error}</Notice> : null}
      {data === null && !error ? <p className="text-sm">Loading…</p> : null}
      {data ? (
        <>
          {data.mode === "mock" ? (
            <Notice kind="warn">Test mode: nothing is sent to WhatsApp. Set WA_PHONE_NUMBER_ID and WA_ACCESS_TOKEN to go live.</Notice>
          ) : null}
          <ScorecardCard s={data.scorecard} />
          {data.eventReview === null ? <Notice kind="warn">WhatsApp event review is unavailable.</Notice> : null}
          {data.eventReview && data.eventReview.count > 0 ? (
            <section className={cardCls}>
              <h2 className="font-semibold">Events needing review ({data.eventReview.count})</h2>
              <p className="mt-1 text-sm text-koi-ink/60">These events were not automatically replayed because an action might already have happened.</p>
              <ul className="mt-3 space-y-1 text-sm">
                {data.eventReview.items.map((item) => (
                  <li key={item.id}>Event {item.id} · {item.phone ?? "Delivery status"} · {new Date(item.time).toLocaleString()}</li>
                ))}
              </ul>
            </section>
          ) : null}
          <section className={cardCls}>
            <h2 className="text-lg font-semibold tracking-tight text-koi-ink">Waiting for a person ({data.handoffTotal})</h2>
            {data.handoffs.length === 0 ? <p className="mt-2 text-sm text-koi-ink/60">No handoffs on this page.</p> : null}
            <div className="mt-4 space-y-4">
              {data.handoffs.map((h) => (
                <HandoffCard key={h.id} h={h} onChange={load} />
              ))}
            </div>
            {handoffPage > 0 || data.handoffsHasNext ? (
              <nav aria-label="Handoff pages" className="mt-3 flex items-center gap-2 text-sm">
                <button type="button" className={btnGhostCls} disabled={handoffPage === 0} onClick={() => openHandoffPage(handoffPage - 1)}>Previous</button>
                <span>Page {handoffPage + 1}</span>
                <button type="button" className={btnGhostCls} disabled={!data.handoffsHasNext} onClick={() => openHandoffPage(handoffPage + 1)}>Next</button>
              </nav>
            ) : null}
          </section>
          {data.mode === "mock" ? <Simulator /> : null}
        </>
      ) : null}
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl bg-koi-paper p-4 ring-1 ring-koi-ink/5">
      <p className="text-xs uppercase tracking-wide text-koi-ink/50">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-koi-ink">{value}</p>
      {hint ? <p className="mt-1 text-xs text-koi-ink/50">{hint}</p> : null}
    </div>
  );
}

function ScorecardCard({ s }: { s: Scorecard }) {
  return (
    <section className={cardCls}>
      <h2 className="text-lg font-semibold tracking-tight text-koi-ink">Weekly scorecard</h2>
      <p className="mt-1 text-sm text-koi-ink/60">Last 7 days. Trial-to-paid counts all sites by where they were created.</p>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Linked owners" value={String(s.linkedOwners)} />
        <Stat label="Messages per owner" value={s.messagesPerOwner === null ? "-" : String(s.messagesPerOwner)} />
        <Stat label="Alert delivery" value={pct(s.alertDeliveryRate)} hint="Gate: above 95%" />
        <Stat label="Edits approved" value={pct(s.editSuccessRate)} hint="Gate: 70% first try" />
        <Stat label="Undo rate" value={pct(s.undoRate)} hint="Undone ÷ approved" />
        <Stat
          label="Cost per owner"
          value={s.costPerOwnerNgn === null ? "-" : `₦${s.costPerOwnerNgn.toLocaleString()}`}
          hint={`${s.paidTemplates} paid templates${s.costPerOwnerNgn === null ? " (set WA_TEMPLATE_COST_NGN)" : ""}`}
        />
        <Stat label="Trial → paid (WhatsApp)" value={pct(s.trialToPaid.whatsapp)} />
        <Stat label="Trial → paid (dashboard)" value={pct(s.trialToPaid.dashboard)} />
      </div>
    </section>
  );
}

function HandoffCard({ h, onChange }: { h: Handoff; onChange: () => Promise<void> }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await apiFetch("/api/admin/whatsapp/handoffs", { method: "POST", body: JSON.stringify({ id: h.id, text }) });
    setBusy(false);
    if (!r.ok) return setError(r.data.error ?? "Not sent.");
    setText("");
    await onChange();
  }

  async function close() {
    setBusy(true);
    const r = await apiFetch("/api/admin/whatsapp/handoffs", { method: "PATCH", body: JSON.stringify({ id: h.id }) });
    setBusy(false);
    if (!r.ok) return setError(r.data.error ?? "Could not close.");
    await onChange();
  }

  return (
    <div className="rounded-2xl p-4 ring-1 ring-koi-ink/10">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium text-koi-ink">
            <a href={`https://wa.me/${h.phone}`} target="_blank" rel="noopener noreferrer">{h.masked}</a>
            <span className="ml-2 text-sm text-koi-ink/60">{h.reason}</span>
          </p>
          <p className="text-xs text-koi-ink/60">
            {new Date(h.createdAt).toLocaleString()}
            {h.note ? ` · ${h.note}` : ""}
            {h.siteId ? <> · <a className="underline" href={`/admin/sites/${h.siteId}`}>site</a></> : null}
          </p>
        </div>
        <button type="button" className={btnGhostCls} onClick={close} disabled={busy}>
          Hand back to bot
        </button>
      </div>
      <div className="mt-3 max-h-72 space-y-1.5 overflow-y-auto rounded-xl bg-koi-paper p-3 text-sm">
        {h.messages.map((m, i) => (
          <div key={i} className={m.direction === "in" ? "text-koi-ink" : "text-right text-koi-ink/70"}>
            <span className="inline-block max-w-[85%] whitespace-pre-wrap rounded-xl bg-white px-3 py-1.5 ring-1 ring-koi-ink/5">
              {m.body ?? `[${m.kind}]`}
            </span>
          </div>
        ))}
      </div>
      {error ? <div className="mt-2"><Notice kind="error">{error}</Notice></div> : null}
      {h.canReply ? (
        <form onSubmit={send} className="mt-3 flex gap-2">
          <input className={inputCls} value={text} onChange={(e) => setText(e.target.value)} placeholder="Reply on WhatsApp…" maxLength={4000} />
          <button type="submit" className={btnCls} disabled={busy || !text.trim()}>Send</button>
        </form>
      ) : (
        <p className="mt-3 text-xs text-koi-ink/60">Their last message is over 24 hours old, so WhatsApp won&apos;t deliver a free reply. Call or email them.</p>
      )}
    </div>
  );
}

function Simulator() {
  const [from, setFrom] = useState("2348000000001");
  const [text, setText] = useState("");
  const [log, setLog] = useState<Array<{ who: "you" | "bot"; text: string }>>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(payload: { text?: string; button?: string }) {
    setBusy(true);
    setError(null);
    setLog((l) => [...l, { who: "you", text: payload.text ?? `[button] ${payload.button}` }]);
    const r = await apiFetch<{ replies: Array<{ body: string | null; kind: string }> }>("/api/admin/whatsapp/simulate", {
      method: "POST",
      body: JSON.stringify({ from, ...payload }),
    });
    setBusy(false);
    if (!r.ok) return setError(r.data.error ?? "Failed.");
    setLog((l) => [...l, ...(r.data.replies ?? []).map((m) => ({ who: "bot" as const, text: m.body ?? `[${m.kind}]` }))]);
  }

  return (
    <section className={cardCls}>
      <h2 className="text-lg font-semibold tracking-tight text-koi-ink">Test chat</h2>
      <p className="mt-1 text-sm text-koi-ink/60">
        Sends a pretend WhatsApp message through the real bot and database. Buttons: type the id the bot logged, e.g. onb:start, approve:&lt;id&gt;.
      </p>
      <label className="mt-3 block text-sm">
        From number
        <input className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)} />
      </label>
      <div className="mt-3 max-h-96 space-y-1.5 overflow-y-auto rounded-xl bg-koi-paper p-3 text-sm">
        {log.length === 0 ? <p className="text-koi-ink/50">Say hi to start.</p> : null}
        {log.map((m, i) => (
          <div key={i} className={m.who === "you" ? "text-right" : ""}>
            <span className="inline-block max-w-[85%] whitespace-pre-wrap rounded-xl bg-white px-3 py-1.5 ring-1 ring-koi-ink/5">{m.text}</span>
          </div>
        ))}
      </div>
      {error ? <div className="mt-2"><Notice kind="error">{error}</Notice></div> : null}
      <form
        className="mt-3 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const t = text.trim();
          if (!t) return;
          setText("");
          void send(/^(onb|approve|skip|undo|site|done):|^agent$/.test(t) ? { button: t } : { text: t });
        }}
      >
        <input className={inputCls} value={text} onChange={(e) => setText(e.target.value)} placeholder="Message or button id…" />
        <button type="submit" className={btnCls} disabled={busy}>Send</button>
      </form>
    </section>
  );
}
