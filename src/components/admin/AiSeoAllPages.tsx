"use client";

import { useRef } from "react";

import AiSeoButton from "@/components/admin/AiSeoButton";
import { fetchSeoProfile } from "@/components/admin/seoProfile";
import type { SeoPageInput } from "@/lib/ai/seo";
import { validatePageData, type PageData } from "@/lib/pageSchema";
import { loadCoreDrafts, savePageDraft, type CoreDraftRow } from "@/lib/publishing";

export default function AiSeoAllPages({ siteId }: { siteId: string }) {
  const baseline = useRef<CoreDraftRow[]>([]);
  return (
    <section className="rounded-3xl bg-white p-4 sm:p-6 shadow-[0_1px_0_rgba(10,15,31,.04),0_12px_40px_-20px_rgba(10,63,196,.25)] ring-1 ring-koi-ink/5">
      <h2 className="text-lg font-semibold tracking-tight text-koi-ink">AI SEO &amp; image alt text</h2>
      <p className="mt-1 text-sm text-koi-ink/60">
        Writes page titles, meta descriptions and gallery alt text for Home, About and Contact from your page content.
        You review each suggestion before anything is saved. Changes are saved as drafts.
      </p>
      <div className="mt-4">
        <AiSeoButton
          label="Improve SEO for all pages"
          load={async () => {
            const rows = await loadCoreDrafts(siteId);
            baseline.current = rows;
            const pages: SeoPageInput[] = [];
            for (const row of rows) {
              if (validatePageData(row.data).ok && Array.isArray((row.data as PageData).sections)) {
                pages.push({ key: row.key as string, data: row.data as PageData });
              }
            }
            if (pages.length === 0) throw new Error("No page content yet. Generate or edit your pages first.");
            return { pages, profile: await fetchSeoProfile(siteId) };
          }}
          onApply={async (updated) => {
            for (const [key, data] of Object.entries(updated)) {
              const row = baseline.current.find((page) => page.key === key);
              if (!row) throw new Error(`The ${key} page was not found.`);
              row.updated_at = await savePageDraft(row.id, data, row.updated_at);
            }
          }}
        />
      </div>
    </section>
  );
}
