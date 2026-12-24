import { supabaseBrowser } from "@/lib/supabase/browser";
import type { PageData, PageKey } from "@/lib/pageSchema";
import { defaultPageData, validatePageData } from "@/lib/pageSchema";
import { normalizeHostname } from "@/lib/domains";
import { loadCoreDrafts, type CoreDraftRow } from "@/lib/publishing";

export interface SiteData {
  site: {
    id: string;
    slug: string;
    template_key: string;
    status: string;
  };
  profile: {
    business_name: string;
    tagline: string | null;
    description: string | null;
    address: string | null;
    phone: string | null;
    email: string | null;
    whatsapp: string | null;
    socials: Record<string, unknown> | null;
    logo_asset_id: string | null;
    logo_path?: string | null;
    brand_colors?: Record<string, unknown> | null;
    theme_colors?: Record<string, unknown> | null;
  };
  pages: {
    home: PageData;
    about: PageData;
    contact: PageData;
  };
}

export async function resolveSiteBySlug(slug: string): Promise<SiteData | null> {
  const supabase = supabaseBrowser();

  // Load site (check both published and draft to help debug)
  const { data: site, error: siteError } = await supabase
    .from("sites")
    .select("id, slug, template_key, status")
    .eq("slug", slug)
    .eq("status", "published")
    .single();

  if (siteError || !site) {
    // Debug: Check if site exists but is draft
    const { data: draftSite } = await supabase
      .from("sites")
      .select("id, slug, template_key, status")
      .eq("slug", slug)
      .single();
    
    if (draftSite && draftSite.status === "draft") {
      console.warn(`[resolveSiteBySlug] Site "${slug}" exists but is draft. Publish it to make it accessible.`);
    } else if (!draftSite) {
      console.warn(`[resolveSiteBySlug] Site "${slug}" does not exist. Error: ${siteError?.message || "Not found"}`);
    }
    return null;
  }

  // Load profile
  const { data: profile, error: profileError } = await supabase
    .from("business_profiles")
    .select(
      "business_name, tagline, description, address, phone, email, whatsapp, socials, logo_asset_id",
    )
    .eq("site_id", site.id)
    .single();

  if (profileError || !profile) {
    console.warn(`[resolveSiteBySlug] Site "${slug}" (id: ${site.id}) has no business profile. Error: ${profileError?.message || "Profile not found"}`);
    return null;
  }

  // Load logo path if logo_asset_id exists
  let logoPath: string | null = null;
  if (profile.logo_asset_id) {
    const { data: asset } = await supabase
      .from("assets")
      .select("path")
      .eq("id", profile.logo_asset_id)
      .single();
    if (asset) {
      logoPath = asset.path;
    }
  }

  // Load pages
  const { data: pagesData, error: pagesError } = await supabase
    .from("pages")
    .select("key, data, status")
    .eq("site_id", site.id)
    .eq("status", "published")
    .in("key", ["home", "about", "contact"]);

  if (pagesError || !pagesData) {
    // Debug: Check if pages exist but are draft
    const { data: allPages } = await supabase
      .from("pages")
      .select("key, status")
      .eq("site_id", site.id)
      .in("key", ["home", "about", "contact"]);
    
    if (allPages && allPages.length > 0) {
      const draftPages = allPages.filter(p => p.status === "draft");
      if (draftPages.length > 0) {
        console.warn(`[resolveSiteBySlug] Site "${slug}" has draft pages: ${draftPages.map(p => p.key).join(", ")}. Publish all pages.`);
      }
    } else {
      console.warn(`[resolveSiteBySlug] Site "${slug}" has no pages (home, about, contact).`);
    }
    return null;
  }

  // Organize pages by key with validation
  const pagesMap = new Map<PageKey, PageData>();
  for (const page of pagesData) {
    if (page.data && typeof page.data === "object") {
      const pageKey = page.key as PageKey;
      const validation = validatePageData(page.data);
      if (validation.ok) {
        const pageData = page.data as PageData;
        // Filter out any invalid sections (undefined, null, or missing type)
        const validSections = (pageData.sections || []).filter(
          (section): section is NonNullable<typeof section> =>
            section != null && typeof section === "object" && "type" in section
        );
        pagesMap.set(pageKey, { ...pageData, sections: validSections });
      } else {
        pagesMap.set(pageKey, defaultPageData(pageKey));
      }
    }
  }

  // Ensure all pages exist, use defaults if missing
  const homePage = pagesMap.get("home") || defaultPageData("home");
  const aboutPage = pagesMap.get("about") || defaultPageData("about");
  const contactPage = pagesMap.get("contact") || defaultPageData("contact");

  return {
    site,
    profile: {
      ...profile,
      logo_path: logoPath,
    },
    pages: {
      home: homePage,
      about: aboutPage,
      contact: contactPage,
    },
  };
}

export type PreviewSiteData = SiteData & { pageRows: Partial<Record<PageKey, CoreDraftRow>> };

export async function resolveSiteById(siteId: string): Promise<PreviewSiteData | null> {
  const supabase = supabaseBrowser();

  // Load site
  const { data: site, error: siteError } = await supabase
    .from("sites")
    .select("id, slug, template_key, status")
    .eq("id", siteId)
    .single();

  if (siteError || !site) {
    return null;
  }

  // Load profile
  const { data: profile, error: profileError } = await supabase
    .from("business_profiles")
    .select(
      "business_name, tagline, description, address, phone, email, whatsapp, socials, logo_asset_id",
    )
    .eq("site_id", site.id)
    .single();

  if (profileError || !profile) {
    return null;
  }

  // Load logo path if logo_asset_id exists
  let logoPath: string | null = null;
  if (profile.logo_asset_id) {
    const { data: asset } = await supabase
      .from("assets")
      .select("path")
      .eq("id", profile.logo_asset_id)
      .single();
    if (asset) {
      logoPath = asset.path;
    }
  }

  const pagesData = await loadCoreDrafts(site.id);
  const pageRows: PreviewSiteData["pageRows"] = {};
  const pagesMap = new Map<PageKey, PageData>();
  for (const page of pagesData) {
    pageRows[page.key] = page;
    if (validatePageData(page.data).ok) pagesMap.set(page.key, page.data as PageData);
  }

  // Ensure all pages exist, use defaults if missing
  const homePage = pagesMap.get("home") || defaultPageData("home");
  const aboutPage = pagesMap.get("about") || defaultPageData("about");
  const contactPage = pagesMap.get("contact") || defaultPageData("contact");

  return {
    site,
    pageRows,
    profile: {
      ...profile,
      logo_path: logoPath,
    },
    pages: {
      home: homePage,
      about: aboutPage,
      contact: contactPage,
    },
  };
}

export async function resolveSiteByHostname(hostname: string): Promise<SiteData | null> {
  const supabase = supabaseBrowser();
  const normalized = normalizeHostname(hostname);
  if (!normalized) return null;

  // Resolve hostname -> site_id (active only)
  const { data: domain, error: domainError } = await supabase
    .from("domains")
    .select("site_id, status")
    .eq("hostname", normalized)
    .eq("status", "active")
    .single();

  if (domainError || !domain) return null;

  // Load site (published only)
  const { data: site, error: siteError } = await supabase
    .from("sites")
    .select("id, slug, template_key, status")
    .eq("id", domain.site_id)
    .eq("status", "published")
    .single();

  if (siteError || !site) return null;

  // Load profile
  const { data: profile, error: profileError } = await supabase
    .from("business_profiles")
    .select(
      "business_name, tagline, description, address, phone, email, whatsapp, socials, logo_asset_id",
    )
    .eq("site_id", site.id)
    .single();

  if (profileError || !profile) return null;

  // Load logo path if logo_asset_id exists
  let logoPath: string | null = null;
  if (profile.logo_asset_id) {
    const { data: asset } = await supabase
      .from("assets")
      .select("path")
      .eq("id", profile.logo_asset_id)
      .single();
    if (asset) {
      logoPath = asset.path;
    }
  }

  // Load pages (published only)
  const { data: pagesData, error: pagesError } = await supabase
    .from("pages")
    .select("key, data, status")
    .eq("site_id", site.id)
    .eq("status", "published")
    .in("key", ["home", "about", "contact"]);

  if (pagesError || !pagesData) return null;

  const pagesMap = new Map<PageKey, PageData>();
  for (const page of pagesData) {
    if (page.data && typeof page.data === "object") {
      const pageKey = page.key as PageKey;
      const validation = validatePageData(page.data);
      if (validation.ok) {
        const pageData = page.data as PageData;
        const validSections = (pageData.sections || []).filter(
          (section): section is NonNullable<typeof section> =>
            section != null && typeof section === "object" && "type" in section
        );
        pagesMap.set(pageKey, { ...pageData, sections: validSections });
      } else {
        pagesMap.set(pageKey, defaultPageData(pageKey));
      }
    }
  }

  const homePage = pagesMap.get("home") || defaultPageData("home");
  const aboutPage = pagesMap.get("about") || defaultPageData("about");
  const contactPage = pagesMap.get("contact") || defaultPageData("contact");

  return {
    site,
    profile: {
      ...profile,
      logo_path: logoPath,
    },
    pages: {
      home: homePage,
      about: aboutPage,
      contact: contactPage,
    },
  };
}
