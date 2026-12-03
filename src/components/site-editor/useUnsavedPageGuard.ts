"use client";

import { useEffect } from "react";

export function useUnsavedPageGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const warnOnUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const warnOnLink = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link || link.hasAttribute("download") || (link.target && link.target !== "_self")) return;
      const current = new URL(window.location.href);
      const next = new URL(link.href, current);
      if (next.origin !== current.origin || (next.pathname === current.pathname && next.search === current.search)) return;
      if (!window.confirm("Leave this page without saving your changes?")) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", warnOnUnload);
    document.addEventListener("click", warnOnLink, true);
    return () => {
      window.removeEventListener("beforeunload", warnOnUnload);
      document.removeEventListener("click", warnOnLink, true);
    };
  }, [dirty]);
}
