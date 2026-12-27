"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { AuthCard } from "@/components/ui/AuthCard";
import { PillButton } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { MIN_PASSWORD_LENGTH } from "@/lib/passwordPolicy";
import { supabaseBrowser } from "@/lib/supabase/browser";

type Offer = { businessName: string; siteUrl: string; email: string; hasAccount: boolean; offer: string };

async function call<T>(body: object, accessToken?: string): Promise<{ ok: boolean; data: T & { error?: string } }> {
  const res = await fetch("/api/handover", {
    method: "POST",
    headers: { "content-type": "application/json", ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
    body: JSON.stringify(body),
  });
  return { ok: res.ok, data: (await res.json().catch(() => ({}))) as T & { error?: string } };
}

const linkCls = "text-white underline underline-offset-4";

/** Where the "Your website is ready" email leads. The code sits after the # in the link. */
export default function ClaimSite() {
  const router = useRouter();
  const [token, setToken] = useState("");
  const [offer, setOffer] = useState<Offer | null>(null);
  const [deadLink, setDeadLink] = useState<string | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    async function open() {
      const code = window.location.hash.slice(1);
      const [res, session] = await Promise.all([
        call<Offer>({ action: "look", token: code }),
        supabaseBrowser().auth.getSession().then((r) => r.data.session, () => null),
      ]);
      if (!live) return;
      if (!res.ok) return setDeadLink(res.data.error ?? "Could not open this link. Please try again.");
      setToken(code);
      setSignedIn(session?.user.email?.toLowerCase() === res.data.email);
      setOffer(res.data);
    }
    open().catch(() => { if (live) setDeadLink("We couldn't reach the server. Check your connection and open the link again."); });
    return () => { live = false; };
  }, []);

  async function accept(e: React.FormEvent) {
    e.preventDefault();
    if (!offer) return;
    setBusy(true);
    setError(null);
    try {
      const auth = supabaseBrowser().auth;
      if (!signedIn) {
        if (!offer.hasAccount) {
          const made = await call<{ hasAccount?: boolean }>({ action: "signup", token, name, password });
          if (!made.ok) {
            if (made.data.hasAccount) setOffer({ ...offer, hasAccount: true });
            return setError(made.data.error ?? "Could not create your account. Please try again.");
          }
          // The account exists from here on, so a retry signs in.
          setOffer({ ...offer, hasAccount: true });
        }
        const { error: signInError } = await auth.signInWithPassword({ email: offer.email, password });
        if (signInError) return setError(signInError.message);
        setSignedIn(true);
      }
      const { data } = await auth.getSession();
      const done = await call<{ siteId?: string }>({ action: "accept", token }, data.session?.access_token);
      if (!done.ok || !done.data.siteId) return setError(done.data.error ?? "Could not hand over the website. Please try again.");
      router.replace(`/dashboard/${done.data.siteId}`);
    } catch {
      setError("We couldn't reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (deadLink) {
    return (
      <AuthCard title="This link" accent="can't be opened" subtitle={deadLink}>
        <Link href="/login" className={linkCls}>Sign in</Link>
      </AuthCard>
    );
  }
  if (!offer) {
    return (
      <AuthCard title="One moment" accent="opening your website">
        <p className="text-sm text-white/90">Loading…</p>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title={offer.businessName}
      accent="is ready for you"
      subtitle={<>
        <a href={offer.siteUrl} target="_blank" rel="noopener noreferrer" className={linkCls}>See your website</a>
        <span className="mt-3 block">{offer.offer}</span>
      </>}
    >
      <form onSubmit={accept} className="space-y-4">
        {signedIn ? (
          <p className="break-words text-sm text-white/90">Signed in as {offer.email}</p>
        ) : (
          <>
            <TextField onDark label="Email" type="email" value={offer.email} readOnly autoComplete="username" />
            {offer.hasAccount ? null : (
              <TextField onDark label="Your name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={100} required />
            )}
            <TextField
              onDark
              label={offer.hasAccount ? "Your Sulva Sites password" : "Choose a password"}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={offer.hasAccount ? "current-password" : "new-password"}
              minLength={offer.hasAccount ? undefined : MIN_PASSWORD_LENGTH}
              hint={offer.hasAccount ? undefined : `At least ${MIN_PASSWORD_LENGTH} characters, with a letter and a number.`}
              required
            />
          </>
        )}

        {error ? <p role="alert" className="rounded-2xl bg-white px-3 py-2 text-sm text-red-700">{error}</p> : null}

        <PillButton type="submit" loading={busy} className="w-full">{busy ? "One moment…" : "Take control"}</PillButton>
        {signedIn && error ? <p className="text-center text-sm"><Link href="/dashboard" className={linkCls}>Open your dashboard</Link></p> : null}
        {!signedIn && offer.hasAccount ? (
          <p className="text-center text-sm text-white/85">
            <Link href="/forgot-password" className={linkCls}>Forgot password?</Link> Reset it, then open the email link again.
          </p>
        ) : null}
        <p className="text-center text-xs text-white/85">
          By continuing you agree to our <Link href="/terms" className={linkCls}>terms</Link> and <Link href="/privacy" className={linkCls}>privacy policy</Link>.
        </p>
      </form>
    </AuthCard>
  );
}
