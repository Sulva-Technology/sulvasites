import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import type { ComponentType } from "react";
import { createRoot } from "react-dom/client";

import { getTemplate } from "@/templates/registry";

/** A published page in the design named by window.__site. */
const site = (window as unknown as { __site: { key: string; props: object } }).__site;
const Template = getTemplate(site.key) as ComponentType<object>;
createRoot(document.getElementById("root")!).render(
  <AppRouterContext.Provider value={{ prefetch() {}, push() {} } as never}><Template {...site.props} /></AppRouterContext.Provider>,
);
