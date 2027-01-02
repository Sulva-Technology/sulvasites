"use client";

import { useCallback, useEffect, useState } from "react";

import { isMissingTable } from "@/components/business/useTemplateKey";
import { useSitePublicUrl } from "@/components/dashboard/useSitePublicUrl";
import { btnCls, btnDangerCls, btnGhostCls, errMsg, Notice, useCardCheckout, type ShopAdminProps } from "@/components/shop-admin/common";
import PaymentSettings from "@/components/shop-admin/PaymentSettings";
import ShopAdminTabs from "@/components/shop-admin/ShopAdminTabs";
import { Card, CardHeader } from "@/components/ui/Card";
import { formatNaira } from "@/lib/booking/core";
import { formatEventWhen, lagosParts, placeOf, splitEvents, type SiteEvent } from "@/lib/events/core";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { templateSellsTickets } from "@/templates/meta";
import EventForm, { blankEvent, newType, type EventDraft, type EventPayload } from "./EventForm";

type TypeRow = { id: string; event_id: string; name: string; note: string; price_kobo: number; capacity: number | null; active: boolean };
type EventRow = Omit<SiteEvent, "tickets"> & { active: boolean };

function toDraft(e: EventRow, types: TypeRow[], copy: boolean): EventDraft {
  const start = lagosParts(e.starts_at);
  const end = e.ends_at ? lagosParts(e.ends_at) : null;
  return {
    id: copy ? undefined : e.id, name: e.name, description: e.description, venue: e.venue, address: e.address, photo: e.photo ?? "", active: copy || e.active,
    date: copy ? "" : start.date, time: start.time, endTime: end?.time ?? "", endDate: !copy && end && end.date !== start.date ? end.date : "",
    types: types.map((t) => ({ ...newType(t.name), id: copy ? undefined : t.id, note: t.note, price_kobo: t.price_kobo || null, capacity: t.capacity === null ? "" : String(t.capacity) })),
  };
}

/** Events: switch them on, add them with their tickets, and see how they sell. Staff can look and run the door. */
export default function EventsAdmin(props: ShopAdminProps & { templateKey: string }) {
  const { siteId, role, templateKey } = props;
  const canEdit = role !== "staff";
  const [enabled, setEnabled] = useState(false);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [types, setTypes] = useState<TypeRow[]>([]);
  const [taken, setTaken] = useState<Map<string, number>>(new Map());
  const [draft, setDraft] = useState<EventDraft | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "missing">("loading");
  const [now, setNow] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const siteUrl = useSitePublicUrl(siteId);
  const card = useCardCheckout(siteId);

  const load = useCallback(async () => {
    const db = supabaseBrowser();
    const [s, e, t, k] = await Promise.all([
      db.from("event_settings").select("enabled").eq("site_id", siteId).maybeSingle(),
      db.from("events").select("id, slug, name, description, starts_at, ends_at, venue, address, photo, active").eq("site_id", siteId).order("starts_at", { ascending: false }).limit(200),
      db.from("event_ticket_types").select("id, event_id, name, note, price_kobo, capacity, active").eq("site_id", siteId).eq("active", true).order("position"),
      db.rpc("event_tickets_taken", { p_site: siteId }),
    ]);
    const failed = s.error || e.error || t.error || k.error;
    if (failed && isMissingTable(failed)) return setState("missing");
    if (failed) setError(errMsg(failed));
    setEnabled(s.data?.enabled === true);
    setEvents((e.data as EventRow[] | null) ?? []);
    setTypes(((t.data as TypeRow[] | null) ?? []).map((x) => ({ ...x, price_kobo: Number(x.price_kobo) })));
    setTaken(new Map(((k.data ?? []) as Array<{ ticket_type_id: string; taken: number }>).map((r) => [r.ticket_type_id, Number(r.taken)])));
    setNow(Date.now());
    setState("ready");
  }, [siteId]);

  useEffect(() => {
    // Deferred so the effect itself never sets state.
    void Promise.resolve().then(load);
  }, [load]);

  async function run(action: () => PromiseLike<{ error: unknown }>, done: string): Promise<boolean> {
    setBusy(true);
    setError("");
    setSaved("");
    const { error: failed } = await action();
    setBusy(false);
    if (failed) {
      // Orders point at the event, so the database keeps it.
      setError((failed as { code?: string }).code === "23503" ? "People have ordered tickets for this event, so it can't be deleted. Hide it instead: press Edit and untick \"Show on the website\"." : errMsg(failed));
      return false;
    }
    setSaved(done);
    await load();
    return true;
  }

  const turn = (on: boolean) => run(
    () => supabaseBrowser().from("event_settings").upsert({ site_id: siteId, enabled: on, updated_at: new Date().toISOString() }),
    on ? "Events are on. Visitors see Events in your website menu once you have one showing." : "Events are off. Your Events page is hidden. Tickets already sold still work.",
  );
  async function save(id: string | undefined, payload: EventPayload) {
    if (await run(() => supabaseBrowser().rpc("save_event", { p_site: siteId, p_id: id ?? null, p: payload }), "Event saved.")) setDraft(null);
  }

  const heading = (
    <>
      <h1 className="mb-4 text-xl font-semibold tracking-tight text-koi-ink">Events</h1>
      <ShopAdminTabs {...props} section="events" active="overview" />
    </>
  );
  if (state === "loading") return <div>{heading}<Card><p className="text-sm text-koi-ink/60">Loading…</p></Card></div>;
  if (state === "missing") {
    return <div>{heading}<Notice kind="warn">{role === "admin" ? "Run supabase/migrations/053_events.sql in Supabase, then reload this page." : "Events aren't switched on for your website yet. Ask Sulva Sites to turn them on."}</Notice></div>;
  }

  const { upcoming, past } = splitEvents(events, now);
  const shown = events.some((e) => e.active);
  const paid = types.some((t) => t.price_kobo > 0);

  const row = (e: EventRow) => {
    const mine = types.filter((t) => t.event_id === e.id);
    return (
      <li key={e.id} className="flex flex-wrap items-start justify-between gap-3 py-4 text-sm">
        <div className="min-w-0">
          <p className="break-words font-medium text-koi-ink">{e.name}{e.active ? "" : " · hidden"}</p>
          <p className="break-words text-koi-ink/60">{[formatEventWhen(e.starts_at, e.ends_at), placeOf(e)].filter(Boolean).join(" · ")}</p>
          {mine.map((t) => (
            <p key={t.id} className="break-words text-koi-ink/60">
              {t.name}, {t.price_kobo ? formatNaira(t.price_kobo) : "free"}: <b className="text-koi-ink">{taken.get(t.id) ?? 0}</b>{t.capacity === null ? " taken" : ` of ${t.capacity} taken`}
            </p>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {enabled && e.active && siteUrl ? <a className={btnGhostCls} href={`${siteUrl}/events/${e.slug}`} target="_blank" rel="noreferrer">View</a> : null}
          {canEdit ? (
            <>
              <button type="button" className={btnGhostCls} onClick={() => setDraft(toDraft(e, mine, false))}>Edit</button>
              <button type="button" className={btnGhostCls} onClick={() => setDraft(toDraft(e, mine, true))}>Copy</button>
              <button type="button" className={btnDangerCls} disabled={busy} onClick={() => { if (window.confirm(`Delete ${e.name}?`)) void run(() => supabaseBrowser().from("events").delete().eq("id", e.id), "Event deleted."); }}>Delete</button>
            </>
          ) : null}
        </div>
      </li>
    );
  };

  return (
    <div>
      {heading}
      <div className="space-y-6">
        {error ? <Notice kind="error">{error}</Notice> : null}
        {saved ? <Notice kind="ok">{saved}</Notice> : null}
        {templateSellsTickets(templateKey) ? <Notice kind="info">Your design already sells tickets from Shop, and those keep working. Events here are separate, so list each event in one place only.</Notice> : null}
        {!canEdit ? null : enabled ? (
          <Notice kind="info">
            {shown ? <>Your Events page is live, under <b>Events</b> in your website menu.{siteUrl ? <> <a className="font-medium underline" href={`${siteUrl}/events`} target="_blank" rel="noreferrer">See it</a></> : null}</> : "Events are on. Add your first event and your Events page appears in your website menu."}
            {" "}To show the next ones on another page, open the editor and add the &ldquo;Upcoming events&rdquo; section.{" "}
            <button type="button" className="font-medium underline" disabled={busy} onClick={() => void turn(false)}>Turn events off</button>
          </Notice>
        ) : (
          <Notice kind="warn">
            <p className="font-medium">Visitors can&apos;t see your events yet.</p>
            <p className="mt-1">Turn events on to get an Events page with tickets, in your website&apos;s own design.</p>
            <button type="button" className={`${btnCls} mt-3`} disabled={busy} onClick={() => void turn(true)}>Turn on events</button>
          </Notice>
        )}

        {draft ? (
          <Card>
            <CardHeader title={draft.id ? "Edit event" : "New event"} description="Times are Nigerian time. Ticket sales stop when the event ends." />
            <EventForm key={draft.id ?? draft.name} siteId={siteId} initial={draft} busy={busy} onSave={(id, p) => void save(id, p)} onClose={() => setDraft(null)} />
          </Card>
        ) : null}

        <Card>
          <CardHeader title="Coming up" description="Tickets count as taken once paid, or for 20 minutes while someone is paying."
            action={canEdit && !draft ? <button type="button" className={btnCls} onClick={() => setDraft(blankEvent())}>Add event</button> : undefined} />
          {upcoming.length ? <ul className="divide-y divide-koi-ink/10">{upcoming.map(row)}</ul> : <p className="text-sm text-koi-ink/60">Nothing coming up.</p>}
        </Card>
        {past.length ? <Card><CardHeader title="Past events" description="Copy one to run it again." /><ul className="divide-y divide-koi-ink/10">{past.map(row)}</ul></Card> : null}

        {canEdit && paid ? (
          <div className="space-y-3">
            <Notice kind="info">
              {card
                ? "Paid tickets are paid online through Paystack. Set up where the money goes below. Until then, buyers message your WhatsApp number to pay, and you press \"Mark completed\" on their order to give them their tickets."
                : "On your plan, buyers message your WhatsApp number to pay, and you press \"Mark completed\" on their order to give them their tickets. Upgrade under Billing to take card payments."}
            </Notice>
            {card ? <PaymentSettings siteId={siteId} basePath={props.basePath} role={role} bare /> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
