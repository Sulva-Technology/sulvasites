"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { formatEventWhen } from "@/lib/events/core";
import { doorKey, guestListCsv, readTicketCode, showCode, type DoorResult, type GuestTicket } from "@/lib/shop/tickets";
import { apiFetch, btnCls, btnGhostCls, cardCls, inputCls, Notice, type ShopAdminProps } from "./common";
import ShopAdminTabs from "./ShopAdminTabs";
import TicketScanner from "./TicketScanner";

type Answer = { result: DoorResult; event?: string; tier?: string | null; seat?: number; quantity?: number; name?: string; checkedInAt?: string | null };

const clock = (v: string) => new Date(v).toLocaleString("en-NG", { weekday: "short", hour: "numeric", minute: "2-digit" });

function says(a: Answer): { tone: "ok" | "error" | "warn"; title: string; detail: string } {
  const who = [a.name, a.event, a.tier, a.quantity && a.quantity > 1 ? `ticket ${a.seat} of ${a.quantity}` : ""].filter(Boolean).join(" · ");
  switch (a.result) {
    case "ok": return { tone: "ok", title: "Let them in", detail: who };
    case "undone": return { tone: "warn", title: "Check-in removed", detail: who };
    case "already": return { tone: "error", title: "Already used", detail: `${who}${a.checkedInAt ? `. Came in ${clock(a.checkedInAt)}.` : ""}` };
    case "wrong_event": return { tone: "error", title: "Ticket for another event", detail: who };
    case "not_valid": return { tone: "error", title: "Cancelled or refunded", detail: who };
    default: return { tone: "error", title: "Not one of your tickets", detail: "Check the code, or search for the guest's name below." };
  }
}

const TONE = { ok: "bg-green-600 text-white", warn: "bg-amber-100 text-amber-950", error: "bg-red-600 text-white" };

/** The door: scan or type a ticket, see at once whether to let the guest in, and keep the guest list. */
export default function DoorCheckIn(props: ShopAdminProps) {
  const { siteId } = props;
  const [guests, setGuests] = useState<GuestTicket[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [event, setEvent] = useState("");
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [scanning, setScanning] = useState(false);
  const busy = useRef(false);

  const load = useCallback(async () => {
    const res = await apiFetch<{ guests?: GuestTicket[] }>(`/api/sites/${siteId}/tickets`).catch(() => null);
    if (!res?.ok) return setError(res?.data.error ?? "The guest list didn't load. Check your connection.");
    setError(null);
    setGuests(res.data.guests ?? []);
  }, [siteId]);

  useEffect(() => {
    void Promise.resolve().then(() => {
      // Opened by scanning a ticket with the phone's own camera: the code is ready, and a person still presses the button.
      const code = readTicketCode(window.location.search);
      if (code) setTyped(showCode(code));
      return load();
    });
  }, [load]);

  const send = useCallback(async (raw: string, undo = false) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const res = await apiFetch<Answer>(`/api/sites/${siteId}/tickets`, { method: "POST", body: JSON.stringify({ code: raw, event: event || null, undo }) });
      if (!res.ok) {
        setAnswer(null);
        return setError(res.data.error ?? "That didn't work. Try again.");
      }
      setError(null);
      setAnswer(res.data);
      setTyped("");
      const code = readTicketCode(raw);
      if (res.data.result === "ok" || res.data.result === "undone") {
        navigator.vibrate?.(80);
        setGuests((g) => g?.map((x) => (x.code === code ? { ...x, checkedInAt: res.data.checkedInAt ?? null } : x)) ?? g);
      }
    } catch {
      setAnswer(null);
      setError("No connection, so this ticket was not checked. Try again.");
    } finally {
      busy.current = false;
    }
  }, [siteId, event]);

  const events = useMemo(() => [...new Map((guests ?? []).map((g) => [doorKey(g), g.startsAt ? `${g.event}, ${formatEventWhen(g.startsAt, null)}` : g.event]))]
    .map(([key, label]) => ({ key, label })).sort((a, b) => a.label.localeCompare(b.label)), [guests]);
  const mine = useMemo(() => (guests ?? []).filter((g) => !event || doorKey(g) === event), [guests, event]);
  const found = useMemo(() => {
    const q = search.trim().toLowerCase();
    const hit = q ? mine.filter((g) => [g.name, g.phone, g.email, g.reference, showCode(g.code)].some((v) => v.toLowerCase().includes(q))) : mine;
    return [...hit].sort((a, b) => a.name.localeCompare(b.name) || a.reference.localeCompare(b.reference) || a.seat - b.seat);
  }, [mine, search]);
  const inside = mine.filter((g) => g.checkedInAt).length;
  const message = answer ? says(answer) : null;

  function download() {
    const url = URL.createObjectURL(new Blob(["\uFEFF", guestListCsv(found)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "guest-list.csv";
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div>
      <h1 className="mb-4 text-xl font-semibold tracking-tight text-koi-ink">{props.section === "events" ? "Events" : "Shop"}</h1>
      <ShopAdminTabs {...props} active="door" />
      <div className="space-y-4">
        {error ? <Notice kind="error">{error}</Notice> : null}

        <section className={cardCls}>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <label className="min-w-0 flex-1 text-sm">Event at this door
              <select className={inputCls} value={event} onChange={(e) => { setEvent(e.target.value); setAnswer(null); }}>
                <option value="">All events</option>
                {events.map((e) => <option key={e.key} value={e.key}>{e.label}</option>)}
              </select>
            </label>
            <p className="text-sm text-koi-ink/70"><b className="text-2xl text-koi-ink">{inside}</b> of {mine.length} in</p>
          </div>

          <div role="status" aria-live="assertive">
            {message ? (
              <div className={`mt-4 rounded-2xl px-5 py-4 ${TONE[message.tone]}`}>
                <p className="text-2xl font-semibold">{message.title}</p>
                <p className="mt-1 break-words">{message.detail}</p>
              </div>
            ) : null}
          </div>

          <div className="mt-4">
            {scanning ? <TicketScanner onCode={send} /> : null}
            <button type="button" className={`${scanning ? btnGhostCls : btnCls} mt-3 w-full py-3`} onClick={() => setScanning((v) => !v)}>
              {scanning ? "Stop scanning" : "Scan tickets"}
            </button>
          </div>

          <form className="mt-4 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) void send(typed); }}>
            <label className="min-w-0 flex-1 text-sm">Or type the ticket code
              <input className={`${inputCls} font-mono uppercase`} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="A1B2 C3D4 E5F6" autoComplete="off" autoCapitalize="characters" spellCheck={false} />
            </label>
            <button type="submit" className={btnCls} disabled={!typed.trim()}>Let in</button>
          </form>
        </section>

        <section className={cardCls}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-koi-ink">Guest list</h2>
            <div className="flex gap-2">
              <button type="button" className={btnGhostCls} onClick={() => void load()}>Refresh</button>
              <button type="button" className={btnGhostCls} disabled={!found.length} onClick={download}>Download</button>
            </div>
          </div>
          <input className={inputCls} type="search" aria-label="Search guests" placeholder="Search by name, phone or reference" value={search} onChange={(e) => setSearch(e.target.value)} />
          {guests === null ? <p className="mt-3 text-sm text-koi-ink/60">{error ? "" : "Loading…"}</p>
            : found.length === 0 ? <p className="mt-3 text-sm text-koi-ink/60">{guests.length ? "No guest matches that." : "No tickets sold yet. Paid orders appear here."}</p> : (
              <ul className="mt-2 divide-y divide-koi-ink/10">
                {found.slice(0, 200).map((g) => (
                  <li key={g.code} className="flex items-center justify-between gap-3 py-3 text-sm">
                    <div className="min-w-0">
                      <p className="break-words font-medium text-koi-ink">{g.name || "No name"}{g.quantity > 1 ? ` · ${g.seat} of ${g.quantity}` : ""}</p>
                      <p className="break-words text-koi-ink/60">{[event ? "" : g.event, g.tier, g.phone, g.reference].filter(Boolean).join(" · ")}</p>
                    </div>
                    {g.checkedInAt ? (
                      <button type="button" className={`${btnGhostCls} shrink-0 whitespace-nowrap`} onClick={() => { if (window.confirm(`Take back the check-in for ${g.name || "this guest"}?`)) void send(g.code, true); }}>In · undo</button>
                    ) : <button type="button" className={`${btnCls} shrink-0 whitespace-nowrap`} onClick={() => void send(g.code)}>Let in</button>}
                  </li>
                ))}
              </ul>
            )}
          {found.length > 200 ? <p className="mt-2 text-sm text-koi-ink/60">Showing 200 of {found.length}. Search to find the rest.</p> : null}
        </section>
      </div>
    </div>
  );
}
