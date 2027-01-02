"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

import ImageField, { SiteImageProvider } from "@/components/page-editor/ImageField";
import { apiFetch, Badge, btnCls, btnGhostCls, inputCls, Notice, errMsg } from "@/components/shop-admin/common";
import PaymentSettings from "@/components/shop-admin/PaymentSettings";
import RefundControl from "@/components/shop-admin/RefundControl";
import { Card, CardHeader } from "@/components/ui/Card";
import { bookingWhatsAppLink, cleanHours, DAY_KEYS, DEFAULT_SETTINGS, formatNaira, formatWhen, type BookingKind, type BookingSettings, type DayKey } from "@/lib/booking/core";
import { useSitePublicUrl } from "@/components/dashboard/useSitePublicUrl";
import { supabaseBrowser } from "@/lib/supabase/browser";

type Resource = {
  id?: string;
  kind: BookingKind;
  name: string;
  description: string;
  price_kobo: number;
  duration_minutes: number;
  capacity: number;
  max_guests: number;
  photo: string | null;
  active: boolean;
};

type Booking = {
  id: string;
  reference: string;
  resource_name: string;
  kind: BookingKind;
  starts_at: string;
  ends_at: string;
  units: number;
  guests: number;
  name: string;
  phone: string;
  email: string | null;
  total_kobo: number;
  deposit_kobo: number;
  status: string;
  payment_status: string;
  needs_refund: boolean;
  hold_expires_at: string | null;
  payment_mode: string | null;
  refund_reference?: string | null;
  refunded_at?: string | null;
};

const DAY_LABELS: Record<DayKey, string> = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" };

const blank = (kind: BookingKind): Resource => ({
  kind, name: "", description: "", price_kobo: 0, duration_minutes: 60, capacity: 1, max_guests: kind === "room" ? 2 : 1, photo: null, active: true,
});

export default function BookingAdmin({ siteId, role, templateKey }: { siteId: string; role: "owner" | "staff" | "admin"; templateKey: string }) {
  const canEdit = role !== "staff";
  const [settings, setSettings] = useState<BookingSettings>(DEFAULT_SETTINGS);
  const [resources, setResources] = useState<Resource[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [draft, setDraft] = useState<Resource | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [loadedAt, setLoadedAt] = useState(0);
  const [saved, setSaved] = useState("");
  const [business, setBusiness] = useState("");
  /** Whether visitors can book now: what is stored, not what is ticked. */
  const [live, setLive] = useState(false);
  const siteUrl = useSitePublicUrl(siteId);

  const load = useCallback(async () => {
    const db = supabaseBrowser();
    const since = new Date(Date.now() - 86_400_000).toISOString();
    const [s, r, b, p] = await Promise.all([
      db.from("booking_settings").select("*").eq("site_id", siteId).maybeSingle(),
      db.from("booking_resources").select("*").eq("site_id", siteId).order("position").order("created_at"),
      db.from("bookings").select("*").eq("site_id", siteId).gte("ends_at", since).order("starts_at").limit(200),
      db.from("business_profiles").select("business_name").eq("site_id", siteId).maybeSingle(),
    ]);
    setBusiness(String(p.data?.business_name ?? ""));
    const failed = s.error || r.error || b.error;
    if (failed) setError(errMsg(failed));
    if (s.data) setSettings({ ...(s.data as BookingSettings), hours: cleanHours(s.data.hours) });
    setLive(s.data?.enabled === true);
    setResources((r.data as Resource[]) ?? []);
    setBookings((b.data as Booking[]) ?? []);
    setLoadedAt(Date.now());
    setLoading(false);
  }, [siteId]);

  useEffect(() => {
    // Deferred so the effect itself never sets state.
    void Promise.resolve().then(load);
  }, [load]);

  async function run(action: () => PromiseLike<{ error: unknown }>, done: string) {
    setError("");
    setSaved("");
    const { error: failed } = await action();
    if (failed) return setError(errMsg(failed));
    setSaved(done);
    await load();
  }

  const bookable = resources.some((r) => r.active);

  function saveSettings(enabled: boolean) {
    const { hours, slot_minutes, notice_hours, window_days, deposit_percent, auto_confirm, check_in_time, check_out_time, policy } = settings;
    void run(
      () => supabaseBrowser().from("booking_settings").upsert({
        site_id: siteId, enabled, hours: cleanHours(hours), slot_minutes, notice_hours, window_days, deposit_percent, auto_confirm, check_in_time, check_out_time, policy,
        updated_at: new Date().toISOString(),
      }),
      enabled && !live && bookable ? "Online booking is on. Visitors now see Book in your website menu." : "Booking settings saved.",
    );
  }

  async function saveResource(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const { id, kind, name, description, price_kobo, duration_minutes, capacity, max_guests, photo, active } = draft;
    if (photo?.trim() && !/^https:\/\//.test(photo.trim())) return setError("Upload a photo, or use a link that starts with https://");
    const row = { site_id: siteId, kind, name: name.trim(), description, price_kobo, duration_minutes, capacity, max_guests, photo: photo?.trim() || null, active };
    const table = supabaseBrowser().from("booking_resources");
    await run(() => (id ? table.update(row).eq("id", id) : table.insert(row)), "Saved.");
    setDraft(null);
  }

  const patch = (p: Partial<BookingSettings>) => setSettings((s) => ({ ...s, ...p }));
  const edit = (p: Partial<Resource>) => setDraft((d) => (d ? { ...d, ...p } : d));
  const setStatus = (id: string, status: string) =>
    run(() => supabaseBrowser().from("bookings").update({ status }).eq("id", id), "Booking updated.");

  async function confirmBooking(b: Booking) {
    setError("");
    setSaved("");
    const { error: failed } = await supabaseBrowser().from("bookings").update({ status: "confirmed" }).eq("id", b.id);
    if (failed) return setError(errMsg(failed));
    setSaved(`Booking confirmed. ${await tellCustomer(b)}`);
    await load();
  }

  async function cancelBooking(b: Booking) {
    if (!window.confirm("Cancel this booking?")) return;
    setError("");
    setSaved("");
    const { error: failed } = await supabaseBrowser().from("bookings").update({ status: "cancelled" }).eq("id", b.id);
    if (failed) return setError(errMsg(failed));
    // Someone who never paid to hold the slot, or whose visit has passed, has nothing to be told.
    const told = b.status !== "held" && Date.parse(b.ends_at) > loadedAt ? ` ${await tellCustomer(b)}` : "";
    const deposit = b.payment_status === "paid" ? " They paid a deposit: if you owe it back, press Refund on the booking below." : "";
    setSaved(`Booking cancelled.${told}${deposit}`);
    await load();
  }

  const onRefund = useCallback((r: { kind: "ok" | "error"; text: string; changed: boolean }) => {
    setError(r.kind === "error" ? r.text : "");
    setSaved(r.kind === "ok" ? r.text : "");
    if (r.changed) void load();
  }, [load]);

  /** Emails the customer about the booking's new status, and says what the owner should do when that isn't possible. */
  async function tellCustomer(b: Booking): Promise<string> {
    if (!b.email) return "They left no email, so send them the WhatsApp message on their booking below.";
    const res = await apiFetch<{ sent?: boolean }>(`/api/sites/${siteId}/bookings/${b.reference}/confirmation`, { method: "POST" })
      .catch(() => null);
    return res?.data.sent ? `We've emailed ${b.email}.` : "The email didn't send, so send them the WhatsApp message on their booking below.";
  }

  if (loading) return <Card><p className="text-sm text-koi-ink/60">Loading…</p></Card>;

  const hasRooms = resources.some((r) => r.kind === "room");
  const hasServices = resources.some((r) => r.kind === "service");
  const defaultKind: BookingKind = templateKey === "t18" ? "room" : "service";

  return (
    <div className="space-y-6">
      {error ? <Notice kind="error">{error}</Notice> : null}
      {saved ? <Notice kind="ok">{saved}</Notice> : null}

      {!canEdit ? null : live && bookable ? (
        <Notice kind="info">
          Your Book page is live. Visitors reach it from <b>Book</b> in your website menu.
          {siteUrl ? <> <a className="font-medium underline" href={`${siteUrl}/book`} target="_blank" rel="noreferrer">See your Book page</a></> : null}
        </Notice>
      ) : (
        <Notice kind="warn">
          <p className="font-medium">Visitors can&apos;t see your Book page yet.</p>
          {bookable ? (
            <>
              <p className="mt-1">Check your opening hours below, then turn it on. &ldquo;Book&rdquo; then appears in your website menu.</p>
              <button type="button" className={`${btnCls} mt-3`} onClick={() => saveSettings(true)}>Turn on online booking</button>
            </>
          ) : <p className="mt-1">Under &ldquo;What people can book&rdquo;, add a service or room and tick &ldquo;Show on the website&rdquo;.</p>}
        </Notice>
      )}

      <Card>
        <CardHeader title="Upcoming bookings" description="Confirm or cancel requests. Cancelling frees the time or room." />
        {bookings.length === 0 ? <p className="text-sm text-koi-ink/60">No bookings yet.</p> : (
          <ul className="divide-y divide-koi-ink/10">
            {bookings.map((b) => {
              const expired = b.status === "held" && b.hold_expires_at !== null && Date.parse(b.hold_expires_at) < loadedAt;
              const whatsapp = expired ? null : bookingWhatsAppLink(b, business);
              return (
                <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-koi-ink">{b.name} · {b.resource_name}{b.units > 1 ? ` × ${b.units}` : ""}</p>
                    <p className="text-koi-ink/60">{formatWhen(b.kind, b.starts_at, b.ends_at)} · {b.guests} {b.guests === 1 ? "guest" : "guests"} · <a className="underline" href={`tel:${b.phone}`}>{b.phone}</a></p>
                    <p className="break-words text-koi-ink/60">{b.email ? <a className="underline" href={`mailto:${b.email}`}>{b.email}</a> : "No email given"}</p>
                    <p className="text-koi-ink/60">
                      {formatNaira(Number(b.total_kobo))}
                      {Number(b.deposit_kobo) > 0 ? ` · deposit ${formatNaira(Number(b.deposit_kobo))} ${b.payment_status}` : ""} · {b.reference}
                    </p>
                    {b.refunded_at ? <p className="font-medium text-koi-ink/70">Deposit refunded.</p>
                      : b.needs_refund ? <p className="font-medium text-red-700">Refund needed: paid after the slot was taken.</p> : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={b.status === "confirmed" ? "green" : b.status === "cancelled" ? "red" : b.status === "pending" ? "amber" : "gray"}>
                      {expired ? "payment not made" : b.status === "held" ? "awaiting payment" : b.status}
                    </Badge>
                    {whatsapp ? <a className={btnGhostCls} href={whatsapp} target="_blank" rel="noreferrer">WhatsApp</a> : null}
                    {b.status === "pending" ? <button type="button" className={btnCls} onClick={() => confirmBooking(b)}>Confirm</button> : null}
                    {b.status === "confirmed" ? <button type="button" className={btnGhostCls} onClick={() => setStatus(b.id, "completed")}>Done</button> : null}
                    {["held", "pending", "confirmed"].includes(b.status) ? (
                      <button type="button" className={btnGhostCls} onClick={() => cancelBooking(b)}>Cancel</button>
                    ) : null}
                    {b.status === "cancelled" && b.payment_status === "paid" && !b.refunded_at ? (
                      <RefundControl
                        path={`/api/sites/${siteId}/bookings/${b.reference}/refund`}
                        amountKobo={Number(b.deposit_kobo)}
                        started={!!b.refund_reference}
                        platform={b.payment_mode === "platform"}
                        role={role}
                        onResult={onRefund}
                      />
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {!canEdit ? null : (
        <>
          <Card>
            <CardHeader title="What people can book" description="Services take a time slot. Rooms are booked by the night."
              action={<div className="flex gap-2">
                <button type="button" className={defaultKind === "service" ? btnCls : btnGhostCls} onClick={() => setDraft(blank("service"))}>Add service</button>
                <button type="button" className={defaultKind === "room" ? btnCls : btnGhostCls} onClick={() => setDraft(blank("room"))}>Add room</button>
              </div>} />
            <ul className="divide-y divide-koi-ink/10">
              {resources.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                  <span>
                    <span className="font-medium">{r.name}</span> · {formatNaira(Number(r.price_kobo))}
                    {r.kind === "room" ? ` per night · ${r.capacity} rooms` : ` · ${r.duration_minutes} min · ${r.capacity} at a time`}
                    {r.active ? "" : " · hidden"}
                  </span>
                  <button type="button" className={btnGhostCls} onClick={() => setDraft({ ...r, price_kobo: Number(r.price_kobo) })}>Edit</button>
                </li>
              ))}
            </ul>
            {draft ? (
              <form onSubmit={saveResource} className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="text-sm">Name<input className={inputCls} required maxLength={120} value={draft.name} onChange={(e) => edit({ name: e.target.value })} /></label>
                <label className="text-sm">{draft.kind === "room" ? "Price per night (₦)" : "Price (₦)"}
                  <input className={inputCls} type="number" min={0} step="1" value={draft.price_kobo / 100} onChange={(e) => edit({ price_kobo: Math.round(Number(e.target.value) * 100) })} />
                </label>
                <label className="text-sm">{draft.kind === "room" ? "How many of this room" : "How many at the same time"}
                  <input className={inputCls} type="number" min={1} max={500} value={draft.capacity} onChange={(e) => edit({ capacity: Number(e.target.value) })} />
                </label>
                {draft.kind === "room" ? (
                  <label className="text-sm">Guests per room<input className={inputCls} type="number" min={1} max={50} value={draft.max_guests} onChange={(e) => edit({ max_guests: Number(e.target.value) })} /></label>
                ) : (
                  <label className="text-sm">Length (minutes)<input className={inputCls} type="number" min={5} max={720} value={draft.duration_minutes} onChange={(e) => edit({ duration_minutes: Number(e.target.value) })} /></label>
                )}
                <label className="text-sm sm:col-span-2">Description<textarea className={inputCls} maxLength={600} value={draft.description} onChange={(e) => edit({ description: e.target.value })} /></label>
                <div className="sm:col-span-2">
                  <SiteImageProvider siteId={siteId}>
                    <ImageField label="Photo (optional)" value={draft.photo ?? ""} onChange={(photo) => edit({ photo })} />
                  </SiteImageProvider>
                </div>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.active} onChange={(e) => edit({ active: e.target.checked })} /> Show on the website</label>
                <div className="flex gap-2 sm:col-span-2">
                  <button type="submit" className={btnCls}>Save</button>
                  <button type="button" className={btnGhostCls} onClick={() => setDraft(null)}>Close</button>
                </div>
              </form>
            ) : null}
          </Card>

          <Card>
            <CardHeader title="Booking settings" description="When online booking is on, your website gets a Book page." />
            <form onSubmit={(e) => { e.preventDefault(); saveSettings(settings.enabled); }} className="grid gap-4">
              <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={settings.enabled} onChange={(e) => patch({ enabled: e.target.checked })} /> Take bookings online</label>
              {settings.enabled && !bookable ? <Notice kind="warn">Add a service or room above, or the Book page stays hidden.</Notice> : null}
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.auto_confirm} onChange={(e) => patch({ auto_confirm: e.target.checked })} /> Confirm bookings automatically</label>
              {hasServices || !hasRooms ? (
                <fieldset className="grid gap-2">
                  <legend className="text-sm font-medium">Opening hours</legend>
                  {DAY_KEYS.map((day) => {
                    const period = settings.hours[day]?.[0];
                    const set = (next: [string, string] | null) => patch({ hours: { ...settings.hours, [day]: next ? [next] : [] } });
                    return (
                      <div key={day} className="flex flex-wrap items-center gap-2 text-sm">
                        <label className="flex w-32 items-center gap-2"><input type="checkbox" checked={Boolean(period)} onChange={(e) => set(e.target.checked ? ["09:00", "17:00"] : null)} /> {DAY_LABELS[day]}</label>
                        {period ? (
                          <>
                            <input aria-label={`${DAY_LABELS[day]} opens`} className={`${inputCls} !mt-0 !w-32`} type="time" value={period[0]} onChange={(e) => set([e.target.value, period[1]])} />
                            <input aria-label={`${DAY_LABELS[day]} closes`} className={`${inputCls} !mt-0 !w-32`} type="time" value={period[1]} onChange={(e) => set([period[0], e.target.value])} />
                          </>
                        ) : <span className="text-koi-ink/50">Closed</span>}
                      </div>
                    );
                  })}
                </fieldset>
              ) : null}
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="text-sm">Start a slot every (minutes)<input className={inputCls} type="number" min={5} max={240} value={settings.slot_minutes} onChange={(e) => patch({ slot_minutes: Number(e.target.value) })} /></label>
                <label className="text-sm">Minimum notice (hours)<input className={inputCls} type="number" min={0} max={720} value={settings.notice_hours} onChange={(e) => patch({ notice_hours: Number(e.target.value) })} /></label>
                <label className="text-sm">Book up to (days ahead)<input className={inputCls} type="number" min={1} max={365} value={settings.window_days} onChange={(e) => patch({ window_days: Number(e.target.value) })} /></label>
                <label className="text-sm">Check in from<input className={inputCls} type="time" value={settings.check_in_time} onChange={(e) => patch({ check_in_time: e.target.value })} /></label>
                <label className="text-sm">Check out by<input className={inputCls} type="time" value={settings.check_out_time} onChange={(e) => patch({ check_out_time: e.target.value })} /></label>
                <label className="text-sm">Deposit to book (%)<input className={inputCls} type="number" min={0} max={100} value={settings.deposit_percent} onChange={(e) => patch({ deposit_percent: Number(e.target.value) })} /></label>
              </div>
              <label className="text-sm">Booking policy (shown to customers)<textarea className={inputCls} maxLength={1000} value={settings.policy} onChange={(e) => patch({ policy: e.target.value })} /></label>
              <div><button type="submit" className={btnCls}>Save settings</button></div>
            </form>
          </Card>

          {settings.deposit_percent > 0 ? (
            <div className="space-y-3">
              <Notice kind="info">Deposits are paid online through Paystack. Set up where the money goes below. Until then, bookings are taken without a deposit.</Notice>
              <PaymentSettings siteId={siteId} basePath={role === "admin" ? `/admin/sites/${siteId}/bookings` : `/dashboard/${siteId}/bookings`} role={role} bare />
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
