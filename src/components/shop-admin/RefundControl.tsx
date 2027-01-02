"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { formatNaira } from "@/lib/shop/money";
import { apiFetch, btnDangerCls, btnGhostCls } from "./common";

type State = "started" | "processed" | "attention" | "none" | "asked";

const SAYS: Record<State, string> = {
  processed: "Refunded. Paystack has sent the money back, and the customer has been emailed if they left an address. Banks can take up to 10 working days to show it.",
  started: "Paystack has the refund and is working on it. This page updates when it is done.",
  attention: "Paystack needs the customer's bank details to finish this refund. Open the refund in your Paystack dashboard to add them.",
  none: "Paystack has no refund for this payment, so the customer has not been refunded.",
  asked: "We have your request. This payment came through the Sulva Sites Paystack account, so we send the refund. We'll contact you first.",
};

/**
 * Refunds one payment in full. `path` is the refund route. Payments taken through the platform's Paystack
 * account are released by Sulva Sites, so there an owner's press sends a request instead.
 */
export default function RefundControl({ path, amountKobo, started, platform, role, onResult }: {
  path: string;
  amountKobo: number;
  /** Paystack already has a refund that was not finished when last checked. */
  started: boolean;
  platform: boolean;
  role: "admin" | "owner" | "staff";
  onResult: (r: { kind: "ok" | "error"; text: string; changed: boolean }) => void;
}) {
  const [busy, setBusy] = useState(false);
  const asks = platform && role === "owner";
  const amount = formatNaira(amountKobo);

  const send = useCallback(async (action: "start" | "check", quiet = false) => {
    setBusy(true);
    try {
      const res = await apiFetch<{ state?: State }>(path, { method: "POST", body: JSON.stringify({ action }) });
      const state = res.data.state;
      if (!res.ok || !state) {
        if (!quiet) onResult({ kind: "error", text: res.data.error ?? "The refund could not be checked. Try again.", changed: false });
      } else if (!quiet || state === "processed" || state === "none") {
        onResult({ kind: state === "none" || state === "attention" ? "error" : "ok", text: SAYS[state], changed: state !== "asked" });
      }
    } catch {
      if (!quiet) onResult({ kind: "error", text: "We couldn't reach the server. Wait a minute, then try again. It won't refund twice.", changed: false });
    } finally {
      setBusy(false);
    }
  }, [path, onResult]);

  // A refund that was still on its way last time is looked up once when the page opens.
  const looked = useRef(false);
  useEffect(() => {
    if (!started || looked.current) return;
    looked.current = true;
    void Promise.resolve().then(() => send("check", true));
  }, [started, send]);

  if (role === "staff") return null;
  if (started) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-koi-ink/70">Refund of {amount} is with Paystack.</span>
        <button type="button" className={btnGhostCls} disabled={busy} onClick={() => void send("check")}>{busy ? "Checking…" : "Check again"}</button>
      </div>
    );
  }
  const question = asks
    ? `Ask Sulva Sites to refund ${amount}? This payment came through our Paystack account, so we send the refund.`
    : `Refund ${amount} in full? Paystack sends the money back to the customer, and this can't be undone.${platform ? " It comes out of the Sulva Sites Paystack balance." : ""}`;
  return (
    <button type="button" className={btnDangerCls} disabled={busy} onClick={() => { if (window.confirm(question)) void send("start"); }}>
      {busy ? "Working…" : asks ? `Ask for a refund of ${amount}` : `Refund ${amount}`}
    </button>
  );
}
