import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createRoot } from "react-dom/client";
import LiveEditor from "../../src/components/live-editor/LiveEditor";

createRoot(document.getElementById("root")!).render(
  <AppRouterContext.Provider value={{ prefetch() {}, push() {} } as never}>
    <LiveEditor siteId="s1" backHref="/back" businessPath="/business" pagePath={(p) => `/form/${p.key}`} startPage={(window as { __start?: string }).__start} />
  </AppRouterContext.Provider>,
);
