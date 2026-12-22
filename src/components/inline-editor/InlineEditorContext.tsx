"use client";

import { createContext, useContext } from "react";
import type { PageData, PageKey, Section } from "@/lib/pageSchema";

export type InlineEditorState = {
  enabled: boolean;
  pageKey: PageKey | null;
  pageData: PageData;
  /** Index of the section picked in the live editor. */
  selected?: number | null;
  updateSection: (sectionIndex: number, next: Section) => void;
  updateSectionField: (sectionIndex: number, field: string, value: unknown) => void;
  // Business profile updates
  updateProfileField?: (field: string, value: unknown) => void;
};

const InlineEditorContext = createContext<InlineEditorState | null>(null);

export function InlineEditorProvider({
  value,
  children,
}: {
  value: InlineEditorState;
  children: React.ReactNode;
}) {
  return (
    <InlineEditorContext.Provider value={value}>
      {children}
    </InlineEditorContext.Provider>
  );
}

export function useInlineEditor() {
  return useContext(InlineEditorContext);
}

