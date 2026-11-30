import type { ReactNode } from "react";
import type { Metadata } from "next";
import { canonicalUrl } from "@/lib/seo/platform";

export const metadata: Metadata = {
  title: "Drona Public School (demo)",
  alternates: { canonical: canonicalUrl("/demo") },
  robots: { index: false, follow: true },
};
export default function DemoLayout({ children }: { children: ReactNode }) { return children; }
