import { createElement, type ComponentType, type ReactNode } from "react";

import type { BlogData } from "@/lib/blog/types";
import type { PageData, PageKey } from "@/lib/pageSchema";
import type { ShopData, ShopView } from "@/lib/shop/types";
import type { SiteData } from "@/lib/siteResolver.server";
import { businessFitsTemplate } from "@/lib/templateFit";
import { TemplateFitProvider } from "@/templates/shared/fit";
import Template1 from "@/templates/template1/Template1";
import Template2 from "@/templates/template2/Template2";
import Template3 from "@/templates/template3/Template3";
import Template4 from "@/templates/template4/Template4";
import Template5 from "@/templates/template5/Template5";
import Template6 from "@/templates/template6/Template6";
import Template7 from "@/templates/template7/Template7";
import Template8 from "@/templates/template8/Template8";
import Template9 from "@/templates/template9/Template9";
import Template10 from "@/templates/template10/Template10";
import Template11 from "@/templates/template11/Template11";
import Template12 from "@/templates/template12/Template12";
import Template13 from "@/templates/template13/Template13";
import Template14 from "@/templates/template14/Template14";
import Template15 from "@/templates/template15/Template15";
import Template16 from "@/templates/template16/Template16";
import Template17 from "@/templates/template17/Template17";
import Template18 from "@/templates/template18/Template18";
import Template19 from "@/templates/template19/Template19";
import Template20 from "@/templates/template20/Template20";
import Template21 from "@/templates/template21/Template21";
import Template22 from "@/templates/template22/Template22";
import Template23 from "@/templates/template23/Template23";
import Template24 from "@/templates/template24/Template24";

/**
 * A navigation entry: a published extra page served at `${baseUrl}/p/${key}`, or a built-in
 * section with its own `href` path (e.g. the blog at "/blog"). Link it with `navPageHref`.
 */
export type NavPage = { key: string; label: string; href?: string };

export type TemplateProps = {
  site: Pick<SiteData["site"], "id" | "slug" | "template_key">;
  profile: SiteData["profile"];
  pages: SiteData["pages"];
  currentPage?: PageKey | null;
  baseUrl?: string;
  pageOverride?: PageData;
  /** Published extra pages to include in header/footer navigation. */
  navPages?: NavPage[];
  /** Key of the extra page being rendered (to highlight it in the nav). */
  currentExtraKey?: string | null;
  /** Storefront data; only set (with `shopView`) on /shop/... routes of shop-capable templates. */
  shop?: ShopData;
  shopView?: ShopView;
  /** Published blog posts (no bodies); set on blog routes and, for blog-first templates, on every page. */
  blog?: BlogData;
  /** Content rendered inside <main> after the page's sections (blog lists and articles). */
  slot?: ReactNode;
};

/** Single source of truth for which template_key renders which component. */
export const TEMPLATES: Record<string, ComponentType<TemplateProps>> = {
  t1: Template1,
  t2: Template2,
  t3: Template3,
  t4: Template4,
  t5: Template5,
  t6: Template6,
  t7: Template7,
  t8: Template8,
  t9: Template9,
  t10: Template10,
  t11: Template11,
  t12: Template12,
  t13: Template13,
  t14: Template14,
  t15: Template15,
  t16: Template16,
  t17: Template17,
  t18: Template18,
  t19: Template19,
  t20: Template20,
  t21: Template21,
  t22: Template22,
  t23: Template23,
  t24: Template24,
};

export const TEMPLATE_KEYS = Object.keys(TEMPLATES);

/** Each design renders inside a provider saying whether the business fits its industry (neutral wording when not). */
const FITTED: Record<string, ComponentType<TemplateProps>> = Object.fromEntries(
  Object.entries(TEMPLATES).map(([key, Template]) => {
    const Fitted = (props: TemplateProps) =>
      createElement(TemplateFitProvider, { fits: businessFitsTemplate(props.profile, key) }, createElement(Template, props));
    Fitted.displayName = `Fitted(${key})`;
    return [key, Fitted];
  }),
);

export function getTemplate(key: string): ComponentType<TemplateProps> | null {
  return FITTED[key] ?? null;
}
