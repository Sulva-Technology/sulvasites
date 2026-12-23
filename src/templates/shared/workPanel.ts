// Atelier's home page opens with a panel that has a tab for each service and project on the site.
// Pure; relative imports only (Node test runner).
import type { PageData } from "../../lib/pageSchema.ts";

export type PanelEntry = { title: string; desc: string; photoUrl?: string };

export const PANEL_MAX = 6;

/** Whether this design's home page has the panel, so services and projects can carry a picture or a video for it. */
export const hasWorkPanel = (templateKey: string) => templateKey === "t3";

/** What the panel lists, the first page's items first. A name used twice is listed once, with the first picture it has. */
export function panelEntries(pages: Array<PageData | undefined>): PanelEntry[] {
  const out = new Map<string, PanelEntry>();
  for (const page of pages) {
    for (const s of page?.sections ?? []) {
      if (s?.type !== "services" && s?.type !== "use_cases") continue;
      for (const it of s.items ?? []) {
        const title = it?.title?.trim();
        if (!title) continue;
        const photoUrl = it.photoUrl?.trim() || undefined;
        const desc = ("desc" in it ? it.desc : it.description)?.trim() ?? "";
        const known = out.get(title);
        if (!known) out.set(title, { title, desc, photoUrl });
        else known.photoUrl ??= photoUrl;
      }
    }
  }
  return [...out.values()].slice(0, PANEL_MAX);
}
