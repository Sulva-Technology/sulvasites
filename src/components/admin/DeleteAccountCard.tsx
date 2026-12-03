"use client";

import { useState } from "react";

import { getAuthenticatedClient } from "@/lib/supabase/browser";
import type { AccountPreview } from "@/lib/admin/deleteAccount.server";
import { PillButton } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { TextField } from "@/components/ui/Field";

type Done = { email: string; suspended: string[]; cancelled: string[]; warnings: string[] };

async function call(body: Record<string, string>): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const supabase = await getAuthenticatedClient();
  const { data: sessionData } = await supabase.auth.getSession();
  const res = await fetch("/api/admin/accounts", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionData.session?.access_token ?? ""}` },
    body: JSON.stringify(body),
  });
  return { ok: res.ok, data: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString() : "never");

/** Super admins: find an account by email, see what deleting it does, confirm by typing the email. */
export default function DeleteAccountCard() {
  const [email, setEmail] = useState("");
  const [preview, setPreview] = useState<(AccountPreview & { token: string }) | null>(null);
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState<"find" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);

  async function onFind(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setDone(null);
    setPreview(null);
    setConfirm("");
    setBusy("find");
    try {
      const { ok, data } = await call({ action: "preview", email: email.trim() });
      if (!ok) setError((data.error as string) ?? "Could not look up that account.");
      else setPreview(data as unknown as AccountPreview & { token: string });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not look up that account.");
    } finally {
      setBusy(null);
    }
  }

  async function onDelete() {
    if (!preview) return;
    setError(null);
    setBusy("delete");
    try {
      const { ok, data } = await call({ action: "delete", email: preview.user.email, confirm, token: preview.token });
      if (!ok) {
        setError((data.error as string) ?? "Could not delete the account.");
        return;
      }
      setDone(data as unknown as Done);
      setPreview(null);
      setEmail("");
      setConfirm("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete the account.");
    } finally {
      setBusy(null);
    }
  }

  const confirmed = !!preview && confirm.trim().toLowerCase() === preview.user.email.toLowerCase();

  return (
    <Card>
      <CardHeader
        title="Delete an account"
        description="Removes the login. Sites only this account owns are unpublished with billing archived and their content kept; renewing Paystack subscriptions are cancelled first."
      />

      <form onSubmit={onFind} className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <TextField
            label="Account email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="owner@example.com"
            autoComplete="off"
            required
          />
        </div>
        <PillButton type="submit" variant="quiet" loading={busy === "find"} disabled={!email.trim() || busy !== null}>
          Find account
        </PillButton>
      </form>

      {error ? (
        <div role="alert" className="mt-4 rounded-2xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      ) : null}

      {done ? (
        <div role="status" className="mt-4 space-y-1 rounded-2xl border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">
          <p><strong>{done.email}</strong> was deleted.</p>
          {done.cancelled.length ? <p>Paystack cancelled: {done.cancelled.join(", ")}.</p> : null}
          {done.suspended.length ? <p>Suspended (content kept): {done.suspended.join(", ")}.</p> : null}
          {done.warnings.map((w) => <p key={w} className="text-amber-800">{w}</p>)}
        </div>
      ) : null}

      {preview ? (
        <div className="mt-5 space-y-4">
          <div className="rounded-2xl bg-koi-paper px-4 py-3 text-sm">
            <p className="font-medium text-koi-ink">{preview.user.email}</p>
            <p className="mt-0.5 text-xs text-koi-ink/60">
              Joined {when(preview.user.createdAt)} · last sign-in {when(preview.user.lastSignInAt)} ·{" "}
              <code className="break-all font-mono">{preview.user.id}</code>
            </p>
          </div>

          {preview.sites.length === 0 ? (
            <p className="text-sm text-koi-ink/60">No sites. Only the login is removed.</p>
          ) : (
            <ul className="space-y-2">
              {preview.sites.map((s) => (
                <li key={s.siteId} className="rounded-2xl border border-koi-ink/10 px-4 py-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-koi-ink">{s.businessName || s.slug}</span>
                    <span className="text-xs text-koi-ink/50">/{s.slug} · {s.role} · {s.siteStatus} · billing {s.subStatus ?? "none"}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium uppercase tracking-wider ${
                        s.action === "suspend" ? "bg-red-50 text-red-700" : "bg-koi-sea/10 text-koi-deep"
                      }`}
                    >
                      {s.action === "suspend" ? "Suspend" : "Keep"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-koi-ink/70">{s.note}</p>
                </li>
              ))}
            </ul>
          )}

          {preview.blockers.length ? (
            <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
              {preview.blockers.map((b) => <p key={b}>{b}</p>)}
            </div>
          ) : (
            <div className="space-y-3 rounded-2xl border border-red-200 bg-red-50/50 p-4">
              <p className="text-sm text-red-800">
                The login can&apos;t be restored. Type <strong>{preview.user.email}</strong> to confirm.
              </p>
              <TextField
                label="Confirm email"
                type="text"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="off"
              />
              <button
                type="button"
                onClick={onDelete}
                disabled={!confirmed || busy !== null}
                className="rounded-full bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-koi-orange disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy === "delete" ? "Deleting…" : "Delete account permanently"}
              </button>
            </div>
          )}
        </div>
      ) : null}
    </Card>
  );
}
