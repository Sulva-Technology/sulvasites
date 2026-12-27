import type { Instrumentation } from "next";

/** Every error a page or route did not handle itself. Expected ones (not found, redirects) never reach this. */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  // Written this way round so the edge build drops the import (it needs Node).
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { reportProblem } = await import("@/lib/alerts/report.server");
    const host = request.headers.host;
    await reportProblem({
      what: context.routeType === "render" ? "A page crashed for a visitor" : "A request crashed",
      error,
      host: Array.isArray(host) ? host[0] : host,
      path: request.path,
      route: context.routePath,
    });
  }
};
