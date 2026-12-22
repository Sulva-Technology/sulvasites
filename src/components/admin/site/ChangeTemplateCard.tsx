"use client";

import { useState } from "react";

import { useIsSuperAdmin } from "@/components/admin/useIsSuperAdmin";
import { apiFetch } from "@/components/shop-admin/common";
import { Card, CardHeader } from "@/components/ui/Card";
import { PillButton } from "@/components/ui/Button";
import { TEMPLATE_META, templateSupportsShop } from "@/templates/meta";

export default function ChangeTemplateCard({ siteId, templateKey }: { siteId: string; templateKey: string }) {
  const isSuper = useIsSuperAdmin();
  const [choice, setChoice] = useState(templateKey);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  if (!isSuper) return null;
  const same = choice === templateKey;
  const chosen = TEMPLATE_META.find((t) => t.key === choice);
  const losesShop = templateSupportsShop(templateKey) && !templateSupportsShop(choice);

  async function change() {
    const warning = losesShop ? "\n\nThe new design has no shop: customers will lose the store pages." : "";
    if (!window.confirm(`Change the live site to ${chosen?.name}?${warning}`)) return;
    setSaving(true);
    setError("");
    const res = await apiFetch(`/api/admin/sites/${siteId}/template`, { method: "PATCH", body: JSON.stringify({ templateKey: choice }) })
      .catch(() => null);
    if (res?.ok) return window.location.reload();
    setError(res?.data.error ?? "Could not change the template.");
    setSaving(false);
  }

  return (
    <Card>
      <CardHeader title="Change template" description="Super admin only. Text, pages, products and bookings stay. The design changes on the live site." />
      <div className="flex flex-wrap items-center gap-3">
        <label className="sr-only" htmlFor="change-template">New template</label>
        <select
          id="change-template"
          value={choice}
          onChange={(e) => setChoice(e.target.value)}
          className="min-w-0 rounded-2xl border border-koi-ink/15 bg-white px-3 py-2 text-sm"
        >
          {TEMPLATE_META.map((t) => (
            <option key={t.key} value={t.key}>{t.name} ({t.category}){t.key === templateKey ? " · current" : ""}</option>
          ))}
        </select>
        {same ? null : (
          <a
            href={`/admin/sites/${siteId}/preview?template=${choice}`}
            target="_blank"
            rel="noreferrer"
            className="text-sm font-medium text-koi-deep underline underline-offset-2"
          >
            Preview first
          </a>
        )}
        <PillButton onClick={change} disabled={same || saving} loading={saving}>
          {saving ? "Changing…" : "Change template"}
        </PillButton>
      </div>
      {same ? null : <p className="mt-3 text-sm text-koi-ink/60">{chosen?.description}</p>}
      {losesShop ? <p className="mt-2 text-sm font-medium text-amber-800">This design has no shop. If the business sells online, keep a shop design: bookings work on every template.</p> : null}
      {error ? <p role="alert" className="mt-3 text-sm text-red-700">{error}</p> : null}
    </Card>
  );
}
