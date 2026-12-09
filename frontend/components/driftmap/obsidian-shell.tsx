"use client";

import { SiteHeader } from "./site-header";
import { CommandPalette } from "./command-palette";
import { SpatialModals } from "./spatial-modals";

export function ObsidianShell({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SiteHeader />
      {children}
      <CommandPalette />
      <SpatialModals />
    </>
  );
}
