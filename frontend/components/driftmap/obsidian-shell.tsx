"use client";

import { SiteHeader } from "./site-header";
import { CommandPalette } from "./command-palette";
import { SpatialModals } from "./spatial-modals";

export function ObsidianShell({ children, billing }: { children: React.ReactNode; billing?: boolean }) {
  return (
    <>
      <SiteHeader billing={billing} />
      {children}
      <CommandPalette />
      <SpatialModals />
    </>
  );
}
