"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useEffect, useState } from "react";

import { resolvePostLoginRoute } from "@/lib/loginRouting";
import { MIN_PASSWORD_LENGTH } from "@/lib/passwordPolicy";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { AuthCard } from "@/components/ui/AuthCard";
import { PillButton } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";

export default function ChangePasswordPage() {
  const router = useRouter();

  const [isChecking, setIsChecking] = useState(true);
  const [missingSession, setMissingSession] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [recoveryRequired, setRecoveryRequired] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    supabaseBrowser()
      .auth.getSession()
      .then(({ data }) => {
        setMissingSession(!data.session);
        setIsChecking(false);
      })
      .catch(() => {
        setMissingSession(true);
        setIsChecking(false);
      });
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }

    setIsLoading(true);
    try {
      const supabase = supabaseBrowser();
      const { data } = await supabase.auth.getSession();
      if (!data.session) {
        setMissingSession(true);
        return;
      }

      const res = await fetch("/api/account/change-password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${data.session.access_token}`,
        },
        body: JSON.stringify({ password }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; recoveryRequired?: boolean };
      if (!res.ok) {
        setError(body.error ?? "Could not change password.");
        setRecoveryRequired(body.recoveryRequired === true);
        return;
      }

      // Refresh so the new JWT no longer carries must_change_password.
      const refreshed = await supabase.auth.refreshSession();
      router.replace(refreshed.data.session ? await resolvePostLoginRoute(supabase) : "/login");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not change password.");
    } finally {
      setIsLoading(false);
    }
  }

  if (isChecking) {
    return (
      <AuthCard title="One moment" accent="checking your session">
        <p className="text-sm text-white/90">Loading…</p>
      </AuthCard>
    );
  }

  if (missingSession) {
    return (
      <AuthCard title="Set a new password" accent="request a new link" subtitle="Your invitation or reset link may have expired.">
        <Link href="/forgot-password" className="text-white underline">Request a new password reset link</Link>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Set a new password"
      accent="make it yours"
      subtitle="Choose a new password to continue."
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <TextField
          onDark
          label="New password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
          minLength={MIN_PASSWORD_LENGTH}
          required
          hint={`At least ${MIN_PASSWORD_LENGTH} characters, with a letter and a number.`}
        />
        <TextField
          onDark
          label="Confirm password"
          type="password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          autoComplete="new-password"
          required
        />

        {error ? (
          <p role="alert" className="rounded-2xl bg-white px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        ) : null}
        {recoveryRequired ? <Link href="/forgot-password" className="block text-white underline">Request a new password reset link</Link> : null}

        <PillButton type="submit" loading={isLoading} className="w-full">
          {isLoading ? "Saving..." : "Save password"}
        </PillButton>
      </form>
    </AuthCard>
  );
}
