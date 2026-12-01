"use client";

import type { ReactNode } from "react";

/** A button anywhere on the site that opens the Eklavya chat (the launcher listens for this event). */
export function OpenEklavyaButton({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <button type="button" className={className} onClick={() => window.dispatchEvent(new Event("eklavya:open"))}>
      {children}
    </button>
  );
}
