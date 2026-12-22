import type { Metadata } from "next";
import { headers } from "next/headers";
import localFont from "next/font/local";
import { Baloo_2, DM_Serif_Display, Montserrat, Outfit, Plus_Jakarta_Sans, Space_Grotesk } from "next/font/google";
import { SITE_URL } from "@/lib/seo/platform";
import EklavyaLauncher from "@/components/eklavya/EklavyaLauncher";
import "./globals.css";

const inter = localFont({ src: "./fonts/Inter.woff2", variable: "--font-inter", display: "swap", weight: "100 900" });
const poppins = localFont({
  variable: "--font-poppins", display: "swap",
  src: [
    { path: "./fonts/Poppins-400.woff2", weight: "400", style: "normal" },
    { path: "./fonts/Poppins-500.woff2", weight: "500", style: "normal" },
    { path: "./fonts/Poppins-600.woff2", weight: "600", style: "normal" },
    { path: "./fonts/Poppins-700.woff2", weight: "700", style: "normal" },
    { path: "./fonts/Poppins-800.woff2", weight: "800", style: "normal" },
  ],
});
const manrope = localFont({ src: "./fonts/Manrope.woff2", variable: "--font-manrope", display: "swap", weight: "200 800" });
const cormorant = localFont({
  variable: "--font-cormorant", display: "swap",
  src: [
    { path: "./fonts/Cormorant-500.woff2", weight: "500", style: "normal" },
    { path: "./fonts/Cormorant-600.woff2", weight: "600", style: "normal" },
    { path: "./fonts/Cormorant-500-italic.woff2", weight: "500", style: "italic" },
    { path: "./fonts/Cormorant-600-italic.woff2", weight: "600", style: "italic" },
  ],
});
const devanagari = localFont({
  variable: "--font-devanagari", display: "swap",
  src: [{ path: "./fonts/NotoSerifDevanagari-500.woff2", weight: "500", style: "normal" }, { path: "./fonts/NotoSerifDevanagari-600.woff2", weight: "600", style: "normal" }],
});
/** Sans Devanagari for cards, forms and staff screens: Hindi text falls back to it when Inter has no glyph. */
const devanagariSans = localFont({
  variable: "--font-devanagari-sans", display: "swap",
  src: [
    { path: "./fonts/NotoSansDevanagari-400.woff2", weight: "400", style: "normal" },
    { path: "./fonts/NotoSansDevanagari-600.woff2", weight: "600", style: "normal" },
    { path: "./fonts/NotoSansDevanagari-700.woff2", weight: "700", style: "normal" },
  ],
});
const fraunces = localFont({ src: "./fonts/Fraunces.woff2", variable: "--font-fraunces", display: "swap", weight: "100 900" });
// School-website layouts (lib/site/design.ts). Not preloaded: a browser downloads one only on a site whose layout uses it.
const outfit = Outfit({ subsets: ["latin"], variable: "--font-outfit", display: "swap", preload: false });
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-jakarta", display: "swap", preload: false });
const space = Space_Grotesk({ subsets: ["latin"], variable: "--font-space", display: "swap", preload: false });
const dmserif = DM_Serif_Display({ subsets: ["latin"], weight: "400", variable: "--font-dmserif", display: "swap", preload: false });
const montserrat = Montserrat({ subsets: ["latin"], variable: "--font-montserrat", display: "swap", preload: false });
const baloo = Baloo_2({ subsets: ["latin", "devanagari"], variable: "--font-baloo", display: "swap", preload: false });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "DronaIQ — School Operating System for Indian K-12 Schools", template: "%s | DronaIQ" },
  description: "Operating system, role portals, fee management, and CBSE public disclosure website platform for Indian K-12 schools.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Reading headers() opts into dynamic rendering so the per-request CSP nonce is applied.
  const h = await headers();
  // Eklavya is DronaIQ's own assistant: never shown on a school's website (tenant hosts carry x-dq-tenant-slug from the proxy)
  const onSchoolSite = Boolean(h.get("x-dq-tenant-slug"));
  return (
    <html lang="en" className={`${inter.variable} ${fraunces.variable} ${poppins.variable} ${manrope.variable} ${cormorant.variable} ${devanagari.variable} ${devanagariSans.variable} ${outfit.variable} ${jakarta.variable} ${space.variable} ${dmserif.variable} ${baloo.variable} ${montserrat.variable}`}>
      <body>{children}{onSchoolSite ? null : <EklavyaLauncher />}</body>
    </html>
  );
}
