import type { Metadata } from "next";
import type { ReactNode } from "react";

/**
 * A school's website and its own sign-in pages carry the school's name only: titles here are used as written, without
 * the platform suffix that app/layout.tsx adds to marketing pages ("%s | DronaIQ").
 */
export const metadata: Metadata = { title: { template: "%s", default: "School website" } };

export default function SchoolSiteLayout({ children }: { children: ReactNode }) {
  return children;
}
