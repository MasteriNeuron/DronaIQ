import type { ReactNode } from "react";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Drona Public School (demo) | DronaIQ", robots: { index: false, follow: true } };
export default function DemoLayout({ children }: { children: ReactNode }) { return children; }
