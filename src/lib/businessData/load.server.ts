import { cache } from "react";

import { isBusinessKind, type BusinessItemRow } from "./types";
import { kindsForTemplate, type SectionTarget } from "./kinds";
import { supabaseServer } from "@/lib/supabase/server";

export const loadHiddenBusinessSections = cache(async (siteId: string): Promise<SectionTarget[]> => {
  const { data, error } = await supabaseServer().from("hidden_business_sections").select("section").eq("site_id", siteId);
  if (error) throw error;
  return (data ?? []).flatMap(({ section }) => section === "services" || section === "team" || section === "use_cases" ? [section] : []);
});

/**
 * Active business items for a site (public read: published sites only under RLS).
 * Fails soft: before migration 009 is applied, or on any error, returns [] so pages render their own content.
 */
export const loadBusinessItems = cache(async (siteId: string, templateKey: string): Promise<BusinessItemRow[]> => {
  try {
    const db = supabaseServer();
    const groups = await Promise.all(kindsForTemplate(templateKey).map((kind) => db.from("business_items")
      .select("id, site_id, kind, position, name, price_kobo, data, active, created_at")
      .eq("site_id", siteId).eq("kind", kind).eq("active", true)
      .order("position", { ascending: true }).order("id").limit(500)));
    return groups.flatMap(({ data, error }) => error ? [] : ((data ?? []) as BusinessItemRow[])).filter(
      (r) => isBusinessKind(r.kind) && r.data && typeof r.data === "object" && !Array.isArray(r.data),
    );
  } catch {
    return [];
  }
});
