"use client";

import { createContext, useContext, type ReactNode } from "react";

import type { BookingConfig } from "@/lib/booking/config";
import type { SiteEvent } from "@/lib/events/core";

export type SiteBlocksData = {
  templateKey: string;
  baseUrl: string;
  /** Absent in previews and the editor, where nothing can be booked. */
  siteId?: string;
  /** What is coming up, soonest first. */
  events: SiteEvent[];
  booking: BookingConfig | null;
};

const SiteBlocksContext = createContext<SiteBlocksData | null>(null);

/** Gives the events and booking blocks their content, whichever design draws the page. */
export function SiteBlocksProvider({ value, children }: { value: SiteBlocksData; children: ReactNode }) {
  return <SiteBlocksContext.Provider value={value}>{children}</SiteBlocksContext.Provider>;
}

export const useSiteBlocks = () => useContext(SiteBlocksContext);
